# Agent 页面适配网页验收（2026-10-14）

宿主：本机日常 DSH `http://127.0.0.1:3080/`，Agent 页 `http://127.0.0.1:3080/agent`。三个包均通过网页插件管理器安装，并从网页完成实际使用测试。临时隔离宿主只用于先验检查，已停止。

## 安装与分支

- 热插件 `@lbk/dsh-satellite-thermal@0.2.1`；分支 `feat/agent-page-adapter`，基于 `67c64c1`。
- 包：`D:/Codes/dsh-satellite-thermal/dist/lbk-dsh-satellite-thermal-0.2.1-02157d91d1a53d9d.tgz`。
- 几何插件 `@lbk/dsh-satellite-geometry@0.3.1`。
- 几何最终包：`D:/Codes/dsh-satellite-geometry/release/lbk-dsh-satellite-geometry-0.3.1-86f98475ad6e79f6.tgz`，SHA-256 `86f98475ad6e79f697afb0a5c54f4363f45438a50ff4576d5f0f98ba4abc7fa8`。
- Agent 原包 `0.2.0-rc.2`；本地接口兼容修复包 `D:/Desktop/dsh修改版/deepseek-ai-dsh-custom-agent-page-0.2.0-rc.2.lbk.1-2c29433ec291ef8a.tgz`。
- Agent 本地修复 SHA-256：`2c29433ec291ef8a003bb72f9a7777c0d094ef96798824e97e777b87493cec6e`。

## 已完成的网页流程

1. 从底部“热设计”打开中央热工作台，绑定当前原生会话；初始显示“本会话尚未关联项目”。
2. 在网页点击“载入示例（未求解）”，新建工程 `p-c322c3f4808c47e4ab4a56b840e9024d`，修订 1，三个组件、两条热连接。
3. 热模型的拓扑与三维可见；选择演示载荷 `c-333262ca4d93-2`。
4. 写入只读核查问题，关闭对话窗口及工作台，再重新打开。相同工程、组件选区、热模型标签和未发送问题均恢复。
5. 点击“带入当前会话草稿”。工作台收到父页的实际回执后提示成功，原生草稿包含热工程 ID、修订号、选择对象和原问题。
6. 从原生聊天发送。实际模型正确读取会话绑定和项目摘要，报告载荷功耗 18 W、材料参考估值及 NX 状态。联合测试发现旧几何插件误拦截热 MCP 的项目级工具，已在几何适配分支修复。
7. 打开参数核查，显示三组件功耗 0 / 18 / 8 W、热参数来源、温限缺失和标准输入入口。
8. 从网页运行页启动一次真实 NX 稳态运行。新建 run `run-4eed9fd427044692b5f3a509b5858ffd`，冻结修订 1；运行失败被页面如实显示，快照和日志可下载。
9. 在参数页将演示载荷功耗从 18 W 改为 20 W，通过网页保存为修订 2，来源改为“用户输入 / 网页编辑”。未自动新增计算，已有 run 的冻结输入仍为修订 1、18 W。
10. 第二原生会话 `session-131a3cbc-5dc6-4f07-8d66-9b06aa6019ec` 显示热工程未绑定，文件面板显示其独立 `ws_thermal/versions/v0001` 目录。切回第一会话恢复原热工程、演示载荷选区与参数标签。
11. 联合复测问题第一次带入遇到网络异常，问题文本完整保留，未自动发送；具体首次网络异常原因未确定。再次通过网页带入时，记录到绑定 PUT 返回 200，收到父页面真实成功回执，草稿包含修订 2 和正确选区。证据为 `thermal-draft-network.json` 与 `thermal-final-draft.jpg`。
12. 最终几何包修复误拦截，并将 dsh-tools 改为宿主 peer dependency，消除重启后重复运行时导致的 prepare 调度错误。宿主重启后的完整模型测试记录到 `thermal_session_context`、`thermal_project`、`thermal_standard`、`thermal_run_status` 和几何 `satellite_workflow_context` 五项均成功返回。热项目修订 2、演示载荷功耗 20 W、已有 run 实际为 failed / import；几何仍为自己的工程和修订 1。
13. 从原版 DSH 聊天 dock 打开右侧热工作台，正确读取同一会话的热工程和修订 2。中央热模型的拓扑、三维、选区及 20 W 属性也正确显示。
14. 最终插件管理器显示热 `0.2.1` 与几何 `0.3.1` 均启用、各一个组件运行中；Agent 本地修复包的六个工作组件运行中，账户网关保持关闭。原生页面本轮没有新增 error 日志；验收期间宿主重启留下短时连接重试 warning。宿主启动仍有既有 dsh-bridge 的 webServer inject warning，本次没有修改该无关插件。
15. 最终运行宿主再从原生聊天执行一次 `thermal_session_context`，成功确认同一热工程、修订 2、演示载荷选区及原 run failed 状态。证据为 `final-session-smoke.txt` / `.jpg`。

