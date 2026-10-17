# 业务总览

## 领域清单
| 域 | 类型 | 职责 | 文件 |
|---|---|---|---|
| runtime-auth | 支撑 | 前端对本机 Runtime 登录会话的感知与登录态切换：Runtime Token 的本地存取，会话失效信号的统一感知（判定以后端返回的 code 为准），以及回到登录态；对应后端 agentruntime 的 auth 域，通信流 SSE 的失效事件对应后端 communication 域 | domains/runtime-auth.md |
| focus_context | 支撑 | 前端对 Agent 问题列表的展示与更新感知，以及内脑模型策略与提示词页面；对应后端 agentruntime 的 focus_context 域 | domains/focus_context.md |
