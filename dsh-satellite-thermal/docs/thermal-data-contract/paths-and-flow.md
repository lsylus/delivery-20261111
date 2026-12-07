# 数据路径与流程

## 1. 当前5090部署路径

| 内容 | 宿主机路径 | 运行时路径/配置 |
|---|---|---|
| 热工程源码 | `/data/qmh/satellite-plugins-20261029/dsh-satellite-thermal` | 维护和构建使用 |
| DSH 热插件 | DSH profile 的 `node_modules/@lbk/dsh-satellite-thermal` | 安装 TGZ 后生成；不存项目数据 |
| 热服务部署 | `/data/wqn/dsh-services-20261015` | Docker Compose 管理 |
| 热服务持久数据 | `/data/wqn/dsh-services-20261015/data/thermal` | 容器内 `/data`，`THERMAL_DATA_DIR=/data` |
| 热服务 API | 无文件路径 | `http://127.0.0.1:8790` |
| NX Worker 转发 | 无文件路径 | 热服务配置 `http://127.0.0.1:18793` |
| Windows NX 数据 | 由 `NX_WORK_ROOT` 配置 | 示例为 `D:\ThermalRuns`；实际值必须在 Worker 机器确认 |
| NX Worker API | Windows 回环地址 | 默认 `http://127.0.0.1:8791` |

`THERMAL_SERVICE_TOKEN`、`THERMAL_NX_WORKER_TOKEN` 和 SSH 私钥不属于项目数据，不得写入
插件、Schema、导出 ZIP 或交接群文件。

## 2. 共享部署和用户边界

当前所有用户的热插件都连接5090上的同一个热服务 `127.0.0.1:8790`，共同使用同一个
`THERMAL_DATA_DIR=/data`。`projectId` 可以区分项目，但当前服务没有按 DSH 用户或账号实施
项目访问隔离；服务令牌也是部署级凭据，不是用户级权限模型。

所有真实求解还共用一个 NX Worker 通道和单执行器队列。其影响如下：

- 5090热服务停止时，所有用户都不能读取、编辑或新建热项目；
- NX Worker或反向 SSH 隧道断开时，所有用户仍可读取、编辑和排队，但不能完成新求解；
- NX Worker顺序使用许可证，一个长任务会让其他任务继续排队；
- 备份、迁移和权限控制必须以整个共享数据根为边界；
- 若需要用户级隔离，应分别部署数据根/服务实例，或新增经过认证的项目所有权与授权层。

## 3. 热服务目录

每个项目位于：

```text
<THERMAL_DATA_DIR>/<projectId>/
├── project.json
├── imports/
│   └── <geometryImportId>/
│       ├── source.step、source.stp 或 source.zip
│       ├── geometry.step
│       ├── preview.glb
│       ├── geometry-job.json
│       ├── geometry-result.json
│       └── geometry-worker.log
├── documents/
│   └── 上传原文件、提取文本和结构化资料
└── runs/
    └── <runId>/
        ├── input.json
        └── artifacts/
            └── <sha256>-<worker-artifact-name>
```

具体资料文件名由资料模块安全化后生成。备份时必须备份完整 `THERMAL_DATA_DIR`，不能只复制
`project.json`，否则会丢失 STEP、run 快照和结果证据。

## 4. 端到端数据流

### A. 建立项目和几何

```text
用户/DSH
  -> plugin
  -> POST thermal service /projects
  -> POST /geometry (STEP 或 geometry ZIP)
  -> thermal service 保存 imports/<importId>/source.* 和 geometry.step
  -> CadQuery/OCCT 提取 components/faces/bounds
  -> 保存 project.json + preview.glb
```

### B. 编辑标准热输入

```text
资料/人工输入
  -> plugin PATCH 项目
  -> thermal service 校验 componentId/faceId/revision
  -> 标准化材料、功耗、光学参数、拓扑、边界、工况
  -> 保存新的 project.json revision
  -> GET /standard 查看完整输入和 issues
```

### C. 创建运行

```text
用户明确点击/要求计算
  -> POST /runs {revision, caseId}
  -> service 生成 standard snapshot
  -> 写入 runs/<runId>/input.json（不可变）
  -> run 进入 queued
```

### D. 发送 NX Worker

```text
service scheduler
  -> 读取冻结 input.json 和已登记 geometry.step
  -> multipart POST Worker /jobs
  -> Worker 校验 SHA-256 和 idempotencyKey
  -> 写入 NX_WORK_ROOT/<jobId>/input/
```

### E. NX 建模和求解

```text
NX Worker
  -> import -> model -> readback -> solve -> extract
  -> 保存 PRT/FEM/SIM、网格、条件回读、VTU、温度统计和日志
  -> 每阶段更新 state.json 和 artifact-index.json
```

### F. 回传结果

```text
thermal service
  -> GET Worker /jobs/<jobId>
  -> 下载登记工件并校验 SHA-256
  -> 写入 runs/<runId>/artifacts/
  -> 更新 project.json 的 run readback/result/status
  -> plugin/API 向 DSH 展示状态和本地 artifact URL
```

## 5. 数据所有权

| 数据 | 所有者 | 插件是否保存 |
|---|---|---|
| 服务 URL、页面状态、当前 projectId | plugin/DSH 会话 | 仅轻量配置/会话状态 |
| STEP、资料、组件、热拓扑、工况 | thermal service | 否 |
| run 冻结输入和镜像结果 | thermal service | 否 |
| NX PRT/FEM/SIM、日志、原始结果 | NX Worker | 否 |
| Skill | DSH Skill 管理 | 否，单独安装 |
| 服务/Worker 令牌和 SSH 密钥 | 部署配置 | 否 |

## 6. 插件剥离要求

最终插件 TGZ 只应包含 `plugin/package.json` 的 allowlist：`src`、`lib`、`public`、`mcp`、
插件配置和插件 README。不得包含：

- `service/`、`nx-worker/`、`runtime/`；
- `docs/thermal-data-contract/` 中的完整交接资料；
- STEP、GLB、PRT、FEM、SIM、VTU、ZIP、日志和项目 JSON；
- Skill 文件；
- 任何令牌、SSH 配置或 NX 安装文件。

完整数据契约随源码和交接文档保存；插件只保留调用这些契约所需的客户端字段校验。

## 7. 备份和迁移

1. 停止写入或确保服务只有一个写进程。
2. 完整备份热服务数据根，保留文件权限和 SHA-256。
3. NX Worker 原生工作根单独备份；它不在5090热服务数据卷中。
4. 迁移后核对项目数量、run 数量、文件清单和散列。
5. 不自动重放迁移前的 queued/running 任务；应标记中断并由用户明确新建 run。
6. 令牌和 SSH 私钥通过受限部署配置单独迁移，不进入数据归档。
