# 20261017-empty-message-history

> 后续执行记录（工作区未提交）：用户授权“好的，那么剩下的由你来修改吧。全权由你来修改。不用提交”后，已补齐本文件核验附录 D1～D7 的实现缺口并运行回归。当前修改、测试结果、实现细化与基线既有失败见 [执行与回归记录](../testing/20261017-empty-message-history-regression.md)。下文方案及针对 `495bf19` 的只读核验原文保留为当时记录，不代表后续执行状态。

## 0. 元信息

- 仓库：`G:\project\agent\agent-frontend`，`master` @ 设计基线 `fc8b09c4df2e0a93f7fb42e4d35da93cc2914d80`。
- 用户实现快照：`495bf1907b30c3ff7f6a7dc5e152bd4fb42009bd`（`fix(chat): eliminate empty state history header and unwanted scrollbar`）；由用户/执行侧提交。归档前工作树干净。
- 日期：2026-10-17（本机日期）；需求核验与设计开始于2026-10-16。
- 设计阶段：前端现状核验 → 前端技术设计 → 用户批准 → 用户自行实现 → 前端只读对应核验 → 正式归档与架构记忆校准。
- 跳过阶段：未激活Scout，因咨询与改动范围明确，由前端设计直接核验；未激活UI，前端确认沿用既有样式和用户已明确的显示规则，无新增视觉判断；未激活后端，沿用已有接口，不改变后端契约或业务规则。
- 设计档位：前端标准设计；后端不涉及。
- 角色映射：前端设计 `agent-instance-3c75ddcada3c4ed3983a8e6f6a7bb23d`；系统编排 `agent-instance-aac7f4abbdab4e06967183201d9b40a9`；其他角色未激活。
- 用户确认记录：技术方案确认原话为“通过。我已经手动按照设计文档修改了。”；这是方案批准与用户实现自述，不替代独立测试或DOM验收。
- 归档范围：本文件与前端 `.arch-memory/`；不修改或代提交应用源码、测试、配置、`AGENTS.md` 或其他仓库文件，不push。
- 记忆模式：代码落地；依据用户需求、已批准方案与前端对上述实现快照的只读核验。已批准规则不因实现偏差而弱化，偏差单列于附录。
- 原文保留：第6节与只读核验附录由前端设计提供；除正式约束编号替换及对应编号状态说明外，不改写技术内容。
- 来源凭证：前端方案原文 SHA256 `8606e714f083c0cd54be735b6f99fd7620c9920f191f542d2957950af82976bb`；只读核验原文 SHA256 `a1800eb144350246333a694e1ca024ab7ee45d0d2b9caa89a8232bef597f0c6c`。
- 验证边界：本次编排/前端设计未运行应用类型检查、实现测试或浏览器DOM验收；不将验收用例清单记为已通过结果。

## 1. 需求原文

### 初始核验请求

> 看下前端现在为什么初始没有消息时，会出现“滚动查看历史消息呢？，他不是只有在存在历史消息未加载的时候才出现吗？还有没有消息时为什么右侧出现滚动滑块啊？

用户另附他人分析与空消息界面截图，请求：

> 你看下分析的准确吗？

### 修改建议与需求对齐

> 前端给出的修改建议是什么？

> 对了，用户期望的是“是只有在存在历史消息未加载的时候才出现滚动查看历史消息”，没有消息时右侧不因该出现滚动滑块
> 现在是按这个需求设计修改的吧

> 需求对齐了吗？
> 设计好了吗？
> 为什么问我无关的问题呢？

### 方案批准及实现反馈

> 通过。我已经手动按照设计文档修改了。

## 6. 前端技术架构与执行清单

以下为用户已批准的前端方案归档正文，整体嵌入主文档“## 6. 前端技术架构与执行清单”。子章节沿用原方案0–9编号，正文中的“第N节”指本节内对应子章节；技术内容不因实现偏差而改写。第1节的旧源码事实属于设计基线，当前实现结论另见只读核验附录。

### 0. 状态与核验基线

- 状态：**用户已批准的前端技术方案**。技术方案确认原话：**“通过。我已经手动按照设计文档修改了。”** 本确认与执行侧实现自述不等同于本轮独立测试验证。
- 任务：只有确有尚未展示、可继续加载的历史时，才显示历史入口；空消息时不因历史 Header 或包装层产生额外滚动。
- 设计档位：**标准设计**。涉及既有虚拟长列表、服务端游标分页、实时投影与多 Agent 状态隔离；不引入新虚拟化/持久化方案，不构成重设计。
- 项目形态：老项目。实际涉及仓库仅 `G:\project\agent\agent-frontend`，分支 `master`。设计基线为 `fc8b09c4df2e0a93f7fb42e4d35da93cc2914d80`（方案形成时工作树干净）；实现核验快照为 `495bf1907b30c3ff7f6a7dc5e152bd4fb42009bd`（最终核验时工作树干净）。后者由用户/执行侧提交，不是本Agent提交。
- 依赖核验：react-virtuoso 声明 `^4.12.3`，锁定及安装 `4.18.6`；安装的 TanStack React Query 为 `5.100.7`。不升级依赖。
- 设计阶段读取的记忆：`.arch-memory/business/overview.md`、`tech/overview.md`、`tech/structure.md`、`tech/designs/runtime-auth.md`、`tech/designs/focus_context.md`。设计时没有已登记的 chat/history 专项约束或机制文件。未读取 `.ui-memory/`。归档时的communication领域归属见第10节。
- Skill：已读取 `frontend-architecture-standard`（层次、单一状态归属、规则与副作用分离）和 `frontend-tech-architecture-standard`（沿用 Virtuoso、游标分页、取消/晚响应、前插锚点）。
- 本次不做：后端协议/数据库变更；右侧 LLM TimeLine 滚动条调整；消息分类规则重写；SSE、canonical/投影架构重构；全局滚动样式重写；新增状态库、浏览器测试框架、Worker 或本地持久化。
- 本文中的回归与 DOM 测量是**执行侧验收步骤**，不是本轮已运行或已通过的测试。

### 1. 架构基线与事实依据

| 项 | 既有基线与本次沿用方式 | 依据 |
|---|---|---|
| 分层与命名 | `src/features/chat/{api,model,hooks,components,runtime}`；camelCase 文件、use* Hook，zustand Store 留在 model | `.arch-memory/tech/overview.md:4–11`，`conversationUiStore.ts`、`useAgentUiProjection.ts` |
| 请求 | `shared/api/httpClient.requestJson`；API 文件持有 DTO/请求函数/query keys，抛 HttpError。新分页适配返回 ChatMessage 模型，不把 DTO 送入新 Hook/组件 | `src/shared/api/httpClient.ts:40–60,80–96,108–119`，`src/features/chat/api/agentRuntimeApi.ts:779–795` |
| 状态 | 既有左侧 UI 工作集用 conversationUiStore，右侧用 timelineUiStore；新增尚未提交的预取页只在 TanStack Query，不能再建消息 Store | `hooks/useAgentUiProjection.ts:77–79,130–134`；`shared/api/queryClient.ts` |
| 业务/展示规则 | 左侧可渲染和身份合并复用 conversationProjection；新增历史显示规则写 model 纯函数；请求/重试由 Hook 组织 | `model/conversationProjection.ts:15–27,51–59,61–85` |
| 实时入口 | Coordinator 负责 generation、baseline/增量合并和 Router 分流；新增首屏分页证据必须在这个已验代数入口建立 | `runtime/chatEventCoordinator.ts:174–180,219–241,261–346` |
| 路由/权限 | 不改路由。沿用 RuntimeAuthGate；feature 不自行根据 401 清 Token | `src/app/router.tsx:20–30`、`.arch-memory/tech/designs/runtime-auth.md:4–6` |
| 错误/提示 | 底层 HttpError/认证失效通道不变，历史查询失败用现有恢复提示区域和既有按钮样式，不新建通知系统 | `model/messageListHydration.ts`、`components/MessageList.tsx:922–969` |
| 测试 | `scripts/*.test.mjs` + node:test + Vite ssrLoadModule；DOM 高度需要真实浏览器验收 | `.arch-memory/tech/overview.md:11`、`scripts/chat-ui-isolation.test.mjs:1–49` |

补充已证实事实（以下简写路径均在 `src/features/chat/`）：

