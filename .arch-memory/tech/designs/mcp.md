# MCP 接入 mcp · 技术设计

## 服务管理
- 方案：服务列表展示连接状态；inspect 与工具列表查询只在 connected 时启用（依据 MCP-01）。
- 方案：未连接服务提供显式连接按钮，点击后触发连接并刷新状态。
- 方案：传输方式只提供 stdio 与 streamable-http 两种表单，字段按选择分支显示（依据 agentruntime:MCP-02）。
- 不变量：MCP 工具 schema 只从服务端读取，前端不缓存为 Agent 定义的一部分（依据 agentruntime:AGENT_DEFINITION-09）。
