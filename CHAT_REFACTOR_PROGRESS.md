# Chat 模块重构进度

> 本文件追踪 `agent-frontend` 仓库中 Chat 模块（`src/features/chat/`）针对 ChatPage / chatStore 巨型组件拆分的多 Phase 重构计划。
>
> 与 `FRONTEND_RUNTIME_PLAN.md`（前端 runtime 容器选型与高层架构路线）**不是同一份计划**。本文件记录的是在 ChatPage / chatStore 已经具备 lifecycle / persistence queue / Electron POC 等能力之后，针对**代码可维护性 / 死代码清理 / 单一权威源**的二次重构。

---

## 整体进度速览

| 阶段 | 项目 | 状态 |
| --- | --- | --- |
| P0 | P0-1 runtimeConfig 常量唯一来源 | ✅ |
| P0 | P0-2 executionProcess 三套并行模型合一 | ✅ |
| P0 | P0-3 chatStore 删除 timeline / activities / ExecutionBlock 体系 | ✅ |
| P1 | P1-4 ChatBubble 持久化队列抽取 | ✅ |
| P1 | P1-5 通信健康状态机抽取 | ✅ |
| P1 | **P1-6 SSE + heartbeat + gap replay 抽取** | ❌ **未做** |
| P2 | P2-7 reduceAgentEvent 拆 domain | 🚫 已取消（被 P0-3 吸收） |
| P3 | P3-8 9 个 UI 子组件拆分 + statusTone 共享 | ✅ |
| P3 | P3-9 messageListScrollStates 改 useRef-driven Map | ✅ |
| P3 | P3-10 ChatPage 主体自然瘦身 | ✅ |

**统计**：10 项中 ✅ 完成 8 项，❌ 未完成 1 项，🚫 取消 1 项。

**当前 commit**：`add13a2`（已 push 到 `origin/master`）。

---

## ✅ 已完成项（已 commit + push）

### P0-1 `runtime/runtimeConfig.ts` 常量唯一来源

- 抽出 30+ 调参常量为唯一来源：拖拽分栏尺寸、SSE 事件批处理 flush 间隔、ChatBubble 持久化超时与重试退避、SSE cursor / gap replay 上限、终端历史回放上限、heartbeat 间隔与 stale watchdog 阈值、re-attach 退避阶梯与总时长上限、Scene cache tier 裁剪阈值、调试 storage key。
- 派生约束：`HEARTBEAT_STALE_TIMEOUT_MS` 严格等于后端 `SCENE_HEARTBEAT_STALE_TIMEOUT_SECONDS * 1000`。

### P0-2 `runtime/executionProcess.ts` 三套并行模型合一

- 合并原 `ExecutionBlock`（chatStore 内存模型）/ `ExecutionProcessMetadata`（ChatPage 持久化模型）/ `ExecutionProcessView`（MessageList 渲染模型）三套并行模型。
- **方案 A**：Chat Bubble metadata 是唯一权威，前端不再独立维护 ExecutionBlock 内存结构。
- 三层职责清晰：`normalizeExecutionProcessMetadata` → `reduceExecutionProcessMetadata`（事件 → metadata）→ `parseExecutionProcessIterations`（metadata → view）。
- 命名风格分层：metadata 用 snake_case（与后端对齐），view 用 camelCase（与 TS 习惯对齐）。

### P0-3 chatStore + chatTypes 死代码清理

- `chatStore.ts`：1464 → 1074 行（−390 行）。
- `chatTypes.ts`：140 → 68 行（−72 行）。
- 删除字段：`timeline` / `activities` / `executionBlocks` / `iterations` / `iterationLLM`。
- 删除类型：14 个 `TimelineItem` / `ActivityItem` / `ExecutionBlock` / `IterationBlock` / `IterationLLM` 派生类型。
- `reduceAgentEvent` 仅保留 `llm.request.completed`（更新 `lastTokenUsage` + `contextWindowMax`）和 `agent.lifecycle.message`（更新 lifecycle）和 `tool.call.terminal.opened`（追加 terminalSession）三条最小分支。

### P1-4 ChatBubble 持久化队列

- `runtime/chatBubblePersistenceQueue.ts`：纯逻辑队列工厂，per-scene 串行执行；支持 timeout / retry backoff / generation 失效（`clearScene` 后老任务自主退出）/ AbortController 中止 / Map 析构释放。
- `hooks/useChatBubblePersistence.ts`：React 生命周期桥接层；`useMemo` 保证 queue 引用稳定，`useEffect` cleanup 在 unmount 时 `clearAll()` 避免内存泄漏。

### P1-5 通信健康状态机