- Header 无消息守卫，false 时仍渲染“已加载全部”；空态是 h-full（`components/MessageList.tsx:693,706–731,878–919`）。Virtuoso 4.18.6 的 Header 和 EmptyPlaceholder 同属满高 viewport，空态替代 List（`node_modules/react-virtuoso/dist/index.mjs:2456,2503–2519,2536–2547,2610–2637`）。本次消除额外 Header，而非修改正确的空态满高语义。
- 无 uiScope 的 EMPTY 投影原本 false，但 hydrateScope 即使收到 [] 也沿用或缺省 true。Router 输入已过滤，Coordinator 又合并过 canonical，因此不能用 hydrateScope 的空数组代表 REST 原始结果为空（`model/conversationUiStore.ts:294–310`、`runtime/chatEventRouter.ts:176–193`）。
- `ListChatBubbleMessagesResponse` 只有 messages/limit/before_sort_order，没有 has_more（`api/agentRuntimeApi.ts:238–242`）；满 30 条不是有更多会话历史的证据。
- 当前本地隐藏数来自 retained allVisibleMessages 减可见窗口；它不是服务端数量。现有加载逻辑却先判断 !hasMorePrevious，随后总从 visibleMessages 最小 sortOrder 发请求，并在没有持久化游标时写 false（`components/MessageList.tsx:389–465`）。
- 原实现最多扫描 5 页且游标只存局部，连续 timeline 页可能一再重扫相同区间。新方案每次只保留一页，但不能以 5 页用尽为“没有历史”的证据。

### 2. 需求映射与验收目标

对应关系：chat 前端左侧会话投影 ↔ 现有 Agent-scoped ChatBubble 查询；不建立新的后端业务规则。用户原话：“是只有在存在历史消息未加载的时候才出现滚动查看历史消息”“没有消息时右侧不因该出现滚动滑块”。

| 编号（本方案的验收追踪编号） | 明确条件 |
|---|---|
| A1 | 历史入口仅限 `当前 scope 可操作 && 当前左侧非空 && 确有未展示的左侧历史`。unknown、满页、恢复未完成都不得冒充 available |
| A2 | 当前左侧为空时，历史 Header 及占高包装层必须不存在；不得以 overflow:hidden 或固定减 44px 代替修复 |
| A3 | 已加载到本地但被窗口隐藏的历史必须可展开，且不得受服务端 exhausted 阻止；数量只代表本地隐藏数 |
| A4 | 服务端存在更早的可渲染消息时必须最终可达；仅 timeline 页、重复页内容或恰好满页均不得误判耗尽 |
| A5 | 首屏未完成、首屏失败、成功空结果、只有 timeline 的首屏必须区分；只有已证实空会话才能显示欢迎空态 |
| A6 | 新增历史检查失败必须有用户可达的重试路径；取消、失败、失效响应不得被解释为无历史 |
| A7 | 切换 Agent/Scene、重新恢复、缓存淘汰后的旧响应不得写入新上下文，也不得重建已清除 scope |
| A8 | 前插/本地展开保持阅读位置；首条实时消息、底部跟随、右侧 Timeline 隔离与既有窗口额度不得回归 |

已批准的前端需求约束（已分配 communication 领域正式编号，编号映射见主文档第9节）：`COMMUNICATION-02` 历史入口仅限有确定的可加载历史证据；`COMMUNICATION-03` 空态不得存在占高历史 Header；`COMMUNICATION-04` 本地窗口隐藏与服务端历史知识必须分离；`COMMUNICATION-05` 历史请求结果仅限当前 scope/代数/工作集版本使用。

### 3. 唯一状态归属与类型

#### 3.1 本地工作集与首屏来源

继续由 conversationUiStore 持有消息、loadedHistoryCount、hiddenConversationMessageCount，不迁移 canonical，不改变右侧 Store。删除本 Store 与 AgentConversationProjection 上的可选/缺省 `hasMorePrevious` 和 `isLoadingPrevious`，删除仅为旧请求服务的 setLoadingPrevious，避免两份真假冲突。

新增 model 类型（`model/conversationHistory.ts`）：

```ts
type HistoryKnowledge = 'unknown' | 'available' | 'exhausted'
type ConversationHistoryOrigin = {
  revision: number
  hydrationGeneration: number
  beforeSortOrder: number | null // null 表示从服务端最新页检查，不等于 exhausted
  upperSortOrder: number | null  // latest重查时的历史快照上界，排除此后新增尾部
  knownEmpty: boolean           // 仅已验代数的原始 REST 空基线可以置 true
}
type ConversationHistoryPage = {
  requestedBeforeSortOrder: number | null
  rawCount: number
  nextBeforeSortOrder: number | null // 非空原始页所有记录的最小 sort_order
  maxSortOrder: number | null        // 原始页最大sort_order，用于首次latest检查锁定快照上界
  messages: ChatMessage[]            // 按已有规则过滤、排序后的左侧模型，最多 30 条
}
type ConversationHistoryScanState = {
  sessionId: string
  scopeId: string
  originRevision: number
  hydrationGeneration: number
  cursor: number | null
  upperSortOrder: number | null
  exhausted: boolean
  scannedPageCount: number
  yielded: boolean
}
```

- `ConversationScopeUiState.historyOrigin` 是**前端工作集版本与来源元数据**，不是服务器 has_more。revision 使用模块内单调递增分配器，不在 clearAll 时回拨，scope 重建获得新 revision。
- `ensureHistoryScope(scopeId, sceneId, agentInstanceId, generation)` 仅由当前有效面板的 Hook 初始化缺失 scope；产生空工作集与 unknown 来源，不得显示欢迎已空结论。
- 预取页的唯一数据容器是 TanStack Query；Hook 不把页再复制到 useState/zustand。扫描游标/暂停标志为 Hook 的 useReducer 状态；查询 loading/error 直接消费 Query，知识态由纯函数派生。
- `available` 仅指当前 Query 页仍含至少一条与最新本地工作集不等价的、左侧可渲染历史；`exhausted` 仅指有效空基线或游标检查获得原始空页，且只针对服务端这段待检查区间。即便 exhausted，本地隐藏数仍可能大于 0。
- 界面是否“可操作”必须同时满足：有实际 Scene/解析后的 Agent ID和对应runtimeState；当前 activeScene 与 selectedAgent 对得上；hydrationState=ready；Coordinator 无该 scope 水合屏障；origin.hydrationGeneration 与 Coordinator 当前代数相同；Hook 会话版本与 origin.revision 一致。不得把不存在 runtimeState 的情况缺省为 ready；不以Agent是否running/released限制历史只读。
- 展示模型精确接口：`ConversationHistoryView = {header:'hidden'|'load_more'|'loading'; canReveal:boolean; hiddenLocalCount:number; emptyState:'restoring'|'checking'|'failed'|'ready_empty'|null; showProbeError:boolean}`；`ConversationHistoryStatusPresentation = {title:string; detail:string; isFailure:boolean; canRetry:boolean}`。
- `ConversationHeaderNotice` 的Virtuoso入口参数为 `{context?:MessageListContext}`；context缺失返回null。`MessageListContext = {historyView:ConversationHistoryView; hydrationState:AgentHydrationState; probePresentation:ConversationHistoryStatusPresentation|null; onReveal:()=>void; onRetry:()=>void; retryPending:boolean; hiddenNoticeWrapperClassName:string; hiddenNoticeClassName:string; emptyPlaceholderClassName:string}`。EmptyPlaceholder同样仅接context。
- `MessageListHydrationNotice` 保留现有 `{hydrationState,compact?}` 调用，同时增加可选 `{presentation?:ConversationHistoryStatusPresentation; onRetry?:()=>void; retryPending?:boolean}`；提供presentation时使用其文案/图标/可重试标志，不伪造AgentHydrationState。retry按钮在原内容内，样式沿用原历史按钮。

#### 3.2 派生规则（唯一实现在 model）

`deriveConversationHistoryView({scopeReady, visibleCount, hiddenLocalCount, knowledge, candidateCount, queryPending, queryError, commitPending})` 返回 `header: 'hidden' | 'load_more' | 'loading'`、`canReveal`、`emptyState: 'restoring' | 'checking' | 'failed' | 'ready_empty' | null`、`showProbeError`。

