/**
 * chatEventCoordinator - 全入口接入与水位协调中心
 *
 * 核心职责：
 * 1. 唯一全入口协调：接入 SSE 实时流、Gap replay、乐观消息、Accepted ACK、REST baseline 水合、增量水合、助手注入与场景恢复；
 * 2. 四层 Seq / Generation 水位控制：
 *    - Scene Transport Received Cursor: 传输层收到的最大 seq，严格单调递增，不随 scope 回退；
 *    - Scene Canonical Applied Cursor: 提交到 canonical 的最大 seq (chatStore lastSeq)；
 *    - Scope Projection Watermark: 各 Agent scope 独立的投影水位 { lastAppliedSceneSeq, lastSortOrder }；
 *    - Transport / Hydration Generation: 水合请求代数，拦截陈旧响应与跨代事件；
 * 3. 水合屏障与缓冲区排空：水合期间缓存 live SSE 事件，水合落库后依序排空未处理事件，杜绝旧快照覆盖新事件；
 * 4. 单批次闭环：在同一协调批次内完成 canonical 提交和 Router 分流派发，消除状态漂移。
 */

import type { AgentEvent } from "@/features/chat/model/agentEvents"
import { chatAgentRuntimeScopeId } from "@/features/chat/model/chatAgentScope"
import {
  useChatStore,
  findAcceptedMessageForEvent,
  type AgentScopedChatBubbleHydration,
  type SceneCacheTier,
  durableBubbleSortOrder,
} from "@/features/chat/model/chatStore"
import type {
  ChatBubbleMessageDto,
  CreateChatBubbleMessageRequest,
} from "@/features/chat/api/agentRuntimeApi"
import type { UserMessageAttachment } from "@/features/chat/api/fileResourceApi"
import type {
  ChatMessage,
  InteractionSelection,
} from "@/features/chat/model/chatTypes"
import { chatEventRouter } from "@/features/chat/runtime/chatEventRouter"
import {
  buildAcceptedConversationMessage,
  buildAssistantConversationMessage,
  buildContextCompressionConversationMessage,
  buildInteractionConversationMessage,
  buildInterruptedConversationMessage,
  buildLifecycleConversationMessage,
  buildUserVisibleToolConversationMessage,
  findOpenProjectedMessage,
} from "@/features/chat/runtime/conversationEventProjector"
import {
  contextCompressionEventJobId,
  isContextCompressionEvent,
  isExecutionProcessEvent,
  isTaskBoundaryEvent,
  normalizeExecutionProcessMetadata,
  reduceExecutionProcessMetadata,
  executionProcessStatus,
  executionProcessText,
  type ExecutionProcessMetadata,
} from "@/features/chat/runtime/executionProcess"

export type ScopeWatermark = {
  lastAppliedSceneSeq: number
  lastSortOrder: number
}

class ChatEventCoordinator {
  // 1. Scene Transport Received Cursor: Map<sceneId, number>
  private sceneTransportReceivedCursors = new Map<string, number>()

  // 1b. Scene Canonical Applied Cursor: Map<sceneId, number>
  private sceneAppliedCursors = new Map<string, number>()

  // 1c. Scene Transport Generations: Map<sceneId, { streamId?: string; bootId?: string }>
  private sceneTransportGenerations = new Map<string, { streamId?: string; bootId?: string }>()

  // 2. Scope Projection Watermark: Map<scopeId, ScopeWatermark>
  private scopeProjectionWatermarks = new Map<string, ScopeWatermark>()

  // 3. Hydration Generation Token: Map<scopeId, number>
  private hydrationGenerations = new Map<string, number>()

  // 4. Hydration Barrier Lock: Map<scopeId, boolean>
  private scopeHydrationBarriers = new Map<string, boolean>()

  // 5. Hydration Buffer: Map<scopeId, AgentEvent[]>
  private scopeHydrationBuffers = new Map<string, AgentEvent[]>()

