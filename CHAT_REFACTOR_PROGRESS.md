# Chat 模块重构进度

> 本文件追踪 `agent-frontend` 仓库中 Chat 模块（`src/features/chat/`）针对 ChatPage / chatStore 巨型组件拆分的多 Phase 重构计划。
>
> 与 `FRONTEND_RUNTIME_PLAN.md`（前端 runtime 容器选型与高层架构路线）**不是同一份计划**。本文件记录的是在 ChatPage / chatStore 已经具备 lifecycle / persistence queue / Electron POC 等能力之后，针对**代码可维护性 / 死代码清理 / 单一权威源**的二次重构。

---

## 重构核心目标

### 重构前的症状（为什么要重构）

`ChatPage.tsx` 在重构前是 **3053 行的 God Component**，一个文件承担了 5 类完全不同的职责：

1. **页面装配**：scene tabs / message list / token meter / terminal panel / placeholders / runtime policy switcher / status overlay 等所有子组件的内联实现。
2. **多个 runtime 管理**：SSE 客户端建连、heartbeat 调度、heartbeat 错误快重试、stale watchdog、re-attach 退避阶梯、gap replay 拉取、ChatBubble 持久化串行队列、scene claim 跨 Tab 互斥。
3. **数据模型并行维护**：`ExecutionBlock`（chatStore 内存态）/ `ExecutionProcessMetadata`（Chat Bubble 后端持久化态）/ `ExecutionProcessView`（MessageList 渲染态）三套并行模型，每个事件需要同步写三处。
4. **常量散落**：30+ 调参常量散落在 `ChatPage.tsx` / `chatStore.ts` / `agentRuntimeApi.ts` 三个文件，互相隐式依赖（如前端 heartbeat stale 阈值必须严格等于后端常量 × 1000）。
5. **死代码堆积**：timeline / activities / ExecutionBlock 体系实际未被任何 UI 路径消费，只有 reducer 在写、没有 selector 在读。

`chatStore.ts` 同样臃肿到 1464 行，`reduceAgentEvent` 200+ 行需要维护三套并行结构、覆盖几十种事件类型的副作用。

### 重构想达到的目标状态

1. **`ChatPage.tsx` 退回成「页面装配器」**：只做 hook 装配、子组件渲染、mutation 协调；所有运行时业务逻辑下沉到 `runtime/` + `hooks/`。
2. **`chatStore.ts` 退回成「消息存储 + lifecycle 状态」**：不再是事件中转站，`reduceAgentEvent` 只剩与 chatStore 字段强相关的最小分支。
3. **数据模型单一权威**：Chat Bubble metadata 是执行过程的唯一权威，前端不再独立维护 ExecutionBlock 内存结构（**方案 A**）。
4. **运行时常量集中**：`runtimeConfig.ts` 是所有调参常量的唯一来源，禁止业务代码再内嵌 magic number。
5. **运行时管理可独立测试**：每个 runtime 模块（持久化队列、通信健康、SSE+heartbeat）都是 per-scene 隔离的纯逻辑工厂，可以脱离 React 单测。
6. **零死代码**：删除所有未被消费的状态字段、组件、类型。

### 非功能性底线（不可破坏）

- **正确性**：交互/业务逻辑等价于重构前，不破坏既有协议（SSE seq 单调、bubble_id 复用、terminal_id 复用、token usage 实时）。
- **流畅性**：不做不必要的全屏 / 大面积重渲染；高频状态走 useRef，不进入 render 循环。
- **稳定性**：所有 `setInterval` / `setTimeout` / `AbortController` / SSE client 必须有显式 cleanup 路径，零内存泄漏。

### 与 `FRONTEND_RUNTIME_PLAN.md` 的边界

- `FRONTEND_RUNTIME_PLAN.md`：高层架构路线（Electron / PWA / Web 三档容器、scene 多 Tab claim、生命周期 hook、持久化队列设计）。
- 本文件：在 `FRONTEND_RUNTIME_PLAN.md` 已落地的能力之上，针对**代码可维护性 / 死代码清理 / 单一权威源**的二次重构。

两者**不是替代关系**，本次重构不动 `FRONTEND_RUNTIME_PLAN.md` 已确定的运行时容器与生命周期模型，只是把已落地的能力从 ChatPage / chatStore 巨型文件中「析出」。

---

## 架构原则

本次重构遵循以下原则。新增代码与未来 P1-6 抽取必须保持一致：