## NX 验证的实际限制

运行在 NX 初始化时失败：`run_journal: failed to initialize UFUN 949803`，未进入建模或求解。另用本机安装路径并显式配置 `UGII_BASE_DIR`、`UGII_ROOT_DIR`、临时目录运行独立只读 NXOpen 启动探针，仍返回同一错误，未得到 NXOpen 会话。因此未确认真实温度结果、NX 模型回读或能量平衡；不能把“执行器已连接”当作已通过求解。

探针未创建或打开工程模型，也未修改授权文件。失败记录在 `validation/artifacts/agent-page/nx-startup-probe.stderr.log`。需要本机 NX 启动环境恢复后，再从本验收热工程新建运行；本次没有将该异常伪装为成功结果。

## Agent 组合包本地补丁

原组合包的版本管理调用 `ctx.uiWorkspace.clearSelection()`，当前本机 rc.2 宿主实际提供 `clearMain()`。本地补丁先检测原接口，有原接口时仍调用原接口；否则调用当前宿主的清空方法，释放原生会话引用并清空导航，不创建额外会话。

补丁由 `scripts/patch-agent-page-rc2.py` 从用户提供的原 tgz 重打包。顶层版本标记为 `0.2.0-rc.2.lbk.1`，是本地修复版本，不是上游发布版本。比较两个归档，只有顶层 package.json 和内含版本管理组件 lib/client.js 改变，其余 2,525 个文件字节相同；修改后的 JavaScript 语法检查通过。原始 tgz 保留。

## 自动检查

- 热插件 14 项、热 web 11 项测试通过。
- 两个 web 的 TypeScript/Vite 构建和两个插件构建、打包通过。
- 新增几何守卫修复后，几何插件共 15 项测试通过。
- 隔离 Host `/agent`、菜单、两个工作台和连接检查均通过，详情见 `agent-page-host-smoke.json`。

## 本机配置与证据

共享设置：`C:/Users/49076/.dsh/agent-page/agent-page.settings.json`；智能体目录：`agent-page.catalog.json`。数据根目录在 `C:/Users/49076/.dsh/agent-page/data`，工作区在 `D:/DSHWorkspaces/agent-page`。模型库关闭。原 profile 补丁备份为 `cordis.patch.before-agent-page-20261014.yml`。

Agent 导航使用验证器允许的 ID：`custom-satellite-geometry` 和 `custom-satellite-thermal`，中央内容 key 分别为 `satellite-geometry`、`satellite-thermal`。原账户网关保持其默认关闭状态。

截图及只读模型原文保存在 `validation/artifacts/agent-page/`：`thermal-selection-draft.jpg`、`thermal-readonly-response.txt`（修复前证据）、`joint-tools-final-response.txt` / `.jpg`（修复后）、`joint-tools-recorded-calls.txt`（实际调用轨迹）、`thermal-model-final.jpg`、`thermal-second-session-empty.jpg`、`thermal-classic-sidebar.jpg`、`thermal-nx-run-failed.jpg`、`thermal-plugin-final-installed.jpg`、`agent-page-final-installed.jpg` 和 `final-console-check.json`。

原仓库用户尚未提交的 NX journal 修改保持原状。本适配分支从最新提交建立，未混入这些修改。热服务继续使用 0.2.0，NX worker 0.1.0；未修改 NX 建模算法。Agent 文件版本树不自动复制独立热服务工程或运行记录。