| 条件 | 历史 Header | 操作/其他展示 |
|---|---|---|
| scope 未恢复/恢复失败/身份无效 | hidden | 现有恢复中/失败提示；不启动历史检查或用户分页 |
| visibleCount=0 | hidden，含所有包装层 | unknown 时空态显示检查中；失败在空态内重试；exhausted 才欢迎；查到候选自动恢复到列表 |
| scopeReady 且 visibleCount>0，hiddenLocalCount>0 | load_more | 每次仅展开本地最多 30 条；无需等服务端检查 |
| scopeReady 且非空，本地无隐藏，服务端 available 且 candidateCount>0 | load_more | 提交当前预取页中的新历史，然后继续检查下一页 |
| 非空，本地无隐藏，unknown/checking/error/exhausted | hidden | error 使用独立恢复提示；其余无历史文案 |
| 用户揭示操作正在原子提交且仍有可揭示项 | loading | 禁重入，不把后台预检查显示成“正在加载更早消息” |

- 加载入口统一采用现有 pill 样式，文案 `向上滚动查看历史消息`；只有本地隐藏数大于零时可用 `向上滚动查看更早 N 条消息`。不得显示服务端未加载总数。
- 本次删除“已加载全部历史消息”分支；已耗尽且本地无隐藏时整段消失。点击与 startReached 调用同一个 `revealPrevious()`，后者另外保留现有不在底部、非滚动位置恢复中的防自动加载条件。

### 4. 可靠证据与连续分页算法

#### 4.1 首屏证据的唯一入口

1. `ChatEventCoordinator.dispatchBaselineHydration` 在既有 owner/scene/generation 校验通过后，**从原始 batch.bubbles、在 canonical 合并之前**取得 rawCount、最小及最大有效 sort_order。
2. 既有 canonical/Router 投影成功之后，调用新增 `chatEventRouter.routeConversationHistoryOrigin`，把 `{generation, rawCount, minRawSortOrder, maxRawSortOrder, baselineConversationMessages}` 交 conversationUiStore 的 `recordHistoryOrigin`。后者更新来源与 revision，upperSortOrder取该基线/已知工作集的最大持久化序号。baselineConversationMessages 只作为此次校验入参，不持久存第二份。
3. rawCount=0 才记 knownEmpty=true。rawCount>0：beforeSortOrder=minRawSortOrder、knownEmpty=false，即便少于首屏 limit 100 也不据此推断 exhausted；后续取原始空页证实结束。
4. 如原始 baseline 的左侧消息因合并较新的本地消息后被工作集裁掉，seed 改为 beforeSortOrder=null、knownEmpty=false，从最新页检查，避免跳过已被裁掉的区间。判定复用身份别名，不按数组引用或 id 单字段判断。
5. Router 的普通 hydrateScope([])、缓存恢复、canonical 重建都没有权威空结果语义，不能设 knownEmpty。`dispatchSceneRestore` 的重建将来源失效为 unknown/latest。
6. `beginHydration`、有效 cancel、transport generation reset、clearScene/clearAll 均通过 Router 使存在 scope 的 historyOrigin 失效并换 revision/代数（clear 清理时也可直接移除），不改变原有消息合并/通信水位职责。传给Store的generation必须等于该次操作后getHydrationGeneration返回的实际值；例如clearAll若清代数至0，不能给仍保留的scope写成另一个数字。history revision分配器仍不回拨。
7. 初始尚无成功基线但已存在有效 ready Agent 的场景：Hook ensureHistoryScope 后，从最新页（cursor=null）验证，不拿默认 ready 当作空历史的证据。已有首屏 hydrating/failed 的情况下不抢先发第二条恢复链路。

#### 4.2 单页 API 与 Query 配置

新增 `api/conversationHistoryApi.ts`：

```ts
fetchConversationHistoryPage(
  sceneId: string, agentInstanceId: string, beforeSortOrder: number | null,
  signal: AbortSignal,
): Promise<ConversationHistoryPage>
conversationHistoryKeys.session(sceneId, agentInstanceId, originRevision, sessionId)
conversationHistoryKeys.page(sceneId, agentInstanceId, originRevision, sessionId, cursor)
shouldRetryConversationHistoryQuery(failureCount: number, error: unknown): boolean
```

- 请求现有 `listSceneChatBubbles(sceneId,{limit:30,before_sort_order:cursor??undefined,agent_instance_id}, {signal,timeoutMs:10000})`。只为该函数扩展 options 支持 signal；不修改网络字段/URL/响应。
- API 内校验 messages 确为数组（缺字段/非法 shape 不是 []）；逐条校验 scene/Agent owner，sort_order 必须是有限正数，带 cursor 时必须严格小于 cursor。原始非空页却不能得到严格递减 cursor，抛 `ConversationHistoryProtocolError`，不得标 exhausted 或无限重试。
- 从**全部原始记录**计算 rawCount/nextBeforeSortOrder；在 API 适配内调用既有 chatBubbleToMessage，再复用 isConversationRenderableMessage、现有排序/去重规则，返回模型。不要因过滤后空页丢掉 raw cursor。旧转换函数虽然位于 model，本次仅复用，不迁移整个 DTO 体系。
- Query key 为 session 前缀加 cursor。`staleTime: Infinity`、`gcTime: 60000`、`refetchOnWindowFocus:false`、不保留上一 key 的 placeholderData。候选页保持当前 Hook 的 Query observer，等待用户期间不因 gcTime 被回收。
- 每次游标推进后移除上一页 query；消费、失效或离开面板后 cancel+remove 本 session 前缀。稳定状态只保留一页待消费数据，不建立无限页缓存。
- 暂时网络错误/超时/HTTP 5xx 最多自动重试 1 次，间隔 1000ms；Abort、协议校验失败、4xx、RuntimeAuthInvalid 不自动重试。401 仍走公共认证通道，feature 不清 Token。

#### 4.3 扫描、证据更新与消费顺序

1. 活跃面板 ready 后，以 historyOrigin 初始化扫描。knownEmpty 直接 exhausted；否则 unknown，从 origin.beforeSortOrder 查询一页。
2. 查询成功前后都检查当前 session/scope/origin.revision/generation。陈旧成功或陈旧错误均只清理资源，不更新状态/发提示。
3. 用当前 retained messages 的身份别名集过滤 Query 页：只有与任何本地消息均不等价的可渲染消息才是候选。复用/导出现有 `conversationProjectionMessageAliases`，不能只比较 bubble_id，以免 optimistic→ACK→durable 同一消息被当成历史。latest重查还必须排除sort_order大于session.upperSortOrder的记录（仍用整页计算下一cursor）；初始没有任何持久化边界时，在第一次成功的非空latest页把upper锁为该页maxSortOrder，之后不随实时尾部扩大。新尾部记录仍由原有实时/基线管线处理，不贴成“更早历史”。
4. 原始空页：本次扫描 exhausted；本地隐藏项仍可展开。原始非空而没有新候选（纯 timeline、不可展示 tool 结果或全为已知别名）：更新 cursor=该原始页最小 sort_order，移除该页 cache，检查下一页。
5. 每连续检查 5 个非候选页，使用可取消的 setTimeout(0) 让出一次执行，然后**从已推进的 cursor 继续**。5 只是让出频率，不是总页上限，也不是 exhausted 依据。每个 scope 同时至多 1 个查询；仅当前可见面板检查，document hidden 暂停/取消当前页，返回前台从最后完成的 cursor 续查。
6. 首次得到至少一个新候选：停止前探，knowledge=available。非空列表不直接插入候选；保留这一页，等待用户点击/向上到达顶部。预取仅为证实，不自动展开全部历史。
7. 本地隐藏数>0 时 `revealPrevious` 优先执行 `expandHistoryWindow(scopeId,30,expectedRevision)`，只增大 loadedHistoryCount；即使 remote exhausted/unknown/error 也能展开。
8. 本地没有隐藏且候选仍有效时：持同步 ref 锁，重新读取最新工作集和代数、过滤重复，再调用 `prependMessages(..., candidates, expectedRevision)`。该 action 只更新左侧，返回是否接受；拒绝就失效会话，不能继续推进 cursor。成功后移除候选页、cursor 前进到原始页最小 sort_order，恢复 unknown，再检查下一页。
9. 每个消费动作更新前后都依照当前 scope 操作；重复点击/startReached 在同一 tick 最多提交一次。候选因实时同步已全部进入本地时自动视为已消费区间，推进 cursor，不能保留一个实际无内容的历史按钮。
10. **空列表补救**：首屏只有 timeline 不能既显示欢迎又封死历史。仍执行上述扫描；若得到新候选且当前 visibleCount 仍为 0，则自动把第一批候选提交为该会话的首个可见页（不是显示空态 Header），随后转为正常非空分页。若检查到原始空页才显示欢迎；检查失败显示空态失败+重试。
11. 不以消息最小 sort_order 重新推算扫描 cursor。较早的 pinned pending 交互可能与最新基线之间存在未加载区间，必须从原始页 cursor 检查并用别名排除已知项，不能从 pinned 的最小值直接跳过中间。

