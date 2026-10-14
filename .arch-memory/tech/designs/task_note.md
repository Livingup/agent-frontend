# task_note · 技术设计

## Note 快照读取与刷新
- 方案：Note 快照是服务端状态，放在 TanStack Query（key ["task-note", taskId, agentInstanceId]，staleTime=Infinity，依据 TASK_NOTE-02）；Inspector Tab、密度、分节折叠是客户端状态，放在 taskNoteUiStore；防抖定时器放在 chatEventCoordinator
- 方案：/note 响应先经 normalizeTaskNoteResponse 归一化，再由 buildTaskNoteView 生成视图模型
- 不变量：useTaskNoteQuery 是 Note 快照的唯一读取入口，TaskNotePanel 与 TimelinePane 共用同一份缓存
- 不变量：task_note.updated 驱动的 Note 缓存失效只写在 chatEventCoordinator
- 不变量：/note 仅依赖 agentruntime 契约字段；watermark.updated_at、watermark.covered_until_seq、unbound、mission_id 回显不属于契约

## 上下文压缩页
- 方案：观察者 LLM 策略经 /api/context-compression/settings 读写；观察者提示词经 /api/context-compression/observer-prompt 只读展示（TASK_NOTE-08）
- 禁止：context-compression 模块的 api 文件放在模块根目录、组件内直写 useQuery、内联 query key 是既有偏差，新代码不得沿用
- 禁止：model 与 components 直接 import Note DTO 类型（如 MissionItem）是既有偏差，新代码不得沿用
