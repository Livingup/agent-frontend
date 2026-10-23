# Agent 定义 agent_definition

## 需求约束
- AGENT_DEFINITION-01 Agent 定义保存必须保留表单未展示的 builtin_background_agent、disabled 与 allowed_llm_policy_group_ids，不得因表单回写丢失。
- AGENT_DEFINITION-02 Agent 定义提交前必须按 agentruntime:AGENT_DEFINITION-03 去重本地工具、MCP 工具、Skill、子 Agent 与允许策略组 ID，并排除自身。
