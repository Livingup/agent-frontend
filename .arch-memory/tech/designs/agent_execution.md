# Agent 执行 agent_execution · 技术设计

## 多 Agent 展示
- 方案：左侧会话与右侧执行监控都按 agent_instance_id 建立 scope；Agent tab 状态只读取该 scope 的 runtimeState，不用 scene runStatus 兜底（依据 AGENT_EXECUTION-01）。
- 方案：右侧执行块由 executionProcess 从持久化气泡与实时事件生成，按轮次与 iteration 聚合 LLM 与工具状态；运行中的执行块在缓存降级时 pin 住。
- 不变量：scene 级 SSE 只建立一条，Agent 隔离只在 projection 层完成（→ mechanisms/runtime-event-stream）。

## 执行事件
- 方案：tool_call_started 到达后才创建工具活动；llm.content.delta 只更新既有气泡或调试流，不作为工具调用渲染依据（依据 AGENT_EXECUTION-02）。
- 方案：agent_lifecycle 派生的 lifecycle_frontend_message 与 ask_user_requested 进入左侧会话；其余生命周期事件只更新状态（依据 AGENT_EXECUTION-03）。
- 方案：执行气泡与 LLM、工具状态由 executionProcess 统一生成，ChatPage 通过 bubblePersistenceSink 接入持久化 Outbox，不保留本地增量水合旁路（依据 AGENT_EXECUTION-04）。
- 方案：运行时策略切换在会话存在历史消息且为云端压缩策略时，前置弹窗拦截切至非云端压缩策略（依据 AGENT_EXECUTION-05）。
- 不变量：task_boundary 只由 chatEventRouter 分流，左右两侧各自消费专用 DTO（→ mechanisms/runtime-event-stream）。
- 禁止：ChatPage 不得本地重复聚合执行气泡。

## 云端压缩配置与展示
- 方案：全局云端压缩策略在上下文压缩设置页单独选择，候选仅展示已开启云端压缩的策略组（依据 AGENT_EXECUTION-06）。
- 方案：云端压缩复用现有执行气泡与右侧 LLM TimeLine 投影，采用独立用途标识和专属状态文案，不维护另一套压缩运行态（依据 AGENT_EXECUTION-06）。