#### 4.4 实时、缓存淘汰与重入

- 普通实时追加、ACK 更新不改变已证明的旧区间耗尽结论，也不因一条新消息把 exhausted 改回 true；本地隐藏数作为独立证据照常派生。
- computeScopeDerivations 的实际保留结果若淘汰了此前存在的持久化左侧消息（按别名比对，排除身份升级/合并），说明扫描覆盖发生缺口：递增 historyOrigin.revision、beforeSortOrder=null、knownEmpty=false，upperSortOrder取此次裁剪前后已知持久化消息的最大序号，从最新页重新检查。适用于 append 配额裁剪、冷热降级和 setScopeState 替换，不触碰 canonical 缓存策略。
- clearScope 清除状态；重新 ensure 的 revision 必须新分配，晚响应不得通过 expectedRevision 重建被清除 scope。
- 非当前 Agent 不继续前探；原有 SSE 接收方式不变。切回若工作集仍在，从保存的 baseline 来源重查并跳过已有消息；不依赖丢弃过的候选页，也不把切换当服务端耗尽。
- Hook 的 source token 包括 `{sceneId,resolvedAgentId,scopeId,originRevision,generation,sessionId}`；在每次 render 同步刷新当前 token ref，所有结果、定时器、回调与 action 前核验，不能仅依靠异步 effect 的 cleanup。提交或发错误提示前还必须同步读取useChatStore.getState中的activeSceneId/selectedAgent与useConversationUiStore.getState中的最新origin，防止React尚未重渲染时旧ref仍指向旧选择。
- Scene 删除/Agent 无效/RuntimeAuthGate 卸载时中止 Query、清理 yield timeout、visibility listener、session cache；忽略 Abort，不提示加载失败。

### 5. 失败恢复与布局/滚动

#### 5.1 用户可达的恢复路径

- 原首屏恢复失败：继续使用现有 `hydrationState=failed` 的恢复提示与“再次激活当前 Agent 定向重试”路径（ChatPage.rehydrateAgentsNeedingChatBubbles）；不在失败首屏后偷偷假设空会话。此次不改其通信重连策略。
- 新增历史检查失败：未知仍未知，不写 exhausted。非空列表在现有 compact 恢复提示位置显示 `历史检查失败` / `尚未确定是否有更早消息` 和 `重试历史检查`；空列表在原 EmptyPlaceholder 内显示同样状态及按钮。该按钮调用 Hook `retryHistory()`，从失败页的**同一 cursor**重试。
- 重试中的按钮禁用；仍失败时按钮继续可达，不自动形成无限重试循环；成功后按扫描规则继续。
- 错误提示不能是 History Header：非空使用现有绝对定位 compact 区域，空态在既有满高内容内部；本地隐藏历史的已知入口与检查失败可同时成立，前者仍可操作。
- 仅复用已有恢复提示、Loader/XCircle 和 pill/button 样式，不增加页面、弹窗、视觉系统或新的导航行为。错误原因以公共安全文案展示，console/chatTimelineDebug 记录 scope、代数、cursor、错误类别，不输出消息正文。

#### 5.2 Header 与空态

- Virtuoso components 对象在 view.header=hidden 或 visibleMessages 为空时显式令 `Header: undefined`，而不是保留带 padding 的外壳；ConversationHeaderNotice 内保留 hidden→null 的防御分支。
- Header 显示时沿用现有 desktop/mobile 的 hiddenNoticeWrapperClassName、hiddenNoticeClassName；移除“已加载全部”路径。
- EmptyPlaceholder 沿用 h-full 与现有 p-8/p-6、居中和 border-box。Scroller 保留 overflow-y:auto；不修改全局 overflow，不硬编码高度抵消，不以全局 scrollbar 隐藏影响真实长内容。
- 为避免上下文闭包每次查询状态变化重建 Virtuoso 子组件，把 Header/EmptyPlaceholder 函数保持模块级稳定，通过 Virtuoso context 传第3.1节定义的 MessageListContext；components 只在 Header 是否存在变化时换对象。
- 未知/检查中的空态不得显示 Send your first message。原 hydrationState 非 ready 仍优先使用原提示；ready+unknown 用 `正在检查历史记录` / `正在确认当前 Agent 的更早会话记录，请稍候。`；ready+exhausted+visibleCount=0 才欢迎。

#### 5.3 前插与跟随

- 沿用 stable message identity、resolveNextConversationFirstItemIndex、Virtuoso 的 firstItemIndex 和已有 scope 滚动恢复，不替换虚拟化或建立全局滚动器。
- Header 点击和 startReached 都只调用 Hook.revealPrevious；Hook核验确有可揭示项后、同步Store提交之前，调用传入的渲染侧 `onBeforeReveal=beginHistoryReveal`。该回调捕获锚点、关闭 isAtBottomRef、取消待执行底部跟随；不要在组件和Hook各调用一次。空列表自动首批恢复不调用此回调，维持正常首屏定位。不能因为 visibleMessages.length 增加就把用户重新拉到底。
- 揭示前捕获当前首个实际可见消息的 identity 与相对 Scroller 顶部的 offset（从已渲染 Virtuoso item 的 data-index 映射现有 visibleMessages；使用 4.18.6 已核对的 data-index 属性）。常规纯前插首先由 firstItemIndex 完成补偿。
- 新旧数据不是纯前缀插入（例如 pinned 交互造成中间缺口）或补偿后该锚点 offset 有变化时，在本次 useLayoutEffect/随后一次 rAF 内按同一 identity 查新 index，通过 Virtuoso scrollToIndex/scrollBy 校正剩余差值；最多两帧，禁止持续跟随历史内容。scope 变化、用户新滚动意图或事务失效时取消；释放所用 rAF。
- Header 单独出现/消失使用 Virtuoso Header 测高；回归必须验证当前可见 identity 不丢、不会意外到底。只有数据揭示事务使用上述局部锚点校正，不重写已有跟随行为。

### 6. 代码架构与执行清单

工作根目录统一为 `G:\project\agent\agent-frontend`。每步列出完整路径、构件、位置、内容、接线、验收与前置。

#### 步骤 1｜新增模型与唯一规则

- 操作：新建 `G:\project\agent\agent-frontend\src\features\chat\model\conversationHistory.ts`；修改 `G:\project\agent\agent-frontend\src\features\chat\model\conversationProjection.ts`。
- 构件：导出第3节四个类型、ConversationHistoryView、`deriveConversationHistoryView`、`selectUnseenConversationHistoryMessages(current,candidates,upperSortOrder)`、`advanceConversationHistoryScan(state,page,unseenCount)`、`isConversationHistoryTokenCurrent(expected,actual)`；从现有 projection 仅导出 `conversationProjectionMessageAliases`，不改身份算法。
- 层与位置：model 纯类型与派生函数，无请求、React、Store 写入。
- 内容：view 按第3.2表；advance 返回 `available|advance|exhausted` 决策，不把分页数当结束；身份排除用既有别名；token 六字段全等。
- 接线：API 产出模型；Hook 调这些函数；Store 淘汰检测复用别名。
- 验收：A1/A3/A4/A5/A7 的纯函数分支可独立测；unknown 不产生入口，exhausted+本地隐藏仍产生入口，空态永不产生 Header。
- 前置：无。

#### 步骤 2｜增加单页 API 适配与请求取消

- 操作：新建 `G:\project\agent\agent-frontend\src\features\chat\api\conversationHistoryApi.ts`；修改 `G:\project\agent\agent-frontend\src\features\chat\api\agentRuntimeApi.ts` 的 listSceneChatBubbles options；修改 `G:\project\agent\agent-frontend\src\features\chat\runtime\runtimeConfig.ts`。
- 构件：第4.2节四个导出及 ConversationHistoryProtocolError；仅 listSceneChatBubbles 接受 `RequestOptions & {signal?:AbortSignal}` 并透传；常量 `CONVERSATION_HISTORY_PAGE_SIZE=30`、`CONVERSATION_HISTORY_SCAN_YIELD_EVERY=5`、`CONVERSATION_HISTORY_REQUEST_TIMEOUT_MS=10000`、`CONVERSATION_HISTORY_RETRY_DELAY_MS=1000`。
- 层与位置：api 持有请求、校验、映射和 keys，runtimeConfig 集中调参；不改公共 HTTP 客户端行为。
- 内容：按第4.2节签名实现；rawCount/游标从未过滤响应取，messages 转模型后按既有左侧规则过滤。
- 接线：新 Hook 仅调用此 API；原 ChatPage 的 listSceneChatBubbles 调用不需改参数。
- 验收：A4/A6/A7：请求 owner/cursor/limit 与 signal 正确；原始空与过滤空区别；非法页报错、不装成无历史；4xx/Abort不自动重试。
- 前置：1。

