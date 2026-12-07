# 输出数据

## 1. 求解前 NX 回读

`results/readback.json` 在 `readback` 阶段产生，至少包含：

- `source: "nx"`；
- `checks.status: "readback-complete"`；
- `checks.solverExecuted: false`；
- 原生组件和表面的身份映射；
- 实际网格节点数、单元数和组件网格信息；
- NX 中实际创建的材料、连接和边界条件；
- `meshArtifact: "mesh.glb"`。

它用于在求解前核查“实际应用了什么”，不能作为温度结果。

## 2. 求解结果

完成 run 的结构化 `result` 至少包含：

| 字段 | 说明 |
|---|---|
| `source` | 必须为 `nx` |
| `components[]` | 每个输入组件的 `id/minK/maxK/meanK` |
| `energyBalance` | NX 结果计算的能量平衡与残差 |
| `meshArtifact` | 当前为 `temperature.glb` |
| `temperatureArtifact` | 当前为 `native.vtu` |
| `temperatureRangeK` | 全模型真实节点温度范围 |
| `temperatureColorMap` | GLB 颜色映射定义 |

组件结果 ID 集合必须与冻结快照中的组件 ID 集合完全相同；温度必须是有限非负 Kelvin 数值。

## 3. 结果工件

| 工件 | 格式 | 含义 |
|---|---|---|
| `native.vtu` | VTK UnstructuredGrid | NX 节点温度和网格结果 |
| `temperature.glb` | GLB 2.0 | 带真实节点温度着色的边界网格 |
| `summary.json` | JSON | NX 导出的组件温度统计 |
| `energy_balance.json` | JSON | 输入功耗、边界热流和能量残差 |
| `mesh.glb` | GLB 2.0 | 求解前 NX 实际有限元边界网格 |
| `readback.json` | JSON | 网格、材料、连接和条件回读 |
| `geometry_master.prt` | NX Part | 导入并绑定后的几何主模型 |
| `case.fem` | NX FEM | 有限元模型 |
| `thermal_case.sim` | NX SIM | 热分析设置和边界 |
| `*.bun` | NX result bundle | NX 原生求解结果包 |
| `*.csv/*.log/MSGF` | 文本/CSV | 节点、单元、条件和诊断证据 |

Worker 对登记工件计算 SHA-256。热服务下载后再次校验，并以内容散列前缀保存，避免后续阶段
覆盖已经发布的证据。

## 4. 热服务中的工件

热服务不会让浏览器直接访问 Worker URL。它将 Worker 工件镜像到：

```text
<THERMAL_DATA_DIR>/<projectId>/runs/<runId>/artifacts/
```

并登记到项目内部 `_artifacts`。公共响应只暴露本热服务的：

```text
/api/projects/<projectId>/artifacts/<artifactId>
```

每个登记项包含 `id/name/url/size/sha256/mediaType`。文件系统相对路径和 Worker 凭据不返回
浏览器。

## 5. 项目导出 ZIP

`GET /api/projects/{pid}/export` 动态生成：

```text
thermal-<projectId>-r<revision>.zip
├── standard-input.json
├── project.json
├── manifest.json
├── runs/<runId>/input.json
└── artifacts/<artifactId>/<artifact-name>
```

`manifest.json` 记录 schemaVersion、项目、revision、run 状态和 NX 是否完成。导出只包含已登记
的真实工件，总大小超过 2 GiB 时拒绝整包导出，应分别下载工件。

## 6. completed 成功判据

热服务只在以下条件同时成立时保留 `completed`：

1. Worker 状态为 completed；
2. 存在非空 NX `readback`；
3. `result.source == "nx"`；
4. 每个输入组件都有 min/max/mean K；
5. Worker 已验证非空 `.prt/.fem/.sim/.bun`，热服务也能看到原生工程工件；
6. 至少存在 `.vtu/.vtk/.csv/.json` 结果证据；
7. 工件下载和 SHA-256 校验通过。

缺少任一项时热服务将 run 标记为 failed，不生成替代温度或“模拟成功”。

## 7. 已知边界

- 当前只承诺稳态分析；瞬态为 planned。
- 工作温限未知时不自动估算验收范围。
- 源 STEP 预览、服务端标准化通过、任务排队成功都不等价于 NX 求解成功。
- NX Worker 断连时项目仍可编辑和导出输入，但不能生成新的真实温度结果。
- 面级复杂辐射、混合壳/实体和特殊边界仍需逐工程验证，Worker 应明确失败而不是降级伪造。