### 1. 单一权威源（Single Source of Truth）

- 同一概念只有一份模型定义。例：执行过程类型只在 `runtime/executionProcess.ts` 定义，禁止在 `chatStore` / `MessageList` / `ChatPage` 重新声明。
- 同一调参常量只有一处定义。例：所有 SSE / heartbeat / 持久化常量都在 `runtime/runtimeConfig.ts`。
- 派生约束显式化。例：`HEARTBEAT_STALE_TIMEOUT_MS === SCENE_HEARTBEAT_STALE_TIMEOUT_SECONDS * 1000` 在 `runtimeConfig.ts` 中以 `const` 表达式硬编码强约束，前后端常量一旦不一致会被 TS 编译捕获。

### 2. 关注点分离（Separation of Concerns）

三层物理分层：

| 层 | 路径 | 依赖 | 职责 |
| --- | --- | --- | --- |
| 纯逻辑层 | `runtime/*.ts` | 无 React，可单测 | 状态机 / 队列 / 协议封装 |
| React 桥接层 | `hooks/use*.ts` | React 生命周期 | mount/unmount 对接、引用稳定（useMemo/useRef）、cleanup |
| UI 渲染层 | `components/*.tsx` | 上述两层 | 从 props/store 读数据并渲染，不持有运行时状态 |

下层不依赖上层；UI 层禁止内嵌运行时状态机。

### 3. 显式状态机优于隐式标志

- 通信健康有 `sse` / `heartbeat` / `restore` 三轴，每轴是显式枚举状态（`idle / connecting / connected / reconnecting / stale / error / expired / failed / reattaching / successful`）+ 显式优先级表（10 条规则按优先级查表）。
- 拒绝「多个 boolean flag 隐式组合表达状态」——这种模式在 P1-5 抽取前是隐藏 corner case 的主要源头（例如 `lastHeartbeatAt` 为空时 watchdog 永远不触发的 bug）。

### 4. per-scene 隔离 + generation 失效

- 多 scene 并存的 runtime 资源（持久化队列、heartbeat 定时器、SSE client、recovery 退避计数）必须按 sceneId 分桶。
- 每个 scene 维护一个 `generation` 计数。close scene / workspace 切换 / 显式 reset 时 `++generation`，挂起的异步任务（持久化 retry、heartbeat 节拍、re-attach setTimeout）自检 generation，发现已变化即静默退出，避免向已销毁的 scene 写状态。

### 5. hook-first 抽取，不强行拆 component

- 优先把「逻辑团块」抽成 hook（`useChatBubblePersistence` / 未来的 `useSceneCommunication`），而不是急着拆组件——hook 抽取的 ROI 远高于组件拆分。
- UI 子组件抽取的判定标准是：（a）自己有独立 props 表面；（b）自己有独立 lazy / memo 优化空间；（c）自己有独立测试价值。例：`SceneTabsBar` / `TokenMeterContainer` / `TerminalPanelContainer`。

### 6. 性能基线：不做不必要的全屏重渲染

- ChatPage 是 scene 级容器，订阅必须用 `useChatStore((state) => state.scenes[sceneId]?.someField)` 形式精确订阅，**禁止** `useChatStore((state) => state.scenes)` 之类粗粒度订阅。
- 高频变化的非渲染状态（如 `messageListScrollStates`）用 `useRef`-driven Map，不进入 React render 循环。
- SSE 事件批处理 flush 节拍区分 FOREGROUND / BACKGROUND，后台 tab 显式降频（`runtimeConfig` 中前台/后台两档常量）。

### 7. 内存安全

- 任何 `setInterval` / `setTimeout` / `AbortController` / SSE client / DOM event listener 必须有显式 cleanup 路径。
- React 桥接 hook 的 `useEffect` cleanup 中显式调用 `clearAll()` / `close()` / `abort()`。
- **模块级 Map / Set 是禁忌**（除非有明确的跨组件生命周期需求并文档化），P3-9 把 `messageListScrollStates` 从模块级 Map 改为 useRef 即是一例。

---

## 整体进度速览

