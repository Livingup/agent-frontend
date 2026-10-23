# 日志管理 logs_management · 技术设计

## 日志工作区
- 方案：/logs 下按 overview、cleanup、llm-http 三个子页组织；清理入口只存在于 /logs/cleanup（依据 LOGS-01）。
- 方案：清理按预览、确认、执行两阶段推进；执行前重新校验预览结果与当前请求一致，不一致时重新预览（依据 LOGS-03）。
- 方案：只在任务状态为 queued 或 running 时每秒轮询，进入终态立即停止。
- 方案：capabilities 不支持安全物理释放时降级为 logical_only 并明确提示（依据 LOGS-04）。
- 不变量：前端不提供 TTL、定时任务或后台自动删除配置（依据 LOGS-02）。

## LLM HTTP Trace
- 方案：Trace 列表与详情按 llm_request_id 查询，详情展示 upstream attempts 与响应状态。
- 方案：未收到 HTTP 响应时显示 “HTTP RESPONSE STATUS NOT RECEIVED”，不得推断状态码。
- 不变量：callback 快照只表示回调时观察到的内容，不得当作 socket 级原始报文；legacy trace 不得当作回调原文。