  // 5b. Scene-level deferred events held behind an earlier hydrating scope event
  private sceneDeferredEvents = new Map<string, AgentEvent[]>()

  // 6. Active Execution Metadata per Scope (唯一生产路径)
  private activeExecutionMetadataByScope = new Map<string, ExecutionProcessMetadata>()

  // 7. Bubble Persistence Sink (统一向 Outbox 提交气泡)
  private bubblePersistenceSink: ((
    sceneId: string,
    body: CreateChatBubbleMessageRequest,
    createdAt: string,
    label: string,
    messageId: string,
  ) => void) | null = null

  public getSceneTransportReceivedCursor(sceneId: string): number {
    return this.sceneTransportReceivedCursors.get(sceneId) ?? 0
  }

  public getSceneAppliedCursor(sceneId: string): number {
    return this.sceneAppliedCursors.get(sceneId) ?? 0
  }

  public setSceneTransportGeneration(sceneId: string, generation: { streamId?: string; bootId?: string }): void {
    const previous = this.sceneTransportGenerations.get(sceneId)
    this.sceneTransportGenerations.set(sceneId, { ...previous, ...generation })
  }

  public resetSceneTransportGeneration(sceneId: string, generation: { streamId?: string; bootId?: string } = {}): void {
    this.sceneTransportReceivedCursors.delete(sceneId)
    this.sceneAppliedCursors.delete(sceneId)
    this.sceneDeferredEvents.delete(sceneId)
    for (const scopeId of Array.from(this.scopeProjectionWatermarks.keys())) {
      if (scopeId.startsWith(`${sceneId}:`)) this.scopeProjectionWatermarks.delete(scopeId)
    }
    this.sceneTransportGenerations.set(sceneId, { ...generation })
  }

  public getSceneTransportGeneration(sceneId: string): { streamId?: string; bootId?: string } | undefined {
    return this.sceneTransportGenerations.get(sceneId)
  }

  public setBubblePersistenceSink(
    sink: ((
      sceneId: string,
      body: CreateChatBubbleMessageRequest,
      createdAt: string,
      label: string,
      messageId: string,
    ) => void) | null,
  ): void {
    this.bubblePersistenceSink = sink
  }

  public getScopeWatermark(scopeId: string): ScopeWatermark {
    return this.scopeProjectionWatermarks.get(scopeId) ?? { lastAppliedSceneSeq: 0, lastSortOrder: 0 }
  }

  public getHydrationGeneration(scopeId: string): number {
    return this.hydrationGenerations.get(scopeId) ?? 0
  }

  public isScopeHydrating(scopeId: string): boolean {
    return this.scopeHydrationBarriers.get(scopeId) ?? false
  }

  public clearScene(sceneId: string): void {
    this.sceneTransportReceivedCursors.delete(sceneId)
    this.sceneAppliedCursors.delete(sceneId)
    this.sceneTransportGenerations.delete(sceneId)
    for (const scopeId of Array.from(this.scopeProjectionWatermarks.keys())) {
      if (scopeId.startsWith(`${sceneId}:`)) {
        this.scopeProjectionWatermarks.delete(scopeId)
        this.hydrationGenerations.delete(scopeId)
        this.scopeHydrationBarriers.delete(scopeId)
        this.scopeHydrationBuffers.delete(scopeId)
        this.activeExecutionMetadataByScope.delete(scopeId)
      }
    }
    this.sceneDeferredEvents.delete(sceneId)
  }

  public clearAll(): void {
    this.sceneTransportReceivedCursors.clear()
    this.sceneAppliedCursors.clear()
    this.sceneTransportGenerations.clear()
    this.scopeProjectionWatermarks.clear()
    this.hydrationGenerations.clear()
    this.scopeHydrationBarriers.clear()
    this.scopeHydrationBuffers.clear()
    this.sceneDeferredEvents.clear()
    this.activeExecutionMetadataByScope.clear()
    this.bubblePersistenceSink = null
  }