#### 步骤 3｜Store 的来源元数据与本地展开

- 操作：修改 `G:\project\agent\agent-frontend\src\features\chat\model\conversationUiStore.ts`。
- 构件：ConversationScopeUiState.historyOrigin；ensureHistoryScope、recordHistoryOrigin、invalidateHistoryOrigin、expandHistoryWindow；调整 prependMessages；删除旧 hasMorePrevious/isLoadingPrevious/setLoadingPrevious。
- 层与位置：既有 model/zustand，仍是左侧客户端工作集的唯一写入点。
- 内容：`ensureHistoryScope(scopeId,sceneId,agentId,generation):void`；`recordHistoryOrigin(scopeId,{generation,rawCount,minRawSortOrder,maxRawSortOrder,baselineConversationMessages}):void`；`invalidateHistoryOrigin(scopeId,generation):void`；`expandHistoryWindow(scopeId,count,expectedRevision):boolean`；`prependMessages(scopeId,sceneId,agentId,olderMessages,expectedRevision,tier='hot'):boolean`。后两者仅接受存在且 revision/owner 匹配的 scope，不复活缺失 scope。
- 内容补充：expand 只增加 min(count,hiddenCount) 的 loadedHistoryCount；prepend 继续用现有 baseline 去重排序及 newlyAddedCount 扩窗，不再接收 hasMore 参数。所有重算传递 historyOrigin；实际淘汰持久化左侧身份则换 revision/latest/unknown。ensure 和 setScopeState 的替换不得复用旧 scope revision。
- 接线：Router 写基线来源，Hook ensure/展开/前插；其他 append/queue 操作保留证据，只有真实淘汰才失效。
- 验收：A3/A7/A8：exhausted 不阻止本地扩窗；新页前插仍扩窗、排序且不碰 timeline；陈旧 revision 和已清除 scope 提交返回 false。
- 前置：1。

#### 步骤 4｜原始基线证据接入与失效

- 操作：修改 `G:\project\agent\agent-frontend\src\features\chat\runtime\chatEventCoordinator.ts`；修改 `G:\project\agent\agent-frontend\src\features\chat\runtime\chatEventRouter.ts`。
- 构件：Coordinator.dispatchBaselineHydration 与 generation 生命周期函数；Router.routeConversationHistoryOrigin、Router.invalidateConversationHistoryOrigin。
- 层与位置：既有 runtime 协调/分发；不把 generation 校验移到组件。
- 内容：按第4.1节只在有效真实 REST baseline 投影成功后发送原始来源；begin/cancel/reset/clear 使旧来源失效；SceneRestore 为 unknown，不能把 canonical 空当远端空。
- 接线：原 ChatPage attach 与 agentScopedChatBubbleRehydration 已调用 dispatchBaselineHydration，所以不新增另一条首屏请求通路；Router 转 Store action。
- 验收：A5/A7：空原始基线 knownEmpty；仅 timeline 原始基线仍 unknown+正确原始 cursor；失效 baseline 不更改来源；新基线覆盖旧代数候选但不改变原有缓冲排空结果。
- 前置：1、3。

#### 步骤 5｜投影契约清理

- 操作：修改 `G:\project\agent\agent-frontend\src\features\chat\model\agentUiProjection.ts`；修改 `G:\project\agent\agent-frontend\src\features\chat\hooks\useAgentUiProjection.ts`。
- 构件：AgentConversationProjection、buildAgentConversationProjection、EMPTY_CONVERSATION_PROJECTION、useAgentConversationProjection。
- 层与位置：既有模型/查询 Hook，不引入 canonical 回退订阅。
- 内容：移除 hasMorePrevious/isLoadingPrevious 及所有 true/false fallback；不把服务端探测知识放入旧 projection。缺失 uiScope 时仍返回空消息，但保留当前解析的 scopeId/rootAgentInstanceId，不能让多个面板共用空字符串 scope。historyOrigin 由新的 History Hook 按 scope selector 订阅。
- 接线：MessageList 的消息与交互投影来源不变；加载状态改读新 Hook。
- 验收：A1/A7：全源码检索本字段无遗留生产消费者/默认 true；左右投影仍隔离，缺失 scope 不串滚动状态。
- 前置：3。

#### 步骤 6｜历史检查与揭示用例 Hook

- 操作：新建 `G:\project\agent\agent-frontend\src\features\chat\hooks\useConversationHistory.ts`。
- 构件：`useConversationHistory({sceneId,agentInstanceId,onBeforeReveal?})`，返回 `{view, knowledge, revealPrevious, retryHistory, isCommitting, probeError}`。onBeforeReveal 是渲染侧锚点事务回调，只在将要提交非空列表历史时同步调用。
- 层与位置：hooks 用例层；useQuery 管单页，useReducer 管扫描 cursor/session，不新增运行时全局控制器或 Store。
- 内容：解析真实 Agent owner，订阅当前 scope 与 runtimeReady；ensure 后初始化 token/游标；按第4节控制查询、别名排除、让出、自动空态首批恢复和两种揭示。revealPrevious 前以 getState 重新读条件，ref 锁防重入；重复点击不在 await 后才加锁。
- 接线：API 返回模型→Query→model 派生 view→MessageList；只有确认揭示才 Store 写入。失败返回 retryHistory；Query/key变化不沿用上一次页。visibilitychange 暂停/恢复，所有 cleanup 删除 session cache。
- 验收：A1/A3/A4/A5/A6/A7：连续6页 timeline 后第7页对话可达；空态自动首批恢复；未知不显示入口；失败可重试且同 cursor；切换、重建、晚失败无副作用；预取最多1页、1在途。
- 前置：1–5。

#### 步骤 7｜MessageList 接线、状态提示与布局

- 操作：修改 `G:\project\agent\agent-frontend\src\features\chat\components\MessageList.tsx`；修改 `G:\project\agent\agent-frontend\src\features\chat\model\messageListHydration.ts`。
- 构件：MessageList、ConversationHeaderNotice、MessageListEmptyPlaceholder、MessageListHydrationNotice；新增纯 `conversationHistoryStatusPresentation`（在 messageListHydration.ts）给出第5.1/5.2节的检查/错误文案；MessageListContext、beginHistoryReveal 局部事务。
- 层与位置：组件只做渲染、事件转交、DOM/滚动生命周期；model 产出展示模型。
- 内容：删除组件内 listSceneChatBubbles 请求/5页循环/无游标置 false 逻辑及 API DTO转换依赖；消费 Hook view，Header hidden 时不挂 HeaderComponent。恢复失败与 probe失败分别处理，不覆盖原 hydrationState；probe重试按钮绑定 retryHistory。
- 接线：稳定 Virtuoso 子组件+context；按钮与 startReached 共用 Hook；渲染侧锚点事务包住真实揭示。保留正常 auto overflow 和 empty h-full。
- 验收：A1/A2/A5/A6/A8：空态无 Header 节点/占高、无已加载全部；欢迎只在证实空；原位重试可达；桌面/移动端正常及长内容滚动正常；前插不跳尾。
- 前置：5、6。

#### 步骤 8｜自动化与真实布局验收

- 操作：新建 `G:\project\agent\agent-frontend\scripts\conversation-history.test.mjs`；修改 `G:\project\agent\agent-frontend\scripts\chat-ui-isolation.test.mjs`；修改 `G:\project\agent\agent-frontend\scripts\chat-agent-cache-isolation.test.mjs` 中受投影类型/新 action 签名影响的夹具。不增加 package 依赖或专用测试框架。
- 构件：node:test + Vite ssrLoadModule，mock fetch/QueryClient/纯扫描 reducer 的 fixture；保留旧前插与左右隔离断言。
- 层与位置：现有 scripts 测试目录。
- 内容：删除“hydrate 一定 hasMore=true”的错误断言，改为 origin unknown/有效证据；按第7节逐项测试。网络 mock 记录每次 cursor/Abort/并发，手动 Promise 控制晚成功/晚失败。
- 接线：新测试读 model/API/Store/Coordinator；旧 isolation 测试采用新 prepend expectedRevision。真实浏览器另按第7节DOM步骤验收，不把 SSR 或 JSDOM 当尺寸实测。
- 验收：A1–A8 自动化断言与手工记录俱全；类型检查和列出的回归命令通过。
- 前置：1–7。