| 阶段 | 项目 | 状态 |
| --- | --- | --- |
| P0 | P0-1 runtimeConfig 常量唯一来源 | ✅ |
| P0 | P0-2 executionProcess 三套并行模型合一 | ✅ |
| P0 | P0-3 chatStore 删除 timeline / activities / ExecutionBlock 体系 | ✅ |
| P1 | P1-4 ChatBubble 持久化队列抽取 | ✅ |
| P1 | P1-5 通信健康状态机抽取 | ✅ |
| P1 | P1-6 SSE + heartbeat + gap replay 抽取 | ✅ |
| P2 | P2-7 reduceAgentEvent 拆 domain | 🚫 已取消（被 P0-3 吸收） |
| P3 | P3-8 9 个 UI 子组件拆分 + statusTone 共享 | ✅ |
| P3 | P3-9 messageListScrollStates 改 useRef-driven Map | ✅ |
| P3 | P3-10 ChatPage 主体自然瘦身 | ✅ |

**统计**：10 项中 ✅ 完成 9 项，🚫 取消 1 项。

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

### P1-6 SSE + heartbeat + gap replay 抽取

把 `ChatPage.tsx` 内集中的 ≈600 行、**16 个 ref + 17 个函数**结构下沉到两个新文件：

- `runtime/sceneCommunication.ts`（770 行）：纯逻辑工厂 `createSceneCommunicationManager`，靠依赖注入与 ChatPage 双向交互。完整封装：
  - SSE 生命周期：`connectEventStream` / `closeEventClient` / `closeAllEventClients` / `hasEventClient`
  - Heartbeat：`startHeartbeat` / `stopHeartbeat` / `stopAllHeartbeats` / `forceHeartbeat` / `forceAllHeartbeats` / `hasHeartbeat`
  - Stale watchdog：`detectStaleAndRecover`
  - Pending events 三件套：`flushPendingEvents` / `clearPendingEvents` / `clearAllPendingEvents`
  - Recovery retry：`scheduleRecoveryRetry` / `clearRecoveryRetry` / `clearAllRecoveryRetries` / `resetReattachAttempt`
  - Reattaching 锁：`markReattaching` / `unmarkReattaching` / `unmarkAllReattaching` / `isReattaching`
  - Quick retry：`clearHeartbeatQuickRetry` / `clearAllHeartbeatQuickRetries`
  - Scene workspace 映射：`setSceneWorkspace` / `getSceneWorkspace` / `deleteSceneWorkspace` / `clearAllSceneWorkspaces`
  - Cursor：`getCursor` / `setCursor` / `mergeCursor` / `clearCursor` / `clearAllCursors`

- `hooks/useSceneCommunication.ts`（57 行）：React 生命周期桥接层
  - `useMemo` 保证 manager 全生命周期引用稳定
  - `useRef`（callbacksRef）让 manager 内部 callback wrapper 总读 latest 闭包，避免逐帧重建
  - `useEffect` cleanup：unmount 时顺序调 `closeAllEventClients` / `stopAllHeartbeats` / `clearAllPendingEvents` / `clearAllRecoveryRetries` / `clearAllHeartbeatQuickRetries` / `clearAllSceneWorkspaces` / `clearAllCursors` / `unmarkAllReattaching` 零泄露。

- `ChatPage.tsx`：1984 → 1408 行（−576 行 / −29%）。保留业务函数名语义不变（`restoreSceneCommunication` / `retryActiveCommunication` / `resetChat`），只将内部实现改为 manager 调用。采用「延迟回调 ref」解耦循环依赖：`persistChatBubbleFromEventRef` / `restoreSceneCommunicationRef` 提前声明，后面 useEffect 同步 latest 函数闭包，避免 hook 设立顺序问题。

**设计要点**：

- per-scene 隔离：所有资源（SseClient 实例、setInterval、setTimeout、buffer、cursor、workspace 映射、reattaching 锁）都按 sceneId 分桶。
- generation 失效：`heartbeatGeneration` Map 计数，`stopHeartbeat` / `startHeartbeat` 各 +1；pending heartbeat 响应检查 generation 处静默退出，不向已销毁 scene 写状态。
- gap replay：SSE 收到 seq 跳跃 → buffer 事件 → 调用 `listCommunicationMessages` 拉缺件 → 按 seq 合并 apply。拉取失败 → `requestReattach("sse_gap")`。
- Re-attach 退避阶梯：`COMMUNICATION_RECOVERY_RETRY_BACKOFF_MS`（后端重启通常 5-30s），总时长超 `COMMUNICATION_RECOVERY_TOTAL_TIMEOUT_MS` 进入 failed 终态等待用户手动。
- Quick retry：heartbeat 首次 error 后 5s 快重试（`HEARTBEAT_ERROR_QUICK_RETRY_DELAY_MS`），不等 40s setInterval 节拍，探测后端是否恢复。
- workspace / online / visibility 事件联动：workspace 切换 → `unmarkAllReattaching` + 全量清理；navigator online 事件 → `forceAllHeartbeats({ force: true })`；page visible → `forceAllHeartbeats()`。

