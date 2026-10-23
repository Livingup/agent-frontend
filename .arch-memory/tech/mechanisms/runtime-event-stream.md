# 实时事件流 runtime-event-stream

- 方案：同一 Chat scene 只建立一条 SSE/communication stream；多个 Agent 实例共享 transport，业务隔离在 reducer 与 projection 层按 metadata.agent_instance_id 完成。
- 方案：所有实时事件、gap replay、乐观消息、ACK、baseline 与增量水合统一经 chatEventCoordinator 接入；业务代码不得跳过 Coordinator 直接写 UI Store。
- 方案：chatStore 保存场景业务权威状态；conversationUiStore 与 timelineUiStore 是左右投影；ConversationPane 与 TimelinePane 独立订阅各自切片。
- 方案：每个 scene 维护传输游标与已应用游标；发生 seq 跳跃时按 after_seq 拉取 communication 日志补齐，缺口仍不连续时走 re-attach 与 ChatBubble 水合。
- 不变量：coordinator 的 lastAppliedSceneSeq 只来源于当前传输流游标（attach snapshot 的 maxSeq）；持久化气泡的 communication_seq 不得用于初始化活动流水印。
- 不变量：历史水合与实时事件使用同一去重与幂等 reducer；重复事件、重连事件与后台恢复事件不得产生重复 UI。
- 方案：前台按 16ms、后台按 250ms 批处理 flush；单 scene 待处理事件上限 200，达到上限立即 flush；gap replay 单次上限 4000。
- 方案：scene 缓存按 hot/warm/cold 分级，chatStore、conversationUiStore 与 timelineUiStore 按 tier 收紧消息、执行块与终端行配额；running 执行与未决交互必须 pin 住。
- 不变量：左右 projection hook 不得回退订阅或全量扫描 chatStore.messages；scope 未就绪时返回稳定空对象。
- 方案：task_boundary 由 chatEventRouter 派发独立 DTO，分别进入会话侧与执行监控侧。
- 禁止：不得按 Agent 实例拆分 SSE/communication transport。
