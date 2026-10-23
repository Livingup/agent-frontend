# 会话消息 conversation_message · 技术设计

## 左侧会话展示与分页
- 方案：沿用既有混合消息游标接口，以单页前探确认左侧会话候选，不扩展后端分页协议（依据 COMMUNICATION-02）。
- 方案：未揭示的候选页由 TanStack Query 持有，左侧消息及展开窗口保留在既有客户端投影；不迁移权威会话状态或右侧执行投影（依据 COMMUNICATION-04）。
- 方案：连续非左侧记录保留原始分页进度，分批让出执行不作为结束条件；前探停在首个可揭示候选页，不自动展开完整会话。
- 方案：原始基线来源由既有事件协调链路确认，过滤后的空投影不作为服务端无历史的证据。
- 方案：首屏仅有右侧执行记录时继续查找左侧对话并自动补回首批，欢迎空态以已证实无左侧对话为前提。
- 不变量：候选证据必须随当前工作集变化重新成立，已全部进入当前可见列表的候选不得继续作为历史入口的依据（COMMUNICATION-02）。
- 禁止：以全局禁用滚动或固定像素抵消修正空态溢出（COMMUNICATION-03）。
- 不变量：左侧历史前探与展开不回写右侧执行投影，不替代既有实时消息持久化通路。

## 左右隔离
- 方案：ConversationPane 只订阅 conversationUiStore，TimelinePane 只订阅 timelineUiStore；消息列表按稳定 key 增量更新。
- 方案：conversationUiStore 按 hot/warm/cold 保留 200/100/0 条可渲染消息，未决交互 pin 住；可见窗口默认 100 条，主动展开的历史单独计入配额。
- 不变量：ConversationPane 与 TimelinePane 只接收 sceneId、agentInstanceId 与稳定回调，父层重绘时子树必须可 bailout。
- 不变量：MessageList 空态必须隐藏历史 Header，历史状态由 deriveConversationHistoryView 推导（依据 COMMUNICATION-03）。

## 大输出
- 方案：大 diff、大工具输出与大命令输出只渲染 preview；完整内容经 artifact/cursor 接口按需读取（依据 COMMUNICATION-06）。
- 禁止：不得把完整终端输出或完整工具输出放入 Markdown 气泡。