### 7. 可执行验收用例

| 用例 | 准备与动作 | 必须观察到的结果 | 对应 |
|---|---|---|---|
| T01 新建空 Agent | 原始 baseline=[]，ready，desktop/mobile 各打开 | 无历史文案/Header；欢迎；无因 Header 增加的滚动范围；不发多余向前探测 | A1/A2/A5 |
| T02 缺 uiScope/首屏未结束 | 分别令 runtimeState 缺失、needs_hydration、hydrating、failed | 不当作空欢迎；不显示历史入口；原有恢复/失败状态保留 | A1/A5 |
| T03 确有更早消息 | 首屏100条；下一页有30条新的左侧消息 | 探测前/中不出现入口；候选到达后出现；点击只提交该批，随后下一批重新取证 | A1/A4 |
| T04 恰好满页但无更多 | 某页30条，下一游标返回[] | 消费后入口消失；不能因30条继续假设还有；无“已加载全部”占位 | A1/A4 |
| T05 本地隐藏但远端耗尽 | 本地150条、展示尾100，服务端已证实 exhausted | 点击先展开30，再20，均不依赖远端请求；计数仅为本地50→20→0 | A3 |
| T06 连续 timeline | baseline/前探页混合；连续6个30条timeline页，第7页含对话 | cursor连续严格递减，第5页仅让出；第7页才有历史入口；无同区间无限重扫 | A4 |
| T07 空列表但不是空历史 | baseline100条全timeline，更早页有对话 | 空态显示检查中、无Header；发现对话自动恢复第一批；不得提前欢迎或永久无入口 | A2/A4/A5 |
| T08 确实只有 timeline | 连续timeline页直到原始[] | 期间检查中，最后欢迎；左侧不出现timeline，右侧Store不被前探污染 | A4/A5/A8 |
| T09 失败与重试 | probe网络失败/超时/503，自动重试1次仍失败；点重试 | 状态仍unknown；重试按钮在空/非空都可达；同cursor重试，成功后续扫；不误判耗尽 | A6 |
| T10 非法/不前进页 | 错owner、错scene、非数组、sort_order>=cursor、缺有效cursor | protocol error，停止自动扫描，可重试；既不无限循环，也不写exhausted | A6/A7 |
| T11 切换与晚响应 | A请求挂起→B→A，旧A先成功/失败；或基线代数更新后旧结果到达 | 旧结果不显示提示、不写新scope、不覆盖当前来源；Abort向下透传，session缓存清理 | A7 |
| T12 清除与重建 | 请求中clearScope，再ensure相同scope；后旧结果返回 | 新revision不同；旧expectedRevision提交false，不复活/污染 | A7 |
| T13 实时/别名 | probe包含现有client/pending/backend别名；请求中同消息实时到达 | 无重复消息/假入口；候选归零后继续cursor；首条实时消息不把knownEmpty直接改true | A1/A8 |
| T14 pinned与淘汰 | 很早pending交互+最新baseline，中间有缺口；或实时追加裁掉早期正文 | 从原始边界查到中间缺口；真正淘汰使origin失效latest；不从pinned最小值跳过 | A4/A7/A8 |
| T15 滚动与布局 | 长列表滚到顶部加载、短列表点击加载、动态高度消息、Header出现/消失 | 不跳到尾部；保留同一实际可见identity/offset；当前作用域跟随与切换恢复仍有效 | A8 |
| T16 资源 | 候选页等候数分钟；反复切换；document hidden后恢复 | 候选仍由observer持有；最多1页待消费；旧页/计时器/监听无累积；前台从完成cursor续扫 | A4/A7 |
| T17 latest重查混入新尾部 | 工作集淘汰后锁upper=200，latest页返回210..181且缺口为150 | 201..210不得产生更早历史入口；仍按原始页推进到150并取证；后续实时尾部由原管线接收 | A1/A4/A8 |

执行命令（在前端仓库）：

```powershell
npm run typecheck
node --test scripts/conversation-history.test.mjs
npm run test:chat-ui-isolation
npm run test:chat-agent-cache
npm run test:chat-persistence
node --test scripts/chat-projection-regressions.test.mjs scripts/chat-execution-interaction-regressions.test.mjs
```

真实 DOM 验收（不以截图估计 44px）：

1. 桌面 1024×768 与移动 390×844，100% 缩放，打开T01/T02/T07/T08各空态；在 Elements 中明确选择**左侧聊天** `[data-testid="virtuoso-scroller"]`，不要选右侧 TimeLine。
2. 等两帧且无尺寸动画后记录 `clientHeight`、`scrollHeight`、viewport高度，检查无 History Header及其padding节点。空态文字本身可容纳时 `scrollHeight-clientHeight <= 1 CSS px`。
3. 再测窄高/较大字号情形：真实空态内容超过视口时允许正常滚动，不能以隐藏 overflow 强迫差值为0。
4. T15用相同消息identity记录加载前后相对Scroller顶部offset；测量稳定后偏差不超过2 CSS px，且不得自动跳到底。分别验纯前插、本地扩窗、pinned造成中间插入。
5. 对右侧 LLM TimeLine仅验证不受本次改动影响，不要求其 overflow-y-scroll 轨道消失。

### 8. 技术架构逐项结论

| 项 | 结论与依据 |
|---|---|
| 渲染性能 | 保留scope细粒度订阅、stable key、现有memo；候选排重最多对现有工作集+单页做别名集合比较，不复制右侧数据；不新增全局高频订阅 |
| 长列表 | 继续Virtuoso 4.18.6；保留firstItemIndex与现有额度；仅当前scope单页预取，候选页消费/失效即释放 |
| 高频实时/流式 | 保留Coordinator缓冲、代数、水位及增量路径；不会对每个token发历史请求；只有工作集实际丢失身份才重置覆盖 |
| 富文本 | 不改Markdown/HTML/图片解析、安全和高度测量；只将现有可渲染模型交原MessageItemView |
| 请求缓存 | 已有接口+TanStack Query；unknown/available/exhausted分离；单在途、可取消、严格递减cursor；页面不足limit不证明没有更早消息 |
| 加载性能 | 首屏100条策略不变；首屏非空之后多一次前探才能显示入口，这是“确有历史”要求所需的代价；纯timeline稀疏历史可能需要多页串行检查，不卡主线程、不无限积累页数据 |
| 内存资源 | Hook/session局部游标；当前页有observer；旧页/session主动cancel+remove；卸载释放yield timeout/visibility监听/锚点rAF |
| 大文件/本地存储 | 无本次需求，不引入IndexedDB、Service Worker或持久化历史证据 |
| 安全/权限 | 不新增凭证或权限规则；继承RuntimeAuthGate/HttpError；错误记录不含消息正文 |
| 可观测性 | 复用HTTP trace；补充history检查的scope/revision/generation/cursor/rawCount/candidateCount/errorKind到现有chatTimelineDebug，禁止新增监控平台 |

### 9. 既有约束、协作边界与确认记录

| 已登记条目 | 本次动作 | 说明 |
|---|---|---|
| tech/overview：feature/api/model/hooks/runtime与Query/zustand基线 | 不修改 | 按现有目录新增3个专项构件，不搬迁全项目结构 |
| runtime-auth：feature不得自行清Token/切登录态 | 不修改 | 分页失败仍交公共失效机制，Abort不冒充失败 |
| focus_context：问题列表、缓存失效及旧压缩只读规则 | 不修改 | 未改问题列表，历史仍沿用既有左侧可渲染分类 |
| 现有代码默认hasMore=true、5页临时循环 | 修改（源码行为，未登记为记忆约束） | 移除未经证实的布尔推断，改为真实候选/空响应证据 |

