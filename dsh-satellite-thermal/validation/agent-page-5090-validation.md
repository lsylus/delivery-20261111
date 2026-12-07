# 5090 新版 Agent 页面适配与网页验收（2026-10-14～15）

本记录对应 5090 在 2026-10-14 提供的新 Agent 页面和独立 Design Results 插件，不覆盖此前 `agent-page-web-validation.md` 的第一轮记录。用户已选择保留本机现有工程与会话；本次使用独立运行兼容组合，不接入中央账户、PostgreSQL 和 CAD 服务。

## 最终版本与分支

| 包 | 最终版本 | SHA-256 |
|---|---|---|
| @lbk/dsh-satellite-geometry | 0.3.3 | 657c1b19e0aef4bbf57fbdeb36cf16344ad305b6cde905282d9cb6e608f06523 |
| @lbk/dsh-satellite-thermal | 0.2.2 | 109a8d5228c53ff648d57005cec8b3bf5f9e78076391e39f91f1b9aee7a4f73e |
| @deepseek-ai/dsh-custom-agent-page | 0.2.0-rc.2.lbk.3 | 16d9763052ef7c40f0d8dd052b4109cbbab5b0b3a9a7cbe3c61c6e7c0e0594ca |
| @deepseek-ai/dsh-custom-design-results | 0.2.0-rc.2，原包 | ccf2b82ae13a9678ef357a07948ef0553d9710400cf1546f44e881c21ae3a706 |

两个自有插件都在 `feat/agent-page-dynamic-workspaces` 新分支开发：几何工作树 `D:/Codes/.worktrees/dsh-satellite-geometry-agent-page`，基线 `cd5df22`；热工作树 `D:/Codes/.worktrees/dsh-satellite-thermal-agent-page`，基线 `df77d67`。原仓库中的用户 NX journal 修改保持原状。

5090 新 Agent 原包仍标记 `0.2.0-rc.2`，内容与 10 月 8 日旧包不同，SHA-256 为 `45cecd5662dd43ce578c36feec06b08aabf3661f89d039325435fba085f2a07e`。Design Results 是独立新增插件，不是 Agent 页面更名。

## 实现与兼容组合

两个插件使用共享 workspace descriptor：Host 可选注入 `agentWorkspaces` 注册目录；Client 同时提供 metadata 与 `label.agentWorkspace`，兼容本机旧 slots 丢弃 metadata 的行为。导航 id、内容 key、显示名、顺序与可见性来自同一个描述。无目录服务的旧宿主仍可加载经典入口。

几何 0.3.2 的网页停用/重新启用暴露出旧 HTTP 路由残留，导致后台异常。最终 0.3.3 将 `/api/cad` 与 `/satellite-geometry` 的 disposer 纳入插件生命周期；实际 Host 回归测试覆盖三轮加载、卸载与重新注册。

Agent `lbk.3` 使用 5090 的新页面、机器人、文件插件、动态工作区目录，保留旧包已验收的独立 Workspace Versions provider（851 个文件及私有 support）。旧版本管理增加 `clearSelection`/`clearMain` 兼容回调；原生 DSH 继续管理监听、认证与插件。网关账户组件和网关密码设置停用，网关退出入口隐藏；原生账户查询端点先执行 DSH admission/来源校验，只允许 GET，未授权实测返回 401。

这不是上游发布版本或中央部署升级包。新源中除 package.json、install.patch.yml、lib/index.js、lib/client.js 四个文件外，另外 2,621 个文件字节不变。

## 自动检查和安装文件

- 几何插件 18 项、热插件 17 项测试通过，共 35 项；包括 Client 实际编译后的 metadata/label 发现路径、Host 可选目录注入、卸载重载与路由/工具注销。
- 两个 web 的 TypeScript/Vite 构建、插件构建与打包通过；最终源码 `git diff --check` 通过。
- 最终几何包 19 个文件、热包 18 个文件逐字节匹配工作树构建目录与网页安装目录。
- Agent 有 3,107 个安装文件匹配归档，必需入口没有缺失；安装器裁剪的 370 个文件来自旧 provider 的 design-data/session-persistence 深层依赖或可选平台文件。几何使用宿主 dsh-tools peer，未安装自身私有副本；旧 provider 仍含 design-data 的嵌套副本，当前 thermalModels 集成关闭。
- 最终归档检查：`D:/Desktop/dsh修改版/5090-20261014/inspection/final-archive-verification.json`。

