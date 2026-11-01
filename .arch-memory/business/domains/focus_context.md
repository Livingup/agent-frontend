# 焦点上下文整理 focus_context

## 需求约束
- FOCUS_CONTEXT-01 收到 agent.focus.updated 时，问题列表仅限在用户正查看该 Agent 的问题列表 Tab 时重新请求；其他情况只标记失效，不得发请求，不得显示未读标记。
- FOCUS_CONTEXT-02 问题列表不得定时轮询，不得在窗口聚焦时刷新。
- FOCUS_CONTEXT-03 任务结束（agent.task.completed / failed / cancelled，或结束任务会话成功）时必须清除全部问题列表缓存。
- FOCUS_CONTEXT-04 Agent 实例不存在（404）时，问题列表不得自动重试，不得提供重试入口；认证失效时不得重试。
- FOCUS_CONTEXT-05 taskId 为空时，问题列表不得发请求。
- FOCUS_CONTEXT-06 内脑系统提示词在前端仅限只读展示。
- FOCUS_CONTEXT-07 问题列表必须完整展示问题当前结论，并支持查看历史分段结论历史（conclusion_history）。
- FOCUS_CONTEXT-08 LLM Timeline 与执行监控面板必须区分并展示不同压缩类别（OpenAI 云端压缩与 T2 全局压缩）。
