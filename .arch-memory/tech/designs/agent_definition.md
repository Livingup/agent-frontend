# Agent 定义 agent_definition · 技术设计

## 定义表单
- 方案：表单提交前统一归一化：保留未展示的 builtin_background_agent、disabled 与 allowed_llm_policy_group_ids，去重工具、MCP、Skill、子 Agent 与策略组 ID，并从 available_sub_agent_ids 排除自身（依据 AGENT_DEFINITION-01、AGENT_DEFINITION-02）。
- 方案：Agent 定义列表与 MCP 工具选择复用 studioApi；MCP 工具仅在服务已连接时可选。
- 不变量：可用子 Agent 候选必须排除禁用定义（依据 agentruntime:AGENT_DEFINITION-05）。
- 禁止：保存请求不得携带远程 MCP 工具 schema（依据 agentruntime:AGENT_DEFINITION-09）。

## 提示词
- 方案：提示词片段编辑器按连续行唯一匹配提交；保存前展示预览，任一编辑失败时整批不写入（依据 agentruntime:AGENT_DEFINITION-06）。
- 方案：系统提示词预览抽屉只读展示按数组顺序拼接后的片段。