## 本轮实际网页流程

宿主为本机 `http://127.0.0.1:3080/`，Agent 为 `/agent`。最终四个包均经网页插件管理器安装并启用。

1. 插件管理器显示几何 0.3.3、热 0.2.2、Design Results 各一个组件运行；Agent lbk.3 五个工作组件运行，两个网关专用组件停用。
2. Agent 设置自动发现设计结果、几何建模和热设计。隐藏热入口并保存，刷新后仍隐藏；恢复勾选并保存，最终所有入口开启。
3. 几何与热插件实际停用/启用后恢复运行；导航入口无重复，几何 0.3.3 后台正常。经典 DSH 页面和原生几何/热入口继续存在。
4. 原智能体、V1 版本和两条原生会话保留。第二会话中几何、热都为空，不会串用第一会话工程；切回第一会话恢复各自工程。
5. 几何验收工程 `0d06f58a32934f0cb764fe9607fa6228` 保持 revision 1；Panel/Payload 的真实三维视图正常。选择 Payload/N00003，关闭面板再打开，恢复原工程和一个组件选区。
6. 几何带入草稿收到真实成功回执；原草稿前缀保留，追加固定选择引用 `SG-F3165FEB9709`。热工作台带入问题也收到成功回执，原生草稿同时保留几何引用、热工程、修订 2、选区与问题。默认修改指令没有发送，测试前已将草稿整体替换为明确只读请求。
7. 热工程 `p-c322c3f4808c47e4ab4a56b840e9024d` 保持 revision 2、3 组件/2 条连接；演示载荷 `c-333262ca4d93-2` 为 20 W、来源 manual/网页编辑，材料与热物性仍为估值。
8. 2026-10-15 本机 WSL 和两个独立服务已停止，恢复原服务及数据目录后继续验收，没有新建替代工程库。恢复后几何健康接口自报 0.3.1（既有 Docker 镜像），热服务自报 0.2.0，NX 执行器 connected；本适配没有修改后端源码或构建新后端镜像。
9. 原生模型在本轮新版组合下实际成功调用 `thermal_session_context`、`thermal_project`、`thermal_standard`、`thermal_run_status`、`satellite_workflow_context` 五项。热工程仍为修订 2/20 W，几何工程仍为修订 1，既有 run 仍为 failed/import；本轮未新增、取消或重试计算。
10. Design Results 查看器的 CAD/包络体/Thermal 控件和工作流面板加载成功，实际显示 `CAD service is not configured`。本地未配置中央 CAD；没有伪装成已读取独立工程，也没有测试中央外热流计算。

## 结果边界

NX 已有运行 `run-4eed9fd427044692b5f3a509b5858ffd` 在导入阶段失败，冻结输入为 revision 1/18 W；其 stderr 为 `run_journal: failed to initialize UFUN 949803`。前轮独立启动探针也返回同一错误。当前 revision 2/20 W 没有求解结果；执行器连接不等于 NX 初始化、真实温度、模型回读或能量平衡通过。本轮只读状态复测通过，没有重复求解。

Design Results 的中央型号/CAD/外热流仍需 workspaceDesign/dataService 绑定及 cadApiUrl。独立几何/热工程与 Agent 文件版本不是同一个存储层，本次不自动迁移或复制工程。插件包不包含独立服务、NX、用户工程、会话或凭据。

## 证据和交付

本轮截图与原生回复在 `validation/artifacts/agent-page-5090/`，与第一轮目录分开：`dynamic-workspace-settings.jpg`、四个 `*-installed.jpg`、`retained-workspace-versions.jpg`、两个 `*-second-session-empty.jpg`、`geometry-workbench.jpg`、`geometry-reopen-restored.jpg`、`geometry-draft-ack.jpg`、`thermal-workbench.jpg`、`thermal-draft-ack.jpg`、`combined-draft.txt`、`joint-tools-final-response.txt`/`.jpg`、`joint-tools-recorded-calls.txt`、`design-results-viewer.jpg`。

最终四个安装包、README、SHA256SUMS、release-manifest.json、VALIDATION.md 和归档核对结果交付至 5090 的 `/data/wqn/dsh-agent-page-adapted-20261015/`。远端四个安装包 SHA-256 与本地一致；只上传交付文件，不安装或覆盖服务器正在运行的环境。分支最终提交信息保存在 release manifest。