  /**
   * 启动某个 Agent scope 的 baseline 水合屏障，并自增 generation 代数。
   */
  public beginHydration(scopeId: string): number {
    const nextGen = (this.hydrationGenerations.get(scopeId) ?? 0) + 1
    this.hydrationGenerations.set(scopeId, nextGen)
    this.scopeHydrationBarriers.set(scopeId, true)
    if (!this.scopeHydrationBuffers.has(scopeId)) {
      this.scopeHydrationBuffers.set(scopeId, [])
    }
    return nextGen
  }

  /**
   * 取消或中断水合屏障。
   */
  public cancelHydration(scopeId: string): void {
    this.scopeHydrationBarriers.set(scopeId, false)
    this.scopeHydrationBuffers.delete(scopeId)
  }

  /**
   * 派发 REST Baseline 水合批次。
   */
  public dispatchBaselineHydration(
    sceneId: string,
    batches: AgentScopedChatBubbleHydration[],
    requestGeneration: number,
    rootAgentInstanceId: string | null,
    tier: SceneCacheTier = "hot",
    snapshotWatermark?: { maxSeq?: number; maxSortOrder?: number },
  ): boolean {
    for (const batch of batches) {
      const agentInstanceId = batch.agentInstanceId?.trim()
      if (!agentInstanceId) continue
      const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
      const currentGen = this.getHydrationGeneration(scopeId)

      // 代数校验：若请求代数过期，整批拒绝丢弃
      if (requestGeneration !== currentGen) {
        console.warn("[chatEventCoordinator] drop stale baseline hydration: generation mismatch", {
          scopeId,
          requestGeneration,
          currentGen,
        })
        return false
      }

      // 1. 提交 canonical SSOT
      useChatStore.getState().hydrateSceneFromAgentBubbles(sceneId, [batch], { mode: "baseline" })

      // 2. 更新 scope watermark
      let maxSortOrder = snapshotWatermark?.maxSortOrder ?? 0
      let maxSeq = snapshotWatermark?.maxSeq ?? 0
      if (!snapshotWatermark) {
        for (const bubble of batch.bubbles) {
          if (typeof bubble.sort_order === "number") {
            maxSortOrder = Math.max(maxSortOrder, bubble.sort_order)
          }
          const commSeq = bubble.metadata?.communication_seq
          if (typeof commSeq === "number") {
            maxSeq = Math.max(maxSeq, commSeq)
          }
        }
      }
      this.scopeProjectionWatermarks.set(scopeId, {
        lastAppliedSceneSeq: maxSeq,
        lastSortOrder: maxSortOrder,
      })

      // 3. Router 分流重建两个 UI Store
      chatEventRouter.routeHydratedBatches(sceneId, [batch], "baseline", rootAgentInstanceId, tier)

      // 4. 排空水合期间缓冲的 live 事件
      const bufferedEvents = this.scopeHydrationBuffers.get(scopeId) ?? []
      this.scopeHydrationBuffers.delete(scopeId)
      this.scopeHydrationBarriers.set(scopeId, false)

      if (bufferedEvents.length > 0) {
        // 过滤掉低于或等于 baseline 水位的旧/重复事件
        const freshEvents = bufferedEvents.filter((e) => e.seq > maxSeq)
        if (freshEvents.length > 0) {
          // P0 修复：直接通过 applyLiveEvents 应用，绝不通过 transport receivedCursor 拦截！
          this.applyLiveEvents(sceneId, freshEvents, rootAgentInstanceId, tier)
        }
      }
    }
    return true
  }

  /**
   * 派发增量水合批次（如本地快照生成）。
   */
  public dispatchIncrementalBubbles(
    sceneId: string,
    batches: AgentScopedChatBubbleHydration[],
    rootAgentInstanceId: string | null,
    tier: SceneCacheTier = "hot",
  ): void {
    // 1. 提交 canonical SSOT
    useChatStore.getState().hydrateSceneFromAgentBubbles(sceneId, batches, { mode: "incremental" })

    // 2. 分流至对应 UI Store
    chatEventRouter.routeHydratedBatches(sceneId, batches, "incremental", rootAgentInstanceId, tier)
  }