- `runtime/communicationHealth.ts`：显式建模 sse / heartbeat / restore 三轴 FSM 子状态。
- `getCommunicationView`：10 条优先级（restore.failed > restore.reattaching > heartbeat.expired > heartbeat.error > sse.error > sse.stale > sse.reconnecting > sse.connecting > sse.idle > 默认 ok）。
- `shouldRecoverStaleHeartbeat`：stale watchdog 判定，**修复了原 corner case**——attach 后首次 heartbeat 失败时 `lastHeartbeatAt` 为空，watchdog 永远不触发。新实现回退到 `lastErrorAt ?? attachedAt`。

### P3-8 9 个 UI 子组件 + statusTone 共享

从 `ChatPage.tsx` 拆出：

- `AgentStatusBadge.tsx`
- `CommunicationStatusOverlay.tsx`
- `RuntimePolicySwitcher.tsx`
- `SceneTabsBar.tsx`
- `TokenMeterContainer.tsx`
- `TerminalPanelContainer.tsx`
- `ChatPlaceholders.tsx`（`WorkspacePicker` + `ProjectLoadingPlaceholder` + `SceneAttachPlaceholder` 三个空态合一）
- `statusTone.ts`：`StatusTone` → Tailwind className 共享调色板（badge / banner / button / dot 四种位置）

同时**删除** `ActivityTimeline.tsx`（P0-3 后无消费方）。

### P3-9 messageListScrollStates 改 useRef-driven Map

- 之前是组件级 useState，ChatPage unmount 时丢失滚动位置。
- 改为模块级 `Map<sceneId, { scrollTop, lastMessageId }>`，跨 ChatPage mount/unmount 持续保留。

### P3-10 ChatPage 主体自然瘦身

- ChatPage.tsx：3053 → 1984 行（−1069 行 / −35%）。
- 不强行抽取，只通过 P0-1/P0-2/P0-3/P1-4/P1-5/P3-8/P3-9 的副作用自然下沉。

### 知识库

17 个源代码文件已全部按 `5 层结构化模板`（项目结构域 / 业务域 / 功能描述 / 目的描述 / 业务逻辑细节）提交到 codebase-rag，commit `add13a2` 触发自动落地。

---

## ❌ 未完成项

### P1-6 — SSE + heartbeat + gap replay 抽取为独立 runtime 模块

**为什么留着**：本次 commit 体量已经达到 18 文件 / +1694 / −1796，再叠加 P1-6 单独 +600 行抽取会让 review 与回滚成本过高。

**当前状况**：SSE 连接管理 + heartbeat scheduler + gap replay buffer 三段逻辑仍**集中在 `ChatPage.tsx`** 中，约占用 600 行，分布大致：

- `connectEventStream(sceneId)`：创建 `createAgentCommunicationClient` SseClient、`getAfterSeq` cursor 注入、`onOpen` / `onEvent` / `onError` 回调
- `enqueueAgentEvent` / `flushPendingEvents`：FOREGROUND/BACKGROUND 两档 flush 节拍批处理
- `bufferCommunicationEvent` / `drainBufferedCommunicationEvents`：SSE 与 replay 事件的 seq 严格排序合并
- `replayCommunicationGap`：调 `listCommunicationMessages` 拉取缺失事件
- `startHeartbeat` / `stopHeartbeat` / `sendSceneHeartbeat`：per-scene `setInterval` + in-flight 锁 + force flag 限流绕过
- `detectStaleHeartbeats`：watchdog `setInterval` 调用 `shouldRecoverStaleHeartbeat`
- `scheduleHeartbeatErrorQuickRetry` / `clearHeartbeatErrorQuickRetry`：连续 error 快速重试
- `restoreSceneCommunication(reason)`：close SSE → stopHeartbeat → markRestoring → re-attach 退避阶梯
- 若干 ref：`eventClientsRef` / `pendingEventsRef` / `flushTimeoutsRef` / `communicationSeqCursorRef` / `bufferedCommunicationEventsRef` / `heartbeatTimersRef` / `heartbeatInFlightRef` / `heartbeatGenerationRef` / `consecutiveHeartbeatErrorsRef` / `recoveryRetriesRef` / `lastEventAtRef` / `lastHeartbeatAtRef` / `attachedAtRef`

**抽取目标设计**：

```text
runtime/
  sceneCommunication.ts        # 单 scene 的 SSE+heartbeat+recovery 状态机
  sceneCommunicationManager.ts # 多 scene 工厂，类似 chatBubblePersistenceQueue 模式
hooks/
  useSceneCommunication.ts     # React 生命周期桥接层
```

接口面：

- `attach(sceneId, options)` → 启动 SSE + heartbeat
- `detach(sceneId)` → 关闭一切定时器与 client
- `forceHeartbeat(sceneId)` → visibility / online 事件触发
- `requestReattach(sceneId, reason)` → 用户点击「重新连接」
- `getHealthState(sceneId)` → 暴露给 ChatPage 渲染 CommunicationStatusOverlay
- 事件回调：`onAgentEvent`（往 chatStore appendEvents + 触发 ChatBubble 持久化）

