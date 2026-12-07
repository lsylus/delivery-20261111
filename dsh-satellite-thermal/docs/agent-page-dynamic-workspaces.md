# 热插件动态工作区适配 0.2.2

目标为 5090 服务器 2026-10-14 构建的 Agent 页面，原版本号仍为 0.2.0-rc.2。服务器手册已改为 Host 目录、Client 导航描述和 Client 内容注册三者一致的动态发现。

src/workspace.mjs 是共享描述：导航 id 为 custom-satellite-thermal，内容 key 为 satellite-thermal。Client 同时附带 metadata 和函数 label.agentWorkspace，因为本机旧插槽运行时会丢弃 metadata。Host 通过可选 agentWorkspaces 注入注册相同描述，使用 scope.effect 释放注册；没有该服务的旧宿主仍可使用原版入口与旧菜单。

Agent 页设置可以自动列出入口并保存显示偏好。入口隐藏不卸载后端或取消原生工具。关闭面板与切换会话继续沿用前版的工程、选区及草稿保护。

本机未配置新版中央 PostgreSQL 数据服务。Agent 本地兼容组合 0.2.0-rc.2.lbk.3 使用 5090 的新页面、机器人和文件插件，保留此前已验收的独立版本管理及 clearMain 兼容回调；原生 DSH 继续管理监听与登录；网关专用的退出登录与密码设置在此组合中隐藏或停用，重新登录回到原生页面。它是明确标记的本地组合，不是服务器原包或上游发布版本。

设计结果包是独立的 @deepseek-ai/dsh-custom-design-results@0.2.0-rc.2。它不会自动读取本插件的独立工程；中央型号和 CAD 功能还需 workspaceDesign/dataService 绑定及 cadApiUrl。安装并加载查看器不代表 CAD 或热求解已经通过。本插件不迁移、覆盖独立工程，也不为 Agent 文件分支复制工程与 run。

自动检查覆盖 Host/Client 描述一致、旧插槽保留 label 的发现路径以及卸载后重新注册。网页验收另记录在 validation/agent-page-5090-validation.md。