  /**
   * 派发实时 SSE 事件流。
   */
  public dispatchLiveEvents(
    sceneId: string,
    events: AgentEvent[],
    rootAgentInstanceId: string | null,
    tier: SceneCacheTier = "hot",
  ): void {
    if (events.length === 0) return

    // 0. Transport Generation 校验：过滤 streamId 不匹配的陈旧流事件
    const generation = this.getSceneTransportGeneration(sceneId)
    const matchingEvents = events.filter((e) => {
      if (generation?.streamId && e.stream_id && e.stream_id !== generation.streamId) {
        console.warn("[chatEventCoordinator] drop live event: stream_id mismatch with current transport generation", {
          sceneId,
          eventStreamId: e.stream_id,
          expectedStreamId: generation.streamId,
          seq: e.seq,
        })
        return false
      }
      return true
    })
    if (matchingEvents.length === 0) return

    const receivedCursor = this.getSceneTransportReceivedCursor(sceneId)
    // 过滤低于 transport received cursor 的乱序/重复接收项
    const freshEvents = matchingEvents.filter((e) => e.seq > receivedCursor)
    if (freshEvents.length === 0) return

    // 严格按 seq 升序排序，保证单调提交
    freshEvents.sort((a, b) => a.seq - b.seq)

    // 更新 transport received cursor（严格单调递增，不可回退）
    let maxNewSeq = receivedCursor
    for (const e of freshEvents) {
      if (e.seq > maxNewSeq) maxNewSeq = e.seq
    }
    this.sceneTransportReceivedCursors.set(sceneId, maxNewSeq)

    // 检查是否有事件属于正在水合中的 scope
    const readyEvents: AgentEvent[] = []
    for (const event of freshEvents) {
      const agentInstanceId = (event.payload as { agent_instance_id?: string })?.agent_instance_id
        ?? (event.metadata as { agent_instance_id?: string })?.agent_instance_id
      if (agentInstanceId) {
        const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
        if (this.isScopeHydrating(scopeId)) {
          // 放入该 scope 的水合缓冲区
          const buf = this.scopeHydrationBuffers.get(scopeId) ?? []
          buf.push(event)
          this.scopeHydrationBuffers.set(scopeId, buf)
          continue
        }
      }
      readyEvents.push(event)
    }

    if (readyEvents.length > 0) {
      this.applyLiveEvents(sceneId, readyEvents, rootAgentInstanceId, tier)
    }
  }

  /**
   * 提交并投影已就绪事件至全局权威仓库及目标 UI Store。
   * 仅依据 sceneAppliedCursor 判断是否已应用，绝不经过 transport receivedCursor 过滤。
   */
  private applyLiveEvents(
    sceneId: string,
    events: AgentEvent[],
    rootAgentInstanceId: string | null,
    tier: SceneCacheTier,
  ): void {
    const deferred = this.sceneDeferredEvents.get(sceneId) ?? []
    const candidates = [...deferred, ...events]
    this.sceneDeferredEvents.delete(sceneId)
    if (candidates.length === 0) return

    const appliedCursor = this.getSceneAppliedCursor(sceneId)
    // 严格按 seq 升序排序并按 seq 去重
    const sorted = Array.from(new Map(candidates.map((event) => [event.seq, event])).values())
      .sort((a, b) => a.seq - b.seq)
    // 过滤低于或等于 scene applied cursor 的项
    const unappliedEvents = sorted.filter((e) => e.seq > appliedCursor)
    if (unappliedEvents.length === 0) return

    // 不能让 ready scope 越过另一个正在 hydrate scope 中更早的事件。
    const blockedSeq = this.minimumHydrationBufferedSeq(sceneId)
    const readyEvents = blockedSeq === null
      ? unappliedEvents
      : unappliedEvents.filter((event) => event.seq < blockedSeq)
    const deferredEvents = blockedSeq === null
      ? []
      : unappliedEvents.filter((event) => event.seq >= blockedSeq)
    if (deferredEvents.length > 0) {
      this.sceneDeferredEvents.set(sceneId, deferredEvents)
    }
    if (readyEvents.length === 0) return

    // 1. 提交 canonical chatStore (SSOT)
    useChatStore.getState().appendEvents(sceneId, readyEvents)

    // 2. 推进 scene canonical applied cursor
    let maxApplied = appliedCursor
    for (const e of readyEvents) {
      if (e.seq > maxApplied) maxApplied = e.seq
    }
    this.sceneAppliedCursors.set(sceneId, maxApplied)

    // 3. 逐条投影至目标 UI Store（内含 scope watermark 校验）
    for (const event of readyEvents) {
      this.projectSingleLiveEvent(sceneId, event, rootAgentInstanceId, tier)
    }
  }

