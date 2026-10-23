# 技术总览

## 架构基线
- 启动链路固定为 src/main.tsx → src/app/router.tsx → RuntimeAuthGate → AppShell → 业务路由；/pdf-viewer 是独立页面。
- 代码按 src/features/<域>/ 与 src/shared/ 组织；features 内按 api、hooks、model、runtime、components 分层。
- 服务端状态用 TanStack Query，客户端状态用 Zustand；DTO、请求函数与 query key 工厂写在 api，纯视图模型与 UI store 写在 model。
- 所有 HTTP 请求经 shared/api/httpClient.requestJson；错误以 HttpError(message, status, body) 向上抛出。
- Runtime 认证与引导由 shared/runtime/RuntimeAuthGate 统一承载；mode 不是 ready 时不渲染业务子树。
- Token 由 shared/api/runtimeAccess 读写 localStorage；Runtime base URL、Bearer 头与 query token 使用边界由该模块统一选择。
- SSE、重放、乐观消息、ACK、baseline 与增量水合统一进入 chatEventCoordinator；chatStore 是场景业务唯一权威。
- 左右 UI 分别消费 conversationUiStore 与 timelineUiStore；chatEventCoordinator 与 executionProcess 是执行聚合的唯一权威。
- 共享交互使用 AppInteractionProvider；共享资源页使用 shared/components/ResourceManagement 与 app-* 主题 token。
- Electron 主进程通过 electron/main.mjs 代理 REST/SSE，preload 仅暴露 window.spreadDesktop；renderer 保持 sandbox 与 contextIsolation。
- 测试用 scripts/*.test.mjs（node --test 加 vite ssrLoadModule）；npm run typecheck 与 npm run build 是构建前检查。

## 技术机制清单
| 机制 | 解决的问题 | 使用域 | 文件 |
|---|---|---|---|
| app-interaction | 统一异步确认、通知与焦点恢复 | agent_definition、focus_context、image_generation、llm、logs_management、mcp、scene、workspace | mechanisms/app-interaction.md |
| runtime-event-stream | 单场景实时事件接入、游标重放与左右投影隔离 | agent_execution、conversation_message、focus_context、scene、terminal | mechanisms/runtime-event-stream.md |
| runtime-delivery | 三端 Runtime 地址、认证头与 Electron 代理 | auth、conversation_message、file_resource、logs_management、scene | mechanisms/runtime-delivery.md |

## 全局技术约定
- TECH-01 Chat 主工作台、终端面板、Composer、事件流与本地队列必须常驻；切换非 Chat 路由只隐藏，不得卸载。
- TECH-02 终端输出必须通过 xterm 与 presentation buffer 增量写入，不得把每一行输出变成 React 节点或全局状态大数组。
- TECH-03 ChatBubble 创建与 patch 必须按 scene 串行持久化队列，具备 timeout、有限 retry、场景清理取消与 resync 协调；禁止无序 fire-and-forget 写入。
- TECH-04 raw events、终端可见行、工具输出 preview、written-id 集合、待处理事件队列与错误日志必须有明确上限或淘汰策略。
- TECH-05 三端必须共享同一业务 Renderer；平台判断集中在 runtimeAccess、AppShell、共享 layout primitives 与 presentation adapter，不得散落在业务服务、API client、持久化队列或 scene reducer。
- TECH-06 桌面使用顶部一级导航，不得包含应用级全局左 rail；mobile-web 必须是单列任务控制台，不得把桌面三栏等比例缩小。
- TECH-07 业务界面主题必须使用 app-* token 或 shared/theme/classes.ts；终端、代码高亮与外部文档渲染可例外。
- TECH-08 前台消息、生命周期与关键工具状态可见延迟目标为 100ms 内；终端输出为 50-100ms；正常输出压力下主线程 long task 不得超过 50ms。
- TECH-09 后台运行 1 分钟与 10 分钟后恢复必须通过 replay 或 snapshot 达到正确状态，不得丢消息、重复消息或卡住持久化队列。
