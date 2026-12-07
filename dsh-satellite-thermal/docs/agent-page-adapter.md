# Agent 页面适配版 0.2.1

本版基于热插件 0.2.0，为 `@deepseek-ai/dsh-custom-agent-page@0.2.0-rc.2` 增加底部入口和中央热设计面板，同时保留原版 DSH 的右侧栏入口。

## 接入

- 导航：`custom.agent.nav`，id 为 `custom-satellite-thermal`。
- 内容：`custom.agent.workspace`，key 为 `satellite-thermal`。
- 在 Agent 页的生效菜单 `layout.workspace` 或共享设置 `agentPage.workspace` 中追加：

```json
{"plugin":"custom-satellite-thermal","name":{"zh":"热设计","en":"Thermal Design"}}
```

仅安装插件不会修改管理员的显式菜单。中央面板使用页面提供的标题、正文样式与关闭动作。

## 会话与数据

未选会话时显示空态，不创建 `sessionId=undefined` 的 iframe。切换会话会重建工作台，项目及选区从热服务已有的会话绑定恢复。标签与尚未发送的问题按会话保存在浏览器 sessionStorage，关闭后重新打开可恢复。

带入聊天使用原生 `inputActions.setDraft`，保留已有草稿、实际项目 ID 与修订号；消息验证来源 iframe、同源与会话标识。工作台只有收到父页面实际回执后才显示成功，失败或超时保留问题。不自动发送模型请求。

轻量热服务继续使用 0.2.0，NX worker 协议不变。Agent 文件版本树不会自动复制独立热服务的项目与 run；本版未增加热项目分支或多账户项目授权协议。

## 验证

运行 `npm test`（plugin、web）及 `npm run build`（web、plugin）。自动检查覆盖空会话渲染、会话地址编码、草稿保留、消息验证与会话隔离，以及原有代理、MCP 和上下文行为。

网页安装和使用记录见后续 `validation/agent-page-web-validation.md`；仅以实际完成的检查为准。