  private minimumHydrationBufferedSeq(sceneId: string): number | null {
    let minimum = Number.POSITIVE_INFINITY
    const prefix = `${sceneId}:`
    for (const [scopeId, events] of this.scopeHydrationBuffers) {
      if (!scopeId.startsWith(prefix)) continue
      for (const event of events) minimum = Math.min(minimum, event.seq)
    }
    return Number.isFinite(minimum) ? minimum : null
  }

  /**
   * 派发 Gap Replay / 重连补洞事件。
   */
  public dispatchReplayEvents(
    sceneId: string,
    events: AgentEvent[],
    rootAgentInstanceId: string | null,
    tier: SceneCacheTier = "hot",
  ): void {
    if (events.length === 0) return
    this.applyLiveEvents(sceneId, events, rootAgentInstanceId, tier)
  }

  /**
   * 派发用户乐观消息。
   */
  public dispatchOptimisticUserMessage(
    sceneId: string,
    agentInstanceId: string,
    text: string,
    clientMessageId: string,
    rootAgentInstanceId: string | null,
    attachments?: UserMessageAttachment[],
    interactionSelection?: InteractionSelection,
    tier: SceneCacheTier = "hot",
  ): void {
    // 1. 提交 canonical
    useChatStore.getState().appendUserMessage(
      sceneId,
      agentInstanceId,
      text,
      clientMessageId,
      interactionSelection,
      attachments,
    )

    // 2. 分流派发至左侧会话 UI Store
    const optimisticMessage: ChatMessage = {
      id: clientMessageId,
      role: "user",
      createdAt: new Date().toISOString(),
      status: "completed",
      content: { text, text_format: "plain_text", channel: "web" },
      clientMessageId,
      attachments,
      agentInstanceId,
    }
    chatEventRouter.routeOptimisticUserMessage(
      sceneId,
      agentInstanceId,
      rootAgentInstanceId,
      optimisticMessage,
      tier,
    )
  }