- 记忆与源码差异：记忆概括服务端状态用Query，现有聊天canonical与UI投影使用Zustand；本次沿用已形成的消息管线，只把新增待消费页放Query。既有 chatBubbleToMessage 位于model、一些旧组件直接请求是历史偏差；本次只移除MessageList此次受影响的分页副作用，不扩展重构其余入口。
- 不需要后端契约变更：现有按Agent+before_sort_order查询已能返回实际记录；缺has_more通过前探补证，不给接口虚构字段。若执行侧遇到严格递减cursor契约违例，按协议错误处理并反馈，不能由前端猜测结束。
- 不需要新增UI专业判断：已明确的显示条件、现有空态/恢复提示和pill样式足够；新增错误重试仅接入既有状态展示区域，不新定视觉或导航。本方案具体文案/状态逻辑已随技术方案获批。
- 不影响其他仓库：执行只改前端仓库。原始候选留存在根工作区 `.spread-ai/tmp/empty-message-history-frontend-plan.md`；本归档正文不覆盖原候选，不将实现偏差改写成设计变更。
- 为什么超过“加个空数组判断”：A2单独只需Header守卫；但A1要求确定存在，现有接口混合timeline且无has_more，必须有单页前探、原始cursor、未知/失败/耗尽区分和失效保护。其余新增都在A1–A8映射中，不包含无关重构。
- 技术方案确认记录：**“通过。我已经手动按照设计文档修改了。”** 需求与本技术方案均已确认；本Agent负责技术原文与只读核验，不维护架构记忆、不修改应用代码、不提交。原文确认不替代独立测试结果。

### 10. communication领域归属确认

- 本次前端约束归入现有后端域标识 `communication`，子能力为“左侧会话历史展示与分页”。它是既有消息持久化、Agent-scoped ChatBubble查询和实时投影的前端展示/读路径约束，不新增后端概念、后端行为或领域边界。
- 编排可据已批准方案新增前端 `business/domains/communication.md`、`tech/designs/communication.md` 并更新structure映射；只描述前端职责，不定义后端通信传输/存储架构。正式约束编号由编排按该归属分配，不能直接使用CONV-HISTORY占位编号。
- 已登记runtime-auth/focus_context约束不变；旧 `business/overview.md` 与现行“前端不新建业务总览”规范的存量差异只报告，不顺带扩改。
- 实现偏差单列于 `.spread-ai/tmp/empty-message-history-frontend-review.md` 的只读核验附录；该附录不改变本已批准方案，也不要求重复审批方案。

## 8. 本次不做什么

- 后端协议、数据库、右侧LLM TimeLine滚动样式、消息分类、全局SSE或canonical投影重构均不涉及；领域范围原文见第6节内第0、9节。
- 编排不编码、不运行应用测试、不覆盖用户实现、不代提交应用实现，不把只读核验替代运行验收。
- 不在此次顺带迁移已有前端业务总览或改写runtime-auth、focus_context的既有记忆。

## 9. 架构记忆变更

### 更新报告

- 模式：代码落地。
- 仓库与记忆：`agent-frontend` / `.arch-memory/`；后端记忆未修改。
- 状态：已更新，存在实现与已批准规则的冲突及未验证项；不表示实现已通过验收。
- 依据：第1节用户原话、第6节已批准技术方案，以及本文件只读核验附录。前端已确认归入现有`communication`域的前端子能力“左侧会话历史展示与分页”，不新增后端领域。

| 文件 | 实际变更 | 来源 |
|---|---|---|
| `.arch-memory/business/domains/communication.md` | 新增COMMUNICATION-02～05四条前端需求约束 | 用户两条显示要求；第6节内A1/A2/A3/A7、状态与来源隔离要求 |
| `.arch-memory/tech/designs/communication.md` | 记录单页前探、候选与工作集归属、原始分页证据、纯执行记录首屏恢复、布局与左右隔离选择 | 第6节内第3～5节；实际构件及偏差分别见附录 |
| `.arch-memory/tech/structure.md` | 增补实际落地的communication构件映射、空态与本地窗口约束节点、原始来源协调角色 | 第6节执行清单与只读核验构件表 |

### 正式编号映射

历史及当前记忆中的同前缀最大引用为`agentruntime:COMMUNICATION-01`；本次保守从02分配，避免与既有引用混淆。分仓编号空间独立，未改动后端COMMUNICATION-01。

| 已批准方案占位 | 前端正式编号 |
|---|---|
| CONV-HISTORY-N1 | COMMUNICATION-02 |
| CONV-HISTORY-N2 | COMMUNICATION-03 |
| CONV-HISTORY-N3 | COMMUNICATION-04 |
| CONV-HISTORY-N4 | COMMUNICATION-05 |

### 冲突与未验证项

- COMMUNICATION-02：前端核验D1认定仅部分落实；规范性要求保留，不以现有实现反向放宽。完整领域结论见附录D1原文。
- COMMUNICATION-05：前端核验D2～D4认定保护不完整；规范性要求保留，完整领域结论见附录原文。
- 其他执行差异：附录D5～D7；不将对应滚动、恢复、重试、取消或验收覆盖记为已完成。
- COMMUNICATION-03/04的源码落实口径，以及DOM尚未实测的边界，见附录“长期规则的落地口径”原文。
- 既有`runtime-auth`、`focus_context`规范未修改；前端未发现此次引入的新增冲突。
- 存量规范差异：前端已有`business/overview.md`与现行记忆规范的前后端分工不同；已有聊天Zustand管线/DTO适配位置与记忆概括存在差异，前端已在第6节内第9节说明。此次不扩展迁移、不静默改架构基线。
- 既有结构索引待校准：`tech/structure.md`中的`src/shared/api/httpError.ts`未匹配到当前Git受跟踪文件；此条不是本次新增映射，原条目保留并报告。此次新增communication映射均匹配到实现快照中的文件。
- 方案无需重复审批；实现差异不是新设计，具体补齐与运行验收留给执行侧，本归档不声称已修复这些差异。

## 附录：前端实现只读核验

### 核验基准与结论

- 已批准方案：`G:\project\agent\.spread-ai\tmp\empty-message-history-frontend-plan.md`，SHA256 `6df1dc1dbd0156a4a5f342302a80c9e8d634c7b06997e8deaf8b335627ce4d0c`。
- 技术方案确认原话：**“通过。我已经手动按照设计文档修改了。”** 本记录承认方案批准及用户自述修改，不将其等同于本轮测试验证。
- 设计基线：前端仓库 `master@fc8b09c4df2e0a93f7fb42e4d35da93cc2914d80`。
- 最终实现快照：前端仓库 `master@495bf1907b30c3ff7f6a7dc5e152bd4fb42009bd`，提交标题 `fix(chat): eliminate empty state history header and unwanted scrollbar`；核验时工作树干净。初读发生在该提交产生前，接到并发提交提醒后已再次核对 HEAD，并核对 Hook、MessageList、API、Coordinator、Store、model 六个核心文件 SHA256，与初读内容一致；下列结论属于此新 HEAD，而非失效的旧工作树。
- 方法：读取源码、基线到实现提交的差异、已安装 Virtuoso 实现和既有前端架构记忆；**未运行类型检查、单元/集成测试或浏览器 DOM 验证，未修改应用代码、测试、配置、架构记忆，未提交**。仅整理本核验附录和已批准方案归档正文。
- 总结：**核心构件、空态 Header 消除和前探主线已经落地，但不能确认“完整按方案落实”。存在影响严格历史入口、即时作用域保护和滚动补偿的实质偏差。** 这些是实现与已批准方案的差距，不是本轮提出的设计变更；原方案继续作为执行与归档基准。

### 已落地的构件与事实

