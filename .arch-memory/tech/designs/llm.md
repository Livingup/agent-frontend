# LLM 调用 llm · 技术设计

## LLM 资源管理
- 方案：Providers、Models、Policies 三个子页共享 settingsApi 的查询 key；内置服务商与模型不显示删除入口（依据 LLM-01）。
- 方案：删除服务商、模型或策略前使用共享确认能力；确认后重新校验引用关系再提交。
- 方案：策略组保存校验或接口报错时统一采用全局 useAppConfirm 弹窗展示完整信息，不使用操作栏截断省略显示（依据 LLM-05）。
- 不变量：被模型接入项引用的模型元数据不得删除（依据 agentruntime:LLM-07）。

## Codex 接入
- 方案：托管 Codex 使用固定 provider id、固定 API base、空 API Key 与零重试；只允许 codex_responses 绑定。
- 方案：Codex 账号面板支持浏览器授权与设备授权，授权完成后清空临时授权状态与一次性凭据（依据 LLM-02）。
- 方案：Codex 模型只允许绑定 codex_responses 接入，provider 与 model 绑定在保存前校验。
- 禁止：托管 Codex 不得回退到 API Key（依据 LLM-03、agentruntime:LLM-05）。