**为什么不容易**：

1. heartbeat 调度与 lifecycleState（visible/hidden/blur）紧密绑定，要保留 force heartbeat on visibility return 行为
2. recovery 退避阶梯使用 ChatPage 中的 `recoveryRetriesRef` Map，需要 manager 自己持有
3. SSE 事件回调里调用了 `persistChatBubbleFromEvent`，这是 ChatPage 持有的本地函数（依赖 `chatBubblePersistence` queue + buildExecutionProcessBubbleBody），manager 抽出来后必须把回调外部注入
4. cursor 单调递增的语义跨 attach 周期保留，manager 内部要正确暴露 `getAfterSeq` 给 SSE client

**建议在独立 PR 推进**，不要塞进当前 PR。

---

## 🚫 已取消项

### P2-7 — reduceAgentEvent 按 domain 拆分

**取消原因**：P0-3 把 `reduceAgentEvent` 从原本的 200+ 行（要维护 timeline / activities / executionBlocks 三套并行结构）瘦身到约 30 行（只剩 token usage / lifecycle / terminal 三条最小分支）。已经不存在「按 domain 拆分」的必要，函数本身已经足够小。

---

## 后续建议

### 在 dev 环境跑一遍 smoke test（推荐顺序）

按这个顺序覆盖大部分风险：

1. **基础交互**：打开 workspace → 进/新建 scene → 发消息 → 看 LLM 执行过程气泡多 iteration 展开（tool 调用 + LLM 思考链）+ token meter 更新
2. **持久化路径**：发完消息后**立刻关 tab** → 重开同一 scene → 验证 chat bubble 已落库且能 hydrate（关键：P1-4 generation 失效路径）
3. **workspace 切换**：切到另一个 workspace → 再切回来 → 验证旧 scene 清干净、新 workspace 正常加载
4. **网络异常**：临时停掉 agentruntime 后端 → 观察通信状态浮层是 `warning/danger` → 重启后端 → 观察自动 reattach 恢复 + heartbeat 重启
5. **滚动位置（P3-9）**：scene 滚到中间 → 切到别的 tab → 切回来 → 验证滚动位置保留
6. **terminal 子流程**：触发一次有 shell tool 的 agent task → 验证终端面板开启 + 输出滚动 + 手动关闭按钮可用
7. **interaction option**：触发一次需要用户选项的 agent interaction → 点选项 → 验证 UI 立即锁定 + 后端 patch 成功

### 风险点关注

- **P0-3 chatStore 删除大量字段**：zustand 的 `set` / `get` 在动态访问时绕过 TS 类型检查，需要在运行时验证没有残留代码访问 `state.timeline` / `state.activities` 等已删字段
- **P0-2 executionProcess metadata reducer**：iteration 边界判断、first-write-wins / last-write-wins 合并逻辑只能在真实多轮 SSE 事件序列上验证
- **P1-4 持久化队列**：generation 失效 + AbortController abort + retry backoff 需要真实 close-tab / switch-workspace 场景触发
- **P1-5 communicationHealth**：`getCommunicationView` 10 条优先级 + stale watchdog 需要真实断网 / heartbeat 失败触发
- **P3-9 useRef-driven scrollStates**：HMR / 路由切换下的边界

### 紧急回滚

如果生产环境出问题，回滚到 `1364e18`（本次 commit 的 parent）即可恢复重构前状态。建议先打一个保护 tag：

```powershell
git tag refactor-chat-pre-prod 1364e18
```

---

## 关键文件索引

```
src/features/chat/
├── runtime/                              ← 新增：纯逻辑层
│   ├── runtimeConfig.ts                  P0-1
│   ├── executionProcess.ts               P0-2
│   ├── chatBubblePersistenceQueue.ts     P1-4
│   └── communicationHealth.ts            P1-5
├── hooks/                                ← 新增：React 桥接层
│   └── useChatBubblePersistence.ts       P1-4
├── components/
│   ├── AgentStatusBadge.tsx              P3-8
│   ├── ChatPlaceholders.tsx              P3-8
│   ├── CommunicationStatusOverlay.tsx    P3-8
│   ├── RuntimePolicySwitcher.tsx         P3-8
│   ├── SceneTabsBar.tsx                  P3-8
│   ├── TerminalPanelContainer.tsx        P3-8
│   ├── TokenMeterContainer.tsx           P3-8
│   ├── statusTone.ts                     P3-8
│   ├── MessageList.tsx                   P3-9 + 引用 runtime/executionProcess
│   └── ChatPage.tsx                      P3-10（瘦身后 1984 行）
└── model/
    ├── chatStore.ts                      P0-3（瘦身后 1074 行）
    └── chatTypes.ts                      P0-3（瘦身后 68 行）
```

---

_最后更新：2026-05-17 commit `add13a2`_
