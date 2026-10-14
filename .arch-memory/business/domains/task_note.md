# Task Note task_note

## 需求约束
- TASK_NOTE-01 收到 task_note.updated 时，Task Note 快照仅限在用户正查看该 Agent 的 Task Note Tab 时重新请求；其他情况只标记失效，不得发请求，不得显示未读标记。
- TASK_NOTE-02 Task Note 快照不得定时轮询，不得在窗口聚焦时刷新。
- TASK_NOTE-03 任务结束（agent.task.completed / failed / cancelled，或结束任务会话成功）时必须清除全部 Task Note 缓存。
- TASK_NOTE-04 Agent 实例不存在（404）时，Task Note 不得自动重试，不得提供重试入口；认证失效时不得重试。
- TASK_NOTE-05 taskId 为空时，Task Note 面板不得发请求。
- TASK_NOTE-06 文件类产物必须按路径折叠为净变化展示；同一任务内先创建后删除的文件不得展示。
- TASK_NOTE-07 已裁剪的 Mission 仅限展示归档时间与结果摘要。
- TASK_NOTE-08 观察者系统提示词在前端仅限只读展示。