  /**
   * 派发助手文本注入消息。
   */
  public dispatchAssistantMessage(
    sceneId: string,
    agentInstanceId: string,
    text: string,
    rootAgentInstanceId: string | null,
    tier: SceneCacheTier = "hot",
  ): void {
    useChatStore.getState().appendAssistantMessage(sceneId, agentInstanceId, text)
    const assistantMessage: ChatMessage = {
      id: `asst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: "agent",
      createdAt: new Date().toISOString(),
      status: "completed",
      content: { text, text_format: "markdown", channel: "web" },
      agentInstanceId,
    }
    chatEventRouter.routeAssistantMessage(
      sceneId,
      agentInstanceId,
      rootAgentInstanceId,
      assistantMessage,
      tier,
    )
  }

  /**
   * 派发场景全量恢复。
   */
  public dispatchSceneRestore(
    sceneId: string,
    events: AgentEvent[],
    rootAgentInstanceId: string | null,
    tier: SceneCacheTier = "hot",
  ): void {
    // 1. 重置并提交 canonical
    useChatStore.getState().hydrateScene(sceneId, events)
    this.sceneTransportReceivedCursors.set(
      sceneId,
      events.reduce((max, e) => Math.max(max, e.seq), 0),
    )

    // 2. 从 canonical 重建 UI Store 投影
    const sceneSlice = useChatStore.getState().scenes[sceneId]
    if (!sceneSlice) return

    for (const [scopeId, agentState] of Object.entries(sceneSlice.agentRuntimeStates)) {
      const messages = agentState.messages ?? []
      const agentInstanceId = agentState.agentInstanceId
      this.scopeProjectionWatermarks.set(scopeId, {
        lastAppliedSceneSeq: sceneSlice.lastSeq,
        lastSortOrder: messages.reduce((max, m) => Math.max(max, durableBubbleSortOrder(m)), 0),
      })
      // 左右两侧从 canonical 分流重建
      const batches: AgentScopedChatBubbleHydration[] = [{
        agentInstanceId,
        bubbles: messages.map((m) => ({
          bubble_id: m.id,
          scene_id: sceneId,
          agent_instance_id: agentInstanceId,
          task_id: null,
          conversation_id: null,
          role: m.role,
          status: m.status,
          text: m.content.text,
          text_format: m.content.text_format ?? "plain_text",
          channel: m.content.channel ?? "web",
          client_message_id: m.clientMessageId ?? null,
          backend_message_id: m.backendMessageId ?? null,
          pending_message_id: m.content.metadata?.chat_bubble_pending_message_id as string ?? null,
          interaction_options: m.interactionOptions ?? [],
          interaction_state: m.interactionState ?? "none",
          selected_option_id: m.selectedOptionId ?? null,
          sort_order: durableBubbleSortOrder(m),
          created_at: m.createdAt,
          updated_at: m.createdAt,
          metadata: m.content.metadata ?? {},
        })),
      }]
      chatEventRouter.routeHydratedBatches(sceneId, batches, "baseline", rootAgentInstanceId, tier)
    }
  }

  /**
   * 将单条确认后的 live 事件投射到目标 UI Store。
   */
  private projectSingleLiveEvent(
    sceneId: string,
    event: AgentEvent,
    rootAgentInstanceId: string | null,
    tier: SceneCacheTier,
  ): void {
    const payload = event.payload as Record<string, unknown> | undefined
    const agentInstanceId = (payload?.agent_instance_id as string | undefined)
      ?? ((event.metadata as Record<string, unknown>)?.agent_instance_id as string | undefined)
    if (!agentInstanceId) return

    const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
    const watermark = this.getScopeWatermark(scopeId)

    // Scope 水位去重与防回退校验：若事件 seq 已被该 scope 应用过，直接跳过投影
    if (event.seq <= watermark.lastAppliedSceneSeq) {
      return
    }

    try {
      // 双消费边界：task.completed / task.failed
      if (isTaskBoundaryEvent(event) || event.type === "agent.task.completed" || event.type === "agent.task.failed" || event.type === "agent.task.cancelled") {
        const isFailed = event.type === "agent.task.failed"
        const boundaryBubble: ChatBubbleMessageDto = {
          bubble_id: `task-boundary-${event.message_id}`,
          scene_id: sceneId,
          agent_instance_id: agentInstanceId,
          task_id: (event.metadata.task_id as string) ?? null,
          conversation_id: null,
          role: "agent",
          status: isFailed ? "failed" : "completed",
          text: isFailed ? "任务失败" : "任务完成",
          text_format: "plain_text",
          channel: "web",
          client_message_id: null,
          backend_message_id: event.message_id,
          pending_message_id: null,
          interaction_options: [],
          interaction_state: "none",
          selected_option_id: null,
          sort_order: event.seq,
          created_at: event.created_at,
          updated_at: event.created_at,
          metadata: {
            bubble_kind: "task_boundary",
            task_status: isFailed ? "failed" : "completed",
            completed_at: event.created_at,
            label: isFailed ? "任务失败" : "任务完成",
            failure_message: isFailed ? (payload?.error_message as string | undefined) : undefined,
            communication_message_id: event.message_id,
            communication_seq: event.seq,
          },
        }
        this.activeExecutionMetadataByScope.delete(scopeId)
        chatEventRouter.routeChatBubble(sceneId, agentInstanceId, rootAgentInstanceId, boundaryBubble, tier)

        if (this.bubblePersistenceSink) {
          this.bubblePersistenceSink(sceneId, {
            bubble_id: boundaryBubble.bubble_id,
            agent_instance_id: agentInstanceId,
            task_id: boundaryBubble.task_id,
            conversation_id: null,
            role: "agent",
            status: isFailed ? "failed" : "completed",
            text: boundaryBubble.text,
            text_format: "plain_text",
            channel: "web",
            backend_message_id: event.message_id,
            metadata: boundaryBubble.metadata,
          }, event.created_at, "task boundary bubble", event.message_id)
        }
        this.scopeProjectionWatermarks.set(scopeId, {
          lastAppliedSceneSeq: Math.max(watermark.lastAppliedSceneSeq, event.seq),
          lastSortOrder: Math.max(watermark.lastSortOrder, event.seq),
        })
        return
      }

      // 2. 实时执行过程事件（llm.*, tool.call.*, agent.tool.*）
      if (isExecutionProcessEvent(event)) {
        const active = this.activeExecutionMetadataByScope.get(scopeId)
        const seed = normalizeExecutionProcessMetadata(active)
        const reduced = reduceExecutionProcessMetadata(seed, event)
        this.activeExecutionMetadataByScope.set(scopeId, reduced)

        const status = executionProcessStatus(reduced)
        reduced.process_status = status
        reduced.communication_message_id = event.message_id
        reduced.communication_seq = event.seq
        reduced.updated_at = event.created_at
        reduced.agent_instance_id = agentInstanceId

        const bubbleId = (reduced as Record<string, unknown>).bubble_id as string | undefined
          ?? `execution-process-${event.message_id}`
        ;(reduced as Record<string, unknown>).bubble_id = bubbleId

        const execBubble: ChatBubbleMessageDto = {
          bubble_id: bubbleId,
          scene_id: sceneId,
          agent_instance_id: agentInstanceId,
          task_id: (event.metadata.task_id as string) ?? null,
          conversation_id: (event.metadata.conversation_id as string) ?? null,
          role: "agent",
          status,
          text: executionProcessText(reduced),
          text_format: "plain_text",
          channel: "tool",
          client_message_id: null,
          backend_message_id: event.message_id,
          pending_message_id: null,
          interaction_options: [],
          interaction_state: "none",
          selected_option_id: null,
          sort_order: event.seq,
          created_at: event.created_at,
          updated_at: event.created_at,
          metadata: reduced as unknown as Record<string, unknown>,
        }

        chatEventRouter.routeChatBubble(sceneId, agentInstanceId, rootAgentInstanceId, execBubble, tier)
        if (event.type === "tool.call.completed") {
          const userVisibleMessage = buildUserVisibleToolConversationMessage(event)
          if (userVisibleMessage) {
            chatEventRouter.routeUserVisibleToolResult(sceneId, agentInstanceId, rootAgentInstanceId, userVisibleMessage, tier)
          }
        }

        if (this.bubblePersistenceSink) {
          this.bubblePersistenceSink(sceneId, {
            bubble_id: bubbleId,
            agent_instance_id: agentInstanceId,
            task_id: execBubble.task_id,
            conversation_id: execBubble.conversation_id,
            role: "agent",
            status,
            text: execBubble.text,
            text_format: "plain_text",
            channel: "tool",
            backend_message_id: event.message_id,
            metadata: reduced as unknown as Record<string, unknown>,
          }, event.created_at, event.type === "llm.content.delta" ? "execution process delta" : "execution process bubble", event.message_id)
        }

        if (status === "completed" || status === "failed") {
          this.activeExecutionMetadataByScope.delete(scopeId)
        }
        this.scopeProjectionWatermarks.set(scopeId, {
          lastAppliedSceneSeq: Math.max(watermark.lastAppliedSceneSeq, event.seq),
          lastSortOrder: Math.max(watermark.lastSortOrder, event.seq),
        })
        return
      }

      if (event.type === "user.message.accepted") {
        const accepted = findAcceptedMessageForEvent(useChatStore.getState().scenes[sceneId], event, agentInstanceId)
        const message = buildAcceptedConversationMessage(event, accepted)
        if (!message) return
        const acceptedPayload = event.payload as { pending_message_id?: string | null; client_message_id?: string | null }
        chatEventRouter.routeAcceptedUserMessage(sceneId, agentInstanceId, rootAgentInstanceId, message, acceptedPayload.pending_message_id ?? undefined, acceptedPayload.client_message_id ?? undefined, tier)
      } else if (event.type === "agent.assistant.message.received") {
        const message = buildAssistantConversationMessage(event)
        if (!message) return
        chatEventRouter.routeConversationMessage(sceneId, agentInstanceId, rootAgentInstanceId, message, tier)
      } else if (event.type === "agent.lifecycle.message") {
        const message = buildLifecycleConversationMessage(event)
        if (!message) return
        chatEventRouter.routeConversationMessage(sceneId, agentInstanceId, rootAgentInstanceId, message, tier)
      } else if (event.type === "agent.interaction.requested") {
        const projected = buildInteractionConversationMessage(event)
        if (!projected) return
        chatEventRouter.routeInteractionRequested(sceneId, agentInstanceId, rootAgentInstanceId, projected.message, projected.pendingInteraction, tier)
      } else if (isContextCompressionEvent(event)) {
        const current = findOpenProjectedMessage(useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]?.messages ?? [], "context_compression", contextCompressionEventJobId(event))
        const message = buildContextCompressionConversationMessage(event, current)
        if (!message) return
        chatEventRouter.routeConversationMessage(sceneId, agentInstanceId, rootAgentInstanceId, message, tier)
      } else if (event.type === "agent.execution.interrupted") {
        const message = buildInterruptedConversationMessage(event)
        if (!message) return
        chatEventRouter.routeConversationMessage(sceneId, agentInstanceId, rootAgentInstanceId, message, tier)
      } else if (event.type === "tool.call.completed") {
        const message = buildUserVisibleToolConversationMessage(event)
        if (message) chatEventRouter.routeUserVisibleToolResult(sceneId, agentInstanceId, rootAgentInstanceId, message, tier)
      } else {
        this.scopeProjectionWatermarks.set(scopeId, {
          lastAppliedSceneSeq: Math.max(watermark.lastAppliedSceneSeq, event.seq),
          lastSortOrder: Math.max(watermark.lastSortOrder, event.seq),
        })
        return
      }
      this.scopeProjectionWatermarks.set(scopeId, {
        lastAppliedSceneSeq: Math.max(watermark.lastAppliedSceneSeq, event.seq),
        lastSortOrder: Math.max(watermark.lastSortOrder, event.seq),
      })
    } catch (error) {
      console.error("[chatEventCoordinator] project live event failed; keeping watermark retryable", {
        sceneId,
        scopeId,
        seq: event.seq,
        error,
      })
      return
    }
    this.scopeProjectionWatermarks.set(scopeId, {
      lastAppliedSceneSeq: Math.max(watermark.lastAppliedSceneSeq, event.seq),
      lastSortOrder: Math.max(watermark.lastSortOrder, event.seq),
    })
  }
}

export const chatEventCoordinator = new ChatEventCoordinator()