以下相对路径以 `G:\project\agent\agent-frontend\` 为根。

| 构件 | 实际职责与已确认事实 |
|---|---|
| `src/features/chat/model/conversationHistory.ts` | 定义 unknown/available/exhausted、来源/页/展示模型、单调 revision；纯函数负责显示分支、身份别名排重、快照上界筛选与推进决策。不能把其存在等同于 Hook 已持续正确消费，见 D1/D2 |
| `src/features/chat/api/conversationHistoryApi.ts` | 现有 Agent+cursor 接口的单页适配：30条、10秒超时、Query keys、数组/Agent owner/正数序号/严格递减 cursor 校验、左侧模型转换、最多1次自动重试；缺 Scene 校验，见 D4 |
| `src/features/chat/hooks/useConversationHistory.ts` | TanStack Query 保留待消费页，reducer 维护扫描；过滤空页继续，5页只让出不终止；原始空页才耗尽；空列表查到候选自动补首批；本地先展开；session cleanup 取消/移除 Query。动态证据与即时保护尚不完整 |
| `src/features/chat/model/conversationUiStore.ts` | 仍唯一持有左侧工作集与窗口；新增 historyOrigin/ensure/record/invalidate/expand，prepend 校验 owner+revision、只写存在的 scope；实际消息淘汰检测能重置 latest/unknown。setScopeState 替换分支仍有遗漏，见 D3 |
| `src/features/chat/runtime/chatEventCoordinator.ts`、`chatEventRouter.ts` | 有效 REST baseline 在 canonical 合并前提取 rawCount/min/max，在投影后记录来源；begin/cancel/clearScene/SceneRestore 接了失效。transport reset/clearAll 没有完整接入，见 D3 |
| `src/features/chat/hooks/useAgentUiProjection.ts`、`model/agentUiProjection.ts`、`model/conversationProjection.ts` | 已移除旧 hasMorePrevious/isLoadingPrevious；缺 uiScope 的投影保留真实 scopeId；导出既有身份别名供排重，左右工作集仍分离 |
| `src/features/chat/components/MessageList.tsx`、`model/messageListHydration.ts` | API分页循环已移出组件；Header/EmptyPlaceholder 模块级稳定，通过 Virtuoso context 传值；空/隐藏状态使用 Header:undefined（301、919–922行），不再渲染“已加载全部”；保留 h-full 空态和正常 Scroller；有恢复/检查/失败区域与重试按钮。自定义锚点存在索引问题，见 D5 |
| `src/features/chat/api/agentRuntimeApi.ts`、`runtime/runtimeConfig.ts` | 原接口增加 signal 透传；集中配置 pageSize=30、yieldEvery=5、timeout=10000、retryDelay=1000；没有改变后端协议或依赖版本 |
| `scripts/conversation-history.test.mjs`、`scripts/chat-ui-isolation.test.mjs` | 新增模型/Coordinator测试文件，旧前插测试已换到 revision action。文件存在不等于执行通过，也不等于已覆盖完整验收矩阵 |

实现提交另修改 `AGENTS.md`，新增与本方案一致的空态 Header 约束说明；属于实现方附带的仓库规则文本，不是本 Agent 的提交。未见后端仓库改动需求。

### 与已批准方案的实质偏差

路径简写 `hooks/`、`model/`、`components/`、`api/`、`runtime/` 均相对 `src/features/chat/`。下面的影响是源码分支推导，未声称已在运行界面复现。

| 编号 | 已批准要求 / 核验事实 | 对归档的影响 |
|---|---|---|
| D1：可用历史证据未随实时工作集更新 | 方案4.3第9项要求候选归零后自动续查。`hooks/useConversationHistory.ts:89–96,315,365–371,513–524` 将 available/candidateCount 留在 reducer；同一页处理过后直接返回；消息变化不会重新派生候选数。只有用户再次触发 reveal，才在447–464行发现候选已全部存在并续查。若唯一候选经实时同步已进入可见列表且本地无隐藏，旧入口仍可保留 | **直接未完整满足 A1/A8、COMMUNICATION-02。** 不能写成“入口始终以最新工作集的真实未展示候选为证据”已经落实 |
| D2：即时作用域校验不完整 | 方案3.1/4.4要求 activeScene、selectedAgent、runtimeReady、当前代数/版本在结果与操作前同步重读。Hook171–179行的 scopeReady 不含当前选择；213–225行只在 effect 重置旧扫描状态；300–307行只比较 render token/ref；423–440行的 reveal 仅验 revision便可本地展开，没有 scopeReady、selection、即时generation检查。文件中没有 `useChatStore.getState()` 的同步选择核验。不能保证切换尚未重渲染时旧闭包和状态均失效 | **A7/COMMUNICATION-05 只落实部分。** Store 的 revision/owner检查和Query key隔离确实存在，不能误写“完全无保护”；但也不能宣称已覆盖全部晚响应/切换窗口 |
| D3：来源失效入口遗漏 | 方案4.1第6项要求 transport reset/clearAll 同步失效来源。`runtime/chatEventCoordinator.ts:127–142,194–207` 仍只改Coordinator代数/集合，没有更新或移除 conversation historyOrigin；begin/cancel/clearScene/SceneRestore 则已接入。另 `model/conversationUiStore.ts:283–296` 的 setScopeState 只分配新revision，不比较被替换掉的持久化消息，也不将丢失区间改成 latest/unknown | **来源版本管理不完整。** transport reset 后的代数可能与保留来源不同；其是否被后续基线恢复取决于调用时序，不能直接记为永久卡死。clearAll/setScopeState 的完整保证尚未落实 |
| D4：原始页缺少 Scene 校验 | 方案4.2要求逐条验证scene/owner，T10明确错Scene为协议错误。`api/conversationHistoryApi.ts:113–149` 检查Agent owner与sort_order，没有检查 `bubble.scene_id === sceneId`，随后160–168行转成模型 | **协议防御漏项。** 这不是现场已经串Scene的证据，但不能记为已实现完整owner/scene校验 |
| D5：额外锚点补偿使用错索引域 | `components/MessageList.tsx:575` 用 `data-index - firstItemIndex` 取本地项，628–629行又用 `firstItemIndex+messageIdx` 匹配data-index。已安装Virtuoso4.18.6的 `dist/index.mjs:1463–1467,2464,2491–2493` 明确：data-index是originalIndex（本地索引），data-item-index才含firstItemIndex。当前firstItemIndex始于100000（MessageList52行），通常导致捕获项索引为负、自定义补偿不生效。cancelAnchorAdjustment也仅在新揭示时调用，未接入用户新滚动/作用域变化的事务取消 | **A8附加锚点保障未落实。** 原有firstItemIndex补偿仍在，不能据此断言所有纯前插均跳位；但不能将中间插入/残差校正和取消保证归档为已验证 |
| D6：恢复/重试状态接线有遗漏 | `components/MessageList.tsx:330` 对缺runtimeState仍缺省ready；空态restoring分支249–254行又使用该值，可能显示带loading图标的欢迎文案，违背A5“未确认不得欢迎”。903/943行把 `retryPending` 接到同步历史提交的isHistoryCommitting而非查询重试在途；Hook506–509行没有重试在途/当前token防重入。`model/conversationHistory.ts:150–158` 在本地有隐藏时把showProbeError固定false，不符合方案5.1规定的已知本地入口与检查失败可同时展示 | **A5/A6未完整落实。** 检查失败不写exhausted、原位重试入口已存在；但不能写成全部恢复分支与重试禁重入已经完成 |
| D7：后台取消与覆盖证据不足 | 方案4.3第5项要求document hidden暂停/取消当前页；Hook239–250、278–284行仅关闭enabled，417行cancel只在session cleanup，响应处理300行也不检查document hidden。即停止后续查询不等于中止已在途页。新增测试文件仅5个test：展示规则、单步推进、纯排重、空基线/clearScene；未加载API/Hook或mock网络，未覆盖实际重试、切换竞态、连续6+页循环和DOM锚点 | **后台在途取消尚未落实；验收矩阵未由当前测试文件完整体现。** 未运行任何测试，也不能把未见覆盖等同于已经测试失败 |

### 长期规则的落地口径

- `COMMUNICATION-03`（空态不得保留占高历史 Header）：源码条件已落实；真实DOM尺寸仍需执行侧实测，不能宣称已测得零溢出。
- `COMMUNICATION-04`（本地隐藏与服务端历史知识分离）：数据归属和优先本地展开主线已落实；远端exhausted不阻止本地展开。
- `COMMUNICATION-02`（确定存在才显示）：模型规则与首次实际取证已落实，但D1导致持续证据不完整，不能标记全量实现。
- `COMMUNICATION-05`（当前scope/代数/版本方可使用结果）：已有多项保护，但D2–D4仍缺口，不得写成完整隔离已落地。
- 不新增/弱化业务规则来迁就实现：记忆可保留用户已批准的规范性约束，但代码落地现状必须同时记录上述偏差，不能混成已通过验收的事实。

### 既有约束与领域归属

- 未见本次实现自行清除Token、切换登录态或更改focus_context读取/事件规则；仍走公共HTTP/RuntimeAuthGate路径。`.arch-memory/tech/designs/runtime-auth.md` 和 `focus_context.md` 不需因本次实现改写既有规则。
- 新增API、model、Hook沿用既有目录与Query/zustand职责，没有第二套架构风格；聊天canonical/工作集既有Zustand管线不迁移。
- **前端领域归属确认为现有 `communication`**，子能力为“左侧会话历史展示与分页”。它是既有消息持久化、ChatBubble查询与实时投影的前端显示/读路径约束，不新增后端领域或后端业务架构。可由编排新增前端communication领域需求与设计文件及structure映射，正式编号按该归属分配。
- `business/overview.md` 与“前端不新建业务总览”规范的存量差异只报告，不在此次扩改runtime-auth/focus_context导航。
- 本核验无需用户重新审批技术方案。发现的是实现缺口；编排不得自行删改已批准技术决策来让源码看起来一致。如进入修复，按已批准规则由执行侧补齐，领域含义疑问交回前端设计判断。
