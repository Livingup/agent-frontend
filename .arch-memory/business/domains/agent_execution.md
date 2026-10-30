# Agent 执行 agent_execution

## 需求约束
- AGENT_EXECUTION-01 同一 scene 内多个 Agent 实例必须按 metadata.agent_instance_id 隔离展示；scene 级 runStatus 不得作为各 Agent 状态的兜底。
- AGENT_EXECUTION-02 工具调用仅限在 Runtime 推送完整 tool_call_started 后展示，不得渲染未完成的 LLM tool_use。
- AGENT_EXECUTION-03 生命周期消息仅限通过 agent_lifecycle 派生的 lifecycle_frontend_message 与 ask_user_requested 进入主对话区。
- AGENT_EXECUTION-04 LLM 与工具执行状态及执行气泡必须由 chatEventCoordinator 与 executionProcess 统一聚合；ChatPage 不得重复聚合。
- AGENT_EXECUTION-05 当前会话已有消息且当前使用的是开启云端上下文压缩的策略组时，聊天界面运行时策略切换必须前置拦截切换到非云端压缩策略；仅限当前任务处于活跃执行/暂停中且持有会话消息时前置拦截，任务终态（已完成/失败/取消）后不予拦截。
- AGENT_EXECUTION-06 上下文压缩设置面板必须提供全局 OpenAI Responses 原生云端流内压缩策略组选择；云端压缩请求过程必须通过 llm.request.* 事件在右侧边栏 LLM TimeLine 面板中实时投影。
