# 5112 中央账户环境适配验收（2026-10-16）

版本：几何 0.3.4，热 0.2.3；分支 feat/agent-page-dynamic-workspaces。

## 问题与修改

5112 的账户 profile 通过符号链接使用共享插件目录。旧插件顶层导入 dsh-tools、MCP client 和 Skill filesystem，其宿主 peer 解析依赖账户启动时生成的映射。用目标 DSH 的真实 Loader 去掉共享目录 linkedRoots，可复现两个旧包均 failed to import；完整新映射下旧包可以导入。因此不能把普通 Node import 的缺包异常直接等同于所有 DSH 启动方式的失败，也不能据此判定整个 5112 服务损坏。

新版在 apply 阶段通过 profileContext.installAnchor 定位宿主组件，不携带第二份 tools/Cordis/MCP/Skill 运行时。这些组件声明为可选 peer，保留开发依赖。宿主没有提供锚点时保留普通导入兼容路径。

真实核心组件集成又确认热插件 Skill 注入回调返回 Fiber，触发新版 Cordis 的 Invalid effect。已改为同步注册且不返回 Fiber。几何同源检查允许服务器地址，认证与跨站限制仍由插件和宿主共同执行。

## 验证

- Windows Node 24.14.1：几何 22 项、热 19 项测试通过；两端构建通过，预构建界面内容无额外变化。
- 5090：使用 5112 的 Node 22.22.2 和 /data/lbk/codex_web/deepseek-harness2 的实际已构建模块。
- 在 /data/wqn/dsh-5112-validation-20261016 安装发布包到全新共享目录，模拟账户 profile 符号链接；生产源码、账户和工程目录只读挂载。
- 显式集成脚本 plugin/tests/account-runtime.integration.mjs（保存于几何仓库，可同时验证两包），复用真实 Loader、profile resolution、Tools、SystemPrompt、Skill、MCP client。
- 移除 linkedRoots 的旧映射模拟和完整映射分别验证，均重新创建、销毁两轮 Host。应发现几何 25 个 MCP 工具、热 16 个 MCP 工具、几何 2 个原生工具、两个 Skill 和两个 Agent 工作区入口。
- 通过真实 Tools 执行器调用两个后端的健康工具，不创建或修改用户任务。
- 临时 HTTP listener 验证两个工作台静态页面与两个后端代理返回 200。集成脚本的 connection/settings/credentials/agentWorkspaces 为测试适配器；模拟已认证/未认证返回 200/401，几何跨站返回403。此项不代表已在5112中央账户网关完成登录和浏览器验收。
- 整个集成测试关闭 Host 后清除临时 HTTP/RPC/工作区注册，MCP 子进程随生命周期结束。

安装位置与 SHA256 以交付目录 release-5112-20261016.json 为准。本轮只交付新包，没有替换 5112 正在运行的中央 Agent、账户、配置或工程；尚未在其生产登录页面安装最终新包。无需安装此前为本机独立模式制作的 lbk.3 Agent 包。

## 重跑

用目标 Node 运行几何仓库的 plugin/tests/account-runtime.integration.mjs，显式设置：
DSH_COMPAT_ANCHOR 指向目标 CLI package.json；
DSH_COMPAT_PROFILE 指向仅供验证且安装了两包的账户 profile；
DSH_HOME 指向临时目录；
DSH_COMPAT_STALE=1 模拟已有账户尚未登记共享插件链接（0 为完整映射）。

测试需要从服务器访问几何8787、热8790。不调用模型、NX建模或求解；不将连接成功解释为工程计算验收通过。
