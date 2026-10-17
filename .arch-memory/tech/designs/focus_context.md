# focus_context · 技术设计

## 问题列表读取与刷新
- 方案：问题列表是服务端状态，放在 TanStack Query（key ["focus-context", taskId, agentInstanceId]，staleTime=Infinity，gcTime 10 分钟，依据 FOCUS_CONTEXT-02）；Inspector Tab 是客户端状态，放在 inspectorUiStore；防抖定时器放在 chatEventCoordinator
- 方案：只发一次请求（offset=0、limit=500），total 大于已返回条数时底部提示截断数量，不做翻页
- 方案：agent.focus.updated 在用户正看该 Agent 问题列表 Tab 时按 taskId:agentId 防抖 150ms 后重拉，其他情况只标记失效（FOCUS_CONTEXT-01）
- 方案：视图模型按 parent_id 组树、深度优先、同级保持创建顺序，parent_id 找不到的当作根节点；状态与整理文案在 focusProblemView 生成
- 方案：Inspector 两个 Tab 统一使用 timeline 宽度，不提供宽度切换
- 不变量：useFocusContextQuery 是 /focus 的唯一读取入口
- 不变量：组件只依赖视图模型类型，不得 import /focus DTO

## 内脑设置页
- 方案：内脑 LLM 策略经 /api/context-compression/settings 读写；内脑提示词经 /api/context-compression/inner-brain-prompt 只读展示并显示 prompt_version（FOCUS_CONTEXT-06）
- 方案：不提供机制时序图页（重画需要 UI 设计参与）
- 禁止：context-compression 模块的 api 文件放在模块根目录、组件内直写 useQuery、内联 query key 是既有偏差，新代码不得沿用

## 旧压缩事件
- 方案：context_compression.* 不做实时投影；已持久化的旧气泡由 executionProcess 与 MessageList 只读渲染
