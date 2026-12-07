# 5090 COMSOL 集成与部署记录

版本：`0.3.0-comsol.2`（service 0.3.0-comsol.1），日期：2026-12-07。源码基线：`73c5a9a`。开发 checkout 位于 `/data/qmh/satellite-plugins-20261029/worktrees/thermal-ui-comsol-20261207`。原仓库中未跟踪的旧 `comsol-worker/` 未覆盖，也未作为本次实现使用。

## 已实现

前端沿用喷涂、包覆工作台的浅灰背景、白色卡片、蓝色操作按钮和清晰工具栏。保留历史工程、DSH 会话绑定、工程切换、三维/拓扑选择、未发送对话草稿与计算历史。四步为“资料与几何 → 热模型 → 参数核查 → 运行与结果”。

新版 service 默认 `THERMAL_SOLVER=comsol`，调用 5090 本机安装的 COMSOL 6.4.0.293。没有引入额外 worker HTTP 端口，也不依赖 Windows NX。每次任务保留冻结输入、STEP、哈希、job-local Java、日志、实际回读和 `.mph`；原生温度三角面导出为 GLB，并保留组件 ID 与温标。

隔离开发验证完成后，0.3.0-comsol.2已新增到正式19999。正式热设计使用127.0.0.1:18776，8790既有服务未动；18777出图后端另行同步新版。预览和正式热设计使用不同持久目录。当前发布记录见仓库根目录docs/20261207-workbenches.md。

## 5090 原生部署

COMSOL 必须已安装，且运行 service 的系统账户具有所需许可与文件访问能力。Python 使用 `service/requirements.txt` 中的依赖。本次验证 Python 为：

```text
/data/qmh/satellite-plugins-20261029/implementation-20261120/comsol-integration/.venv/bin/python
```

从完整源码根目录启动：

```sh
export THERMAL_DATA_DIR=/absolute/persistent/thermal-data
export THERMAL_SOLVER=comsol
export THERMAL_COMSOL_BIN=/usr/local/bin/comsol
export THERMAL_COMSOL_THREADS=2
export THERMAL_COMSOL_TIMEOUT_S=900
/path/to/venv/bin/python scripts/start-comsol-service.py --host 127.0.0.1 --port 8790
```

需要访问令牌时，在 service 环境与 DSH 插件凭据中配置相同的 `THERMAL_SERVICE_TOKEN`。令牌不会交给工作台浏览器。`.env.example` 仅是变量示例，启动脚本不会自动加载 `.env`；在进程环境或现有进程管理器中设置变量。

**升级须同时替换 plugin 和 service**。使用正式数据前，备份完整 `THERMAL_DATA_DIR`，停止旧业务进程，让新 service 指向相同持久目录。不要把独立预览目录当成正式数据目录，不要覆盖已有项目。通过 DSH 插件管理器替换 npm tgz，保留现有 profile 与其他插件配置，设置服务根地址后检查连接。

service 必须单进程运行：一个 Uvicorn worker，不用 reload，不允许多个实例同时修改同一目录。COMSOL executor 则是 job 级独立进程。可由现有 systemd 或进程管理器托管上述启动命令，但本次未注册系统服务或修改现有启动项。

原 `compose.yaml` 显式保留 `THERMAL_SOLVER=nx` 的兼容配置。镜像不含 COMSOL，不能通过设置一个宿主路径自动获得软件。当前 COMSOL 部署采用上面的 Linux 原生方式。

## 数据与生命周期

```text
THERMAL_DATA_DIR/
  <project>/...       历史工程、原文件、冻结输入与已发布结果
  _comsol_jobs/
    comsol-<hash>/
      input/snapshot.json
      input/geometry.step
      manifest.json
      state.json
      process.json
      solver-process.json
      ThermalAssembly.java
      configured.mph
      solved.mph
      native-readback.properties
      temperature.glb
      metrics.csv
      ...
```

具体 project 子目录格式由 Store 管理。完整备份应包含整个目录。保存参数只更新修订，主动新增计算才冻结并提交。任务 ID 来自不可变 run ID，服务重启后重连同一任务；浏览器关闭不停止后台求解。取消通过 job 专属请求文件传递，实际 COMSOL 进程停止后才确认。

已验证**业务 HTTP 服务在计算中重启**后继续查询并完成；这不等于求解器崩溃或整机重启后的迭代级续算。执行器进程意外中断时报告失败并保留输入，用户可以新建计算。尚未实现任意 COMSOL 求解器故障后的自动 checkpoint 恢复；执行器本身被强杀后的孤儿原生进程清理也未作为本次验收范围。

旧无 solver 标记的运行按 NX 处理。COMSOL 不会把旧排队/活动 NX 任务当成自己的任务，也不会让旧 NX 活动记录阻塞新 COMSOL 队列。历史 NX 结果仍可读取；继续旧 NX 任务需要原来的 NX 模式与执行器。

## 原生物理映射

| 输入 | 实际 COMSOL 实现 |
|---|---|
| STEP solids | 每实体独立导入，Form Assembly + imprint，保留组件对应关系 |
| 导热系数、密度、比热 | 实际域材料属性 |
| 功耗 W | 按实体体积换算体热源 |
| 定温 K | 原生温度边界 |
| 面热流 W/m² | 原生边界热源 |
| 接触热阻 m²K/W | 原生 PairThermalContact / EquThinLayer / Req |
| 组件热导 W/K | 两侧 Average 温度与成对反向热流，保守交换 |
| 空间辐射 | 原生 SurfaceToSurfaceRadiation，ray shooting 视因数与遮挡，排除重合接触面 |
| 六向入射 | InfiniteDistance ExternalRadiationSource；方向符号实测校对 |
| 太阳/反照与地球红外 | SolarAndAmbient 两光谱，前者用 absorptivity，后者用 emissivity |
| 光学面覆盖 | 实际表面属性覆盖 |

