# 工具运行时 tool · 技术设计

## 工具活动流
- 方案：工具开始、参数预览、完成状态与错误信息由右侧执行监控展示（依据 TOOL-01）。
- 方案：大工具输出与大 diff 只展示 preview，完整内容经 artifact/cursor 接口读取（依据 COMMUNICATION-06）。
- 方案：工具详情页复用 studioApi 的目录接口；图片生成与网络工具设置作为 Tools 页独立 Tab。
- 不变量：未收到完整 tool_call_started 前不得创建工具活动节点（依据 AGENT_EXECUTION-02）。
- 方案：前端调试元素选择事件由 chatStore 组装为携带目标页面、调试页面与元素上下文的草稿消息，调试会话本身由后端工具创建。
