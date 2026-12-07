# 热仿真数据契约

本文档集描述 `dsh-satellite-thermal` 当前实现的数据边界。基线为源码提交
`2be78e37732827bba62ba255c7246409409d4f06`、热服务 `0.2.0`、NX Worker
`0.1.0`，整理日期为 2026-10-29。

## 范围

本契约只覆盖热仿真链路：

```text
DSH
  -> plugin（页面、MCP、HTTP 代理）
  -> thermal service（项目、标准化、版本和队列）
  -> NX Worker（NX/Simcenter 建模、网格、求解和回读）
  -> thermal service（登记和镜像工件）
  -> DSH
```

```mermaid
flowchart LR
    U[用户/DSH] --> P[thermal plugin]
    P --> S[thermal service :8790]
    S --> D[(热项目数据根)]
    S -->|冻结 input.json + STEP| W[NX Worker :8791]
    W --> N[NX/Simcenter]
    N --> R[(PRT/FEM/SIM/VTU/结果)]
    R --> W
    W -->|状态、回读、工件| S
    S -->|本地工件 URL| P
    P --> U
```

`plugin/` 不拥有项目文件、NX 工程或求解结果。持久数据分别由 `service/` 和
`nx-worker/` 管理，Skill 也不属于本数据契约或插件安装包。

## 文档索引

| 文件 | 内容 |
|---|---|
| `input-data.md` | STEP、组件、表面、热拓扑、边界、工况和单位 |
| `intermediate-data.md` | 项目状态、不可变运行快照、NX 阶段文件和状态机 |
| `output-data.md` | NX 回读、温度结果、原生工件、导出包和成功判据 |
| `paths-and-flow.md` | 服务器/Worker 路径、数据所有权、端到端流程和备份边界 |
| `schemas/thermal-project.schema.json` | 热项目公共数据格式 |
| `schemas/thermal-run-input.schema.json` | 发送给 NX Worker 的不可变输入快照 |
| `schemas/nx-worker-job.schema.json` | NX Worker JSON 提交格式；multipart 形式见中间数据文档 |
| `openapi/thermal-service-0.2.0.json` | 5090 当前热服务 OpenAPI 快照 |

## 当前对象边界

| 业务名词 | 当前真实表示 |
|---|---|
| 组件 | `components[]`；稳定 `id`，通过 `stepIndex` 对应 STEP 中的实体或曲面 |
| 表面 | `components[].faces[]`；稳定 `faceId`，用于边界和面级热关系 |
| 包络体 | 没有独立热对象；仅在上游几何交付的 `properties.json` 中以 `boundsMm`、体积等字段辅助组件匹配 |
| 布局 | 没有独立布局数组；空间位置已固化在 STEP，热服务只记录 `center`、`size`、`boundsMm` |
| 热拓扑 | `links[]`，端点为组件或组件表面 |
| 边界条件 | `boundaries[]`，目标为一个或多个组件/表面 |
| 工况 | `cases[]`，每个 NX run 只冻结一个明确的 `caseId` |
| 运行 | `runs[]` 加 `runs/<runId>/input.json`；输入冻结后不可覆盖 |

## 稳定性规则

1. 项目写操作必须携带当前整数 `revision`；版本冲突不得覆盖较新数据。
2. `componentId`、`faceId`、`caseId` 和 `runId` 是关联键，名称只用于展示。
3. STEP 是几何来源；`boundsMm` 只用于匹配和检查，不能替代实际几何。
4. 物理量缺失时允许标准化层生成带 provenance 的估值，但不得虚构组件、表面或热连接。
5. run 输入一经写入 `input.json` 即不可变；后续项目编辑产生新的 revision 和新 run。
6. `completed` 必须同时具备 NX 回读、全部组件温度、原生 NX 工程和结果工件。
7. 源 STEP 预览和服务端检查不等于 NX 网格或 NX 求解结果。

## 更新要求

修改 `service/thermal_service/schema.py`、几何导入字段、运行快照、NX Worker 协议或
结果工件时，必须同步更新本目录和 OpenAPI 快照。Schema 是交接和集成校验依据；运行时
最终校验仍由当前 `service/` 与 `nx-worker/` 实现执行。