几何域/面映射依据真实 bounds、volume、area 与原生回读。无法唯一匹配或无法形成真实接触对时明确失败。两侧材料不会因为导入装配而自动变成理想导通。

当前边界：

- 只支持稳态三维实体；二维壳、瞬态明确拒绝。
- 显式 `radiation` link 的交换倍率尚未映射；空间边界的原生表面对表面辐射已经实现。
- 六向输入是入射值；已预乘光学系数的 absorbed 值被拒绝，避免重复吸收。
- 非零六向工况要求每个实体明确整件空间边界；局部范围方向源暂不支持。
- 光谱分量之和必须与总值一致；未分光谱的六向值按太阳谱处理。
- 一次 1～150 个实体，`totalVolume / meshSize³` 的预估预算上限为 2,000,000；实际复杂网格仍可能失败。
- COMSOL batch 默认 2 线程、900 秒超时，几何准备/Java 编译另计。尚未完成用户真实整星工程验收。

## 结果合同补充

外部工程与运行 API 沿用 `docs/API-CONTRACT.md`。旧 `docs/thermal-data-contract/` 与 `nx-worker` 文档保留其 NX 历史含义，不是 COMSOL 证明。本机 COMSOL adapter 不使用 `POST /jobs` worker HTTP 协议。

新 run 持有 `solver=comsol`。完成结果中 `result.source=comsol`，`result.meshArtifact=temperature.glb`，有全组件有限温度统计、温度范围和 `linear-rgb` 色带。发布后 meshUrl 与下载 URL 指向业务服务已注册的本地文件。结果 GLB 使用 mm、Z-up，匹配既有查看器。

`readback.source=comsol`，包括 `sourceInputHash`、`geometrySha256`、`kernelSourceSha256`、实际域和面映射、条件记录、网格数以及 `nativeProject=solved.mph`。`native-readback.properties` 从原生模型 getter 读取施加的材料与物理设置。`.mph`、温度 CSV、GLB、日志均作为实际工件下载。

**热收支口径**：主报告 `method=native_COMSOL_sum_of_domain_boundary_temperature_gradients`，对所有原始域的边界温度梯度有符号净通量求和。接触两侧相消，方向入射和辐射以净值计入。设备体热源是功耗合计，边界净散热不是“总入射 + 总散热”中的单独一项。该值受网格影响，是数值平衡估计，不能代替网格收敛和工程验收。

例如六向验证中设备 1 W、吸收外热 2.8 W，净边界应约 1 W；不能将净边界写成总吸收 3.8 W。三部件验证功耗 26 W、净边界 26.04963 W，主报告相对偏差约 0.1905%。旧 external 正负指标保留在原生 metrics 文件，但不作为主卡片的净热流报告。

## 2026-12-07 实测

以下原生测试均实际启动了 5090 的 COMSOL 6.4.0.293：

| 验证 | 结果 |
|---|---|
| 100×20×20 mm，k=10，1 W，端面300 K | 最高312.5 K、平均308.3333 K，与解析一致 |
| 两段接触，R=.001 m²K/W | 接触温跃2.5 K，与解析一致 |
| 两段热导1 W/K | 温跃1 K，与解析一致 |
| 100 mm立方体，六向太阳+IR | 平均193.302 K，+X热面正确，与辐射估算在2 K内 |
| 舱板+18 W载荷+8 W电源 | 真实HTTP提交到完成；252.058～258.565 K；净收支偏差0.1905% |
| 任务生命周期 | 幂等重放、新adapter查询、原生进程取消后停止 |
| 计算中HTTP服务重启 | 同一executor/solver继续完成，无重复任务，`.mph`正常发布 |
| 浏览器 | 历史切换、三维/温标/收支、MPH下载、刷新、900/540/420/375宽度、无脚本错误 |

最后三部件 HTTP 结果使用的 Java 源哈希：`64c38fa9dae58ae1cade8b9fc36990eef580bf358e28aea7cee16102c5fd54fa`。每 job 都保留其实际 Java 文件哈希，避免把后续源码误当成先前运行的版本。

软件验证：原 service 回归40 passed、2 skipped（缺少私人 handoff fixture），COMSOL unit 5 passed；web/plugin测试与构建结果在交付验证记录中。native与HTTP测试脚本在 `scripts/check_comsol_*.py`。独立浏览器测试见 `scripts/check_thermal_workbench.mjs`。不能用单元测试代替实际工程验证。

## 预览

5090 上仅本机监听的独立预览为 `http://127.0.0.1:18949/satellite-thermal/?sessionId=thermal-preview`。通过已有 SSH 转发可在当前电脑查看。预览的 `scripts/preview_comsol.py` 自动代理私有服务令牌；不要将此调试代理直接作为公网入口。

预览不是正式 DSH 宿主；原生对话嵌入交互须通过已安装 DSH 插件使用。部署正式插件后继续使用原 `/satellite-thermal/` 入口，无需用户访问 COMSOL 内部端口。
