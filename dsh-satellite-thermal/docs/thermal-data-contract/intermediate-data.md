# 中间数据

## 1. 热服务项目状态

热服务为每个项目维护一个 `project.json`。公共字段遵循
`schemas/thermal-project.schema.json`，内部以下划线开头的字段不返回浏览器：

- `_artifacts`：已登记文件的相对路径、名称、大小、SHA-256 和媒体类型；
- run 的 `_jobId`、`_dispatchAttempted`：远端 NX 任务和幂等调度状态；
- `_importIssues`：几何/资料导入阶段问题。

项目保存采用临时文件加原子替换。服务按单进程、单数据根运行，不能让多个 Uvicorn worker
同时写同一目录。

## 2. revision 和保存

物理输入变化会增加项目 `revision`。请求中的 revision 与当前值不一致时返回冲突，客户端应重新
读取、合并并提交。重命名等非物理修改不应伪造一次计算结果。

保存项目只产生新的输入版本，不自动运行。每次求解必须显式调用 `/runs`。

## 3. 不可变运行快照

创建 run 时，服务对当前项目执行标准化，生成：

```text
<THERMAL_DATA_DIR>/<projectId>/runs/<runId>/input.json
```

该文件包含：

- `schemaVersion: "1.0"`；
- `analysisType: "steady-state"`；
- 项目 ID、revision 和几何 SHA-256；
- 完整组件、面、热关系、边界、轨道、设置和 issues；
- 明确的单个 `caseId`；
- `expectedApplication`；
- `inputHash`；
- run ID 和创建该 run 时的 revision。

文件存在后禁止覆盖。项目后续编辑不会改变已经排队或正在运行的快照。

## 4. 热服务到 NX Worker 的传输

默认使用 multipart `POST /jobs`：

| 字段 | 格式 |
|---|---|
| `snapshot` | UTF-8 JSON 文本，即冻结的 `input.json` |
| `geometry` | STEP 文件，媒体类型 `application/step` |
| `idempotencyKey` | runId；重复提交相同输入返回原任务 |
| `sha256` | 可选几何传输校验值 |

也支持 JSON 形式，见 `schemas/nx-worker-job.schema.json`。Worker 检查输入快照和 STEP 的
SHA-256；同一个幂等键如果对应不同输入会被拒绝。

## 5. NX Worker 运行目录

每个 Worker job 使用 32 位十六进制 job ID，在 `NX_WORK_ROOT` 下建立：

```text
<NX_WORK_ROOT>/<jobId>/
├── state.json
├── artifact-index.json
├── input/
│   ├── snapshot.json
│   ├── geometry.step
│   ├── manifest.json
│   └── journal-manifest.json
├── nx/
│   ├── geometry_master.prt
│   ├── case.fem
│   ├── thermal_case.sim
│   ├── thermal-case.json
│   ├── imported_geometry.prt
│   ├── imported_parts/
│   └── *.bun
├── raw/
│   └── NX 导出的节点、单元、条件和求解原始数据
├── results/
│   ├── mesh.glb
│   ├── readback.json
│   ├── native.vtu
│   ├── summary.json
│   ├── energy_balance.json
│   └── temperature.glb
├── stages/
│   ├── <stage>-task.json
│   ├── <stage>-result.json
│   └── <stage>.json
├── logs/
│   ├── <stage>.stdout.log
│   └── <stage>.stderr.log
├── journals/
└── tmp/
```

具体原生文件名可能由 NX 产生额外后缀；登记工件的允许扩展名为
`.prt/.fem/.sim/.bun/.vtu/.glb/.json/.csv/.log/.txt`，以及 NX 的 `MSGF`。

## 6. NX 五阶段流程

| 阶段 | 状态 | 主要产物 |
|---|---|---|
| `import` | preparing | STEP 导入、组件与原生体绑定 |
| `model` | modeling | PRT/FEM/SIM、材料、网格、条件 |
| `readback` | checking | 实际网格、材料和条件回读，`readback.json`、`mesh.glb` |
| `solve` | solving | NX 稳态求解、原生结果包和日志 |
| `extract` | extracting | VTU、组件温度、能量平衡、温度 GLB |

每阶段独立启动 NX journal，并记录 task、result、stdout、stderr 和 PID。取消只能终止该 job
记录的进程树。

## 7. 状态机

热服务 run 和 Worker job 使用下列状态：

```text
queued -> waiting_connection -> preparing -> modeling -> checking
       -> solving -> extracting -> completed
```

任意活动状态可以进入 `cancel_requested`，最终由 Worker 确认为 `cancelled`；错误进入
`failed`。Worker 断连时任务身份和快照保留，不得把断连描述成完成或取消。

## 8. 中间数据的证据等级

- `preview.glb`：STEP 三角化预览，不是 NX 网格。
- `mesh.glb` + `readback.json`：NX 实际建模和网格回读，但尚未证明求解完成。
- `.prt/.fem/.sim`：原生工程证据，但单独存在不代表求解成功。
- stage log：诊断证据，不能替代结构化结果。
- 只有满足 `output-data.md` 成功判据的 completed run 才是完成结果。