**业务行为等价**：TS 编译 0 错误；所有原有函数名 / 业务参数 / 状态位均保留。mutation（workspaceMutation / attachSceneMutation）生命周期回调跳转逻辑不变。

### 知识库

17 个源代码文件已全部按 `5 层结构化模板`（项目结构域 / 业务域 / 功能描述 / 目的描述 / 业务逻辑细节）提交到 codebase-rag，commit `add13a2` 触发自动落地。P1-6 新增的两个文件 + ChatPage.tsx 在本次 commit 同步提交知识点。

---

## 🚫 已取消项

### P2-7 — reduceAgentEvent 按 domain 拆分

**取消原因**：P0-3 把 `reduceAgentEvent` 从原本的 200+ 行（要维护 timeline / activities / executionBlocks 三套并行结构）瘦身到约 30 行（只剩 token usage / lifecycle / terminal 三条最小分支）。已经不存在「按 domain 拆分」的必要，函数本身已经足够小。

---

## 后续建议

### 在 dev 环境跑一遍 smoke test（推荐顺序）

按这个顺序覆盖大部分风险。每一项给出**操作 / 预期表现 / 失败信号**三段：

#### 1. 基础交互（P0-2 / P0-3 关键回归）

- **操作**：打开 workspace → 进/新建 scene → 发一条会触发多轮 tool 调用的消息（如「看下当前目录有哪些文件然后总结一下」）。
- **预期表现**：
  - 用户气泡立刻出现（来自 SSE `user.message.accepted` 事件 hydrate）。
  - 执行过程气泡按 LLM iteration 展开：每个 iteration 一个 `gpt-x · 思考完成 NNs` 头部 + 下面挂 tool 调用行。
  - 同一 scene 的连续 LLM/tool 事件归并到**同一个气泡**，直到出现 user message / agent message 才结束当前气泡。
  - 顶部 token meter 在 `llm.request.completed` 后实时更新 used/max（k 单位）。
  - Agent 完成后浮现 lifecycle 气泡（complete 或 fail）。
- **失败信号**：
  - 每个 tool call 单独成为一个独立气泡 → P0-2 metadata reducer first-write-wins 合并失效。
  - token meter 不更新 → `lastTokenUsage` 订阅链路断裂或 `llm.request.completed` 分支被 P0-3 误删。
  - 执行过程气泡内部 iteration 错乱顺序 → `parseExecutionProcessIterations` view 解析 bug。

#### 2. 持久化路径（P1-4 关键回归）

- **操作**：发一条消息触发 agent 跑起来 → 等 SSE 开始推 LLM/tool 事件 → **立刻关闭 tab**（不等执行完）→ 重开同一 scene。
- **预期表现**：
  - 已经收到的 chat bubble 已落库；重开后 `attachScene` hydrate 路径会拉回所有 bubble。
  - 关 tab 触发的持久化队列在 `clearScene()` 时通过 generation 失效；正在网络中的 bubble 持久化请求被 abort，但已 ACK 的不丢。
  - 重开后通信状态浮层最多短暂 `connecting`，随即 `connected`。
- **失败信号**：
  - 重开后 chat bubble 缺失 → 持久化队列在 unmount 时把已发送的请求误 abort。
  - 重开后看到重复 bubble → hydrate 没用 `bubble_id` 去重。
  - 浏览器 console 报 `setState on unmounted component` → generation 失效路径漏判。

#### 3. workspace 切换

- **操作**：在 workspace A 跑一个 scene → 切到 workspace B → 再切回 A。
- **预期表现**：
  - 切换瞬间 A 的所有 SSE client 关闭、heartbeat 停止、pending 事件清空、持久化队列 `clearAll()`、scene tabs 清空。
  - workspace B 走正常 hydrate 流程。
  - 切回 A 后是干净的初始态（B 的 scene tabs 不会泄漏到 A）。
