# Agent 执行 agent_execution · 技术设计

## 多 Agent 展示
- 方案：左侧会话与右侧执行监控都按 agent_instance_id 建立 scope；Agent tab 状态只读取该 scope 的 runtimeState，不用 scene runStatus 兜底（依据 AGENT_EXECUTION-01）。
- 方案：右侧执行块由 executionProcess 从持久化气泡与实时事件生成，按轮次与 iteration 聚合 LLM 与工具状态；运行中的执行块在缓存降级时 pin 住。
- 不变量：scene 级 SSE 只建立一条，Agent 隔离只在 projection 层完成（→ mechanisms/runtime-event-stream）。

## 执行事件
- 方案：tool_call_started 到达后才创建工具活动；llm.content.delta 只更新既有气泡或调试流，不作为工具调用渲染依据（依据 AGENT_EXECUTION-02）。
- 方案：agent_lifecycle 派生的 lifecycle_frontend_message 与 ask_user_requested 进入左侧会话；其余生命周期事件只更新状态（依据 AGENT_EXECUTION-03）。
- 方案：执行气泡与 LLM、工具状态由 executionProcess 统一生成，ChatPage 通过 bubblePersistenceSink 接入持久化 Outbox，不保留本地增量水合旁路（依据 AGENT_EXECUTION-04）。
- 方案：右侧边栏问题列表（Focus Problem）通过 useFocusContextQuery 挂载刷新（staleTime: 5s, refetchOnMount: true）与事件驱动失效结合，保留生命周期与业务状态展示（依据 AGENT_EXECUTION-04）。
- 方案：运行时策略切换在会话存在历史消息且为云端压缩策略时，前置弹窗拦截切至非云端压缩策略（依据 AGENT_EXECUTION-05）。
- 不变量：task_boundary 只由 chatEventRouter 分流，左右两侧各自消费专用 DTO（→ mechanisms/runtime-event-stream）。
- 禁止：ChatPage 不得本地重复聚合执行气泡。
- 方案：上下文压缩页面（ContextCompressionPage）支持配置全局 OpenAI Responses 原生云端流内压缩策略组（openai_responses_compaction_policy_group_id），仅展示已开启云端压缩的策略组供选择；云端压缩执行过程通过 llm.request.* 事件流自动投影至右侧边栏 LLM TimeLine 实时展示（依据 AGENT_EXECUTION-06）。