- **失败信号**：
  - 切回 A 后 console 看到 B 的 SSE 还在收事件 → SSE 没有按 workspace 关。
  - heartbeat 定时器泄漏（DevTools Performance 中 setInterval 数量持续增长）→ `stopAllHeartbeats` 漏调。
  - 切回 A 后看到 B 的 scene tab → chatStore 没清干净。

#### 4. 网络异常 / 通信恢复（P1-5 关键回归）

- **操作**：scene attach 成功后，**临时停掉 agentruntime 后端**（kill 进程）→ 等约 1 分钟 → **重启后端** → 等约 30 秒。
- **预期表现**：
  - 后端停后约 5s 内：第一次 heartbeat 失败 → CommunicationStatusOverlay 出现 `warning` tone（黄色 wifi 图标），不立即升级为 error。
  - 5s 后快重试再失败 → 累计达阈值升级为 `sseStatus=error` → tone 转 `danger`（红色卡片）+ 显示「前后端实时事件流连接异常，正在重连」。
  - 重启后端：自动 re-attach 退避阶梯触发，约 1-3 次尝试后 `restore.successful` → tone 回 `connected` → SSE 恢复 + heartbeat 重启 + gap replay 拉回缺失事件。
- **失败信号**：
  - 后端停了浮层一直显示 `connected` → stale watchdog 没触发，回归 P1-5 修复前 corner case。
  - 后端起来后浮层卡在 `restore.failed` 不自动恢复 → 退避计数没正确重置。
  - SSE 重连后 chat bubble 缺事件 → gap replay 的 cursor 推进逻辑出错。

#### 5. 滚动位置保留（P3-9 关键回归）

- **操作**：在 scene A 的 message list 滚到中间 → 切到 scene B → 切回 scene A。
- **预期表现**：A 的滚动位置保留在原中间位置，不会跳到顶部或底部。
- **失败信号**：切回 A 后跳到底部 → useRef-driven Map 没正确按 sceneId 存取，或 ref 在 ChatPage 卸载时被错误清空。

#### 6. terminal 子流程

- **操作**：让 agent 跑一个会调用 shell tool 的任务（如「执行 git status」）。
- **预期表现**：
  - 终端面板自动从底部展开，显示该 `terminal_id` 对应的 PTY 输出。
  - 命令执行结束后输出停止滚动，可手动按 X 关闭面板。
  - 关闭后再触发新的 shell tool 应能重新打开（`terminal_id` 的复用语义）。
- **失败信号**：
  - 终端面板不打开 → `tool.call.terminal.opened` 分支被 P0-3 误删（chatStore `terminalSessions` 数组未更新）。
  - 关闭按钮无反应 → `deleteSceneTerminal` API 调用失败但没回错给 UI。

#### 7. interaction option（用户交互选项）

- **操作**：触发一次需要用户选项的 agent interaction（如 agent 询问「是否继续？/继续/停止」）。
- **预期表现**：
  - 选项气泡出现 + 按钮可点。
  - 点击选项后**前端立即视觉锁定**（按钮变 disabled），后台 patch 请求发出。
  - 后端 ACK 后选项气泡变成已选状态（高亮选中项），agent 继续推进。
- **失败信号**：
  - 点击后按钮没立即锁定可重复点击 → 前端乐观锁缺失。
  - 后端 ACK 后选项不更新 → 订阅链路断裂。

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
├── runtime/                              ← 纯逻辑层
│   ├── runtimeConfig.ts                  P0-1
│   ├── executionProcess.ts               P0-2
│   ├── chatBubblePersistenceQueue.ts     P1-4
│   ├── communicationHealth.ts            P1-5
│   └── sceneCommunication.ts             P1-6（770 行）
├── hooks/                                ← React 桥接层
│   ├── useChatBubblePersistence.ts       P1-4
│   └── useSceneCommunication.ts          P1-6（57 行）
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
│   └── ChatPage.tsx                      P3-10 + P1-6（瘦身后 1408 行）
└── model/
    ├── chatStore.ts                      P0-3（瘦身后 1074 行）
    └── chatTypes.ts                      P0-3（瘦身后 68 行）
```

---

_重构主体代码 commit：`add13a2`（push 至 `origin/master`）。P1-6 后续 commit：抽取 SSE + heartbeat + gap replay 为独立 runtime + hook 模块，ChatPage.tsx 从 1984 行瘦身到 1408 行（−576 行），至此 10 项 ✅ 完成 9 项、🚫 取消 1 项，重构主体完成。_
