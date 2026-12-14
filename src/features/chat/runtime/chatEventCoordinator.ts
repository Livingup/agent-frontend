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

import type { AgentEvent, FocusUpdatedPayload } from "@/features/chat/model/agentEvents"
import { focusContextKeys } from "@/features/chat/api/focusContextApi"
import { chatAgentRuntimeScopeId } from "@/features/chat/model/chatAgentScope"
import { chatTimelineDebug } from "@/features/chat/runtime/chatTimelineDebug"
import { fitsRetainedPayloads, retainedPayloadBytes } from "@/features/chat/runtime/retainedPayloadBudget"
import { clearMarkdownRenderCache, clearMarkdownRenderCacheScope } from "@/shared/components/markdownRenderCache"
import { performanceMonitor } from "@/shared/performance/performanceMonitor"
import {
  useChatStore,
  chatBubbleToMessage,
  findAcceptedMessageForEvent,
  markAgentScopesHydrationFailed,
  type AgentScopedChatBubbleHydration,
  type SceneCacheTier,
  durableBubbleSortOrder,
  mergeHydratedMessages,
} from "@/features/chat/model/chatStore"
import type {
  AgentRuntimeInstance,
  ChatBubbleMessageDto,
  CreateChatBubbleMessageRequest,
  SceneInventory,
} from "@/features/chat/api/agentRuntimeApi"
import type { UserMessageAttachment } from "@/features/chat/api/fileResourceApi"
import type {
  ChatMessage,
  InteractionSelection,
} from "@/features/chat/model/chatTypes"
import { chatEventRouter } from "@/features/chat/runtime/chatEventRouter"
import { validStatus } from "@/features/chat/model/instanceStatus.rules"
import { isConversationRenderableMessage } from "@/features/chat/model/conversationProjection"
import {
  activeInteractionMessage,
  buildAcceptedConversationMessage,
  buildAssistantConversationMessage,
  conversationMessageToCreateRequest,
  conversationMessageToBubble,
  conversationEventOwner,
  buildInteractionConversationMessage,
  buildInterruptedConversationMessage,
  buildLifecycleConversationMessage,
  buildUserVisibleToolConversationMessage,
  findOpenProjectedMessage,
} from "@/features/chat/runtime/conversationEventProjector"
import {
  buildTaskBoundaryMetadata,
  taskBoundaryBubbleText,
  findExecutionProcessMessageForEvent,
  finalizeSupersededExecutionProcess,
  isExecutionProcessMessage,
  isSupersededExecutionProcess,
  nextExecutionRound,
  isExecutionProcessEvent,
  isTaskBoundaryEvent,
  normalizeExecutionProcessMetadata,
  reduceExecutionProcessMetadata,
  executionProcessEventLlmId,
  executionProcessStatus,
  executionProcessText,
  type ExecutionProcessMetadata,
} from "@/features/chat/runtime/executionProcess"
import { queryClient } from "@/shared/api/queryClient"
import { useInspectorUiStore } from "@/features/chat/model/inspectorUiStore"
import { useConversationUiStore } from "@/features/chat/model/conversationUiStore"
import { useTimelineUiStore } from "@/features/chat/model/timelineUiStore"

const COALESCIBLE_EXECUTION_PHASE_EVENTS = new Set([
  "llm.thinking.started",
  "llm.thinking.completed",
  "llm.content.started",
  "llm.content.completed",
])

/**
 * Only adjacent phase markers from one Agent and one real LLM call may share a projection commit.
 * Missing request/call IDs deliberately disable grouping instead of guessing execution ownership.
 */
function executionPhaseProjectionGroupKey(event: AgentEvent): string | null {
  if (!COALESCIBLE_EXECUTION_PHASE_EVENTS.has(event.type)) return null
  const agentInstanceId = conversationEventOwner(event)
  if (!agentInstanceId) return null
  const llmId = executionProcessEventLlmId(event)
  if (!llmId) return null
  const payload = event.payload as Record<string, unknown> | undefined
  if (!payload?.llm_call_id && !payload?.llm_request_id) return null
  return `${agentInstanceId}:${llmId}`
}

export type ScopeWatermark = {
  lastAppliedSceneSeq: number
  lastSortOrder: number
}

function ownerTier(sceneId: string, owner: string | null, override?: SceneCacheTier): SceneCacheTier {
  if (override) return override
  const state = useChatStore.getState()
  const scene = state.scenes[sceneId]
  const scopeId = chatAgentRuntimeScopeId(sceneId, owner, scene?.rootAgentInstanceId)
  return scene?.agentRuntimeStates[scopeId]?.uiCacheTier ?? (state.activeSceneId === sceneId
    && owner === (scene?.selectedAgentInstanceId ?? scene?.rootAgentInstanceId) ? "hot" : "warm")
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
  private nextRequestGeneration = 0

  // 4. Hydration Barrier Lock: Map<scopeId, boolean>
  private scopeHydrationBarriers = new Map<string, boolean>()

  // 5. Hydration Buffer: Map<scopeId, AgentEvent[]>
  private scopeHydrationBuffers = new Map<string, AgentEvent[]>()
  private scopeIncrementalBuffers = new Map<string, AgentScopedChatBubbleHydration>()

  // 5b. Scene-level deferred events held behind an earlier hydrating scope event
  private sceneDeferredEvents = new Map<string, AgentEvent[]>()
  private heldUsage = new Map<string, { count: number; bytes: number }>()
  private replaySink: ((sceneId: string, afterSeq: number, throughSeq: number) => void) | null = null

  public setBufferRecoverySink(sink: typeof this.replaySink): void {
    this.replaySink = sink
  }

  private account(sceneId: string, items: readonly object[], direction: 1 | -1): void {
    if (items.length === 0) return
    const usage = this.heldUsage.get(sceneId) ?? { count: 0, bytes: 0 }
    usage.count += direction * items.length
    for (const item of items) usage.bytes += direction * retainedPayloadBytes(item)
    if (usage.count <= 0) this.heldUsage.delete(sceneId)
    else this.heldUsage.set(sceneId, usage)
  }

  private takeHydrationBuffers(sceneId: string, scopeId: string) {
    const events = this.scopeHydrationBuffers.get(scopeId) ?? []
    const incremental = this.scopeIncrementalBuffers.get(scopeId)
    this.scopeHydrationBuffers.delete(scopeId)
    this.scopeIncrementalBuffers.delete(scopeId)
    this.account(sceneId, events, -1)
    if (incremental) this.account(sceneId, incremental.bubbles, -1)
    return { events, incremental }
  }

  /** Rewind receipt, not canonical state. Per-scope projected watermarks and the durable
   * sink survive; already-applied terminal/token reducers remain idempotent by lastSeq. */
  private recoverOverflow(sceneId: string): void {
    if (!this.replaySink) throw new Error("Chat buffer overflow: replay transport is not bound")
    const through = this.getSceneTransportReceivedCursor(sceneId)
    const after = this.getSceneAppliedCursor(sceneId)
    const increments: AgentScopedChatBubbleHydration[] = []
    const failedOwners: string[] = []
    const scene = useChatStore.getState().scenes[sceneId]
    for (const scope of this.sceneScopeIds(sceneId)) {
      if (!this.isScopeHydrating(scope)) continue
      const { incremental } = this.takeHydrationBuffers(sceneId, scope)
      if (incremental) increments.push(incremental)
      this.scopeHydrationBarriers.delete(scope)
      const gen = ++this.nextRequestGeneration
      this.hydrationGenerations.set(scope, gen)
      chatEventRouter.invalidateConversationHistoryOrigin(scope, gen)
      const owner = scene?.agentRuntimeStates[scope]?.agentInstanceId
      if (owner) failedOwners.push(owner)
    }
    this.sceneDeferredEvents.delete(sceneId)
    this.sceneTransportReceivedCursors.set(sceneId, after)
    // ACK/outbox snapshots are not replayable communication frames. Apply them instead of dropping them.
    if (increments.length) this.dispatchIncrementalBubbles(sceneId, increments, scene?.rootAgentInstanceId ?? null)
    markAgentScopesHydrationFailed(sceneId, failedOwners)
    this.replaySink(sceneId, after, through)
  }

  /** A successful attach establishes the replay floor for a fresh stream with no live commits yet. */
  public seedAttachedCursor(sceneId: string, seq: number): void {
    if (seq > 0 && !this.getSceneTransportReceivedCursor(sceneId) && !this.getSceneAppliedCursor(sceneId)) {
      this.sceneAppliedCursors.set(sceneId, seq)
      this.sceneTransportReceivedCursors.set(sceneId, seq)
    }
  }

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

  // 8. Task Note SSE 更新防抖定时器
  private focusDebounceTimers = new Map<string, ReturnType<typeof setTimeout>>()

  public getSceneTransportReceivedCursor(sceneId: string): number {
    return this.sceneTransportReceivedCursors.get(sceneId) ?? 0
  }

  public getSceneAppliedCursor(sceneId: string): number {
    return this.sceneAppliedCursors.get(sceneId) ?? 0
  }

  private inventorySink: {
    refresh: (sceneId: string, fresh?: boolean) => void
    cancel: (sceneId?: string) => void
    lookup: (sceneId: string, owner: string, bubbleId: string) => Promise<ChatBubbleMessageDto | null>
    answered: (sceneId: string, owner: string, selection: InteractionSelection, source?: ChatMessage) => void
  } | null = null

  public setInventorySink(sink: typeof this.inventorySink): void {
    this.inventorySink?.cancel()
    this.inventorySink = sink
  }

  public refreshInventory(sceneId: string, fresh = false): void {
    this.inventorySink?.refresh(sceneId, fresh)
  }

  /** The transport object acts as a working-set nonce, including close/reopen of the same ID. */
  public captureInstanceRequest(sceneId: string, owner: string) {
    const generation = this.getSceneTransportGeneration(sceneId)
    const scene = useChatStore.getState().scenes[sceneId]
    const root = scene?.rootAgentInstanceId
    const task = scene?.agentInstances[owner]?.task_id
    return (boot?: string | null) => {
      const now = useChatStore.getState().scenes[sceneId]
      if (!generation || generation !== this.getSceneTransportGeneration(sceneId) || !now || !root || !task
        || now.rootAgentInstanceId !== root || now.agentInstances[owner]?.task_id !== task
        || now.agentInstances[owner].unavailable === "missing" || now.streamId !== generation.streamId) return false
      if (boot && generation.bootId && boot !== generation.bootId) {
        this.refreshInventory(sceneId, true)
        return false
      }
      return true
    }
  }

  public dispatchInstanceReceipt(sceneId: string, owner: string, row?: AgentRuntimeInstance | null): void {
    if (!row || row.instance_id !== owner) return this.refreshInventory(sceneId)
    useChatStore.getState().setAgentInstance(sceneId, row, { syncRunStatus: false })
    const scene = useChatStore.getState().scenes[sceneId]
    if (scene?.inventory.refresh) this.refreshInventory(sceneId)
    if (scene) this.syncConversationControls(sceneId, owner, scene.rootAgentInstanceId)
  }

  public dispatchInventory(sceneId: string, snapshot: SceneInventory, afterHistory = true): void {
    if (snapshot.scene_id !== sceneId) return
    useChatStore.getState().setSceneAgentInventory(sceneId, snapshot)
    const scene = useChatStore.getState().scenes[sceneId]
    if (!scene) return
    if (scene.inventory.refresh) console.warn("[chat] inventory requires reconciliation")
    if (afterHistory) this.alignInteractionCards(sceneId)
  }

  public alignInteractionCards(sceneId: string, onlyOwner?: string): void {
    const scene = useChatStore.getState().scenes[sceneId]
    if (!scene || !this.inventorySink) return
    for (const owner of onlyOwner ? [onlyOwner] : scene.agentInstanceOrder) {
      const instance = scene.agentInstances[owner]
      const scope = chatAgentRuntimeScopeId(sceneId, owner, scene.rootAgentInstanceId)
      if (!instance || this.isScopeHydrating(scope)) continue
      const ledger = scene.agentRuntimeStates[scope]
      if (ledger?.pendingInteraction || useConversationUiStore.getState().scopes[scope]?.pendingInteraction) {
        this.syncConversationControls(sceneId, owner, scene.rootAgentInstanceId)
      }
      for (const card of [instance.activeInteraction, instance.resolution]) {
        if (!card) continue
        const local = ledger?.messages.find((item) => item.id === card.bubble_id)
        if (local && (!("kind" in card)
          || (card.kind === "answered" && local.interactionState === "answered"
            && (local.selectedOptionId ?? null) === card.selected_option_id)
          || (card.kind === "superseded" && local.content.metadata?.interaction_resolution === "superseded"))) continue
        const current = this.captureInstanceRequest(sceneId, owner)
        const sink = this.inventorySink
        const align = async () => {
          const bubble = local ? conversationMessageToBubble(sceneId, local)
            : await sink.lookup(sceneId, owner, card.bubble_id)
          if (!current() || this.inventorySink !== sink || this.isScopeHydrating(scope)) return
          const row = useChatStore.getState().scenes[sceneId]?.agentInstances[owner]
          const latest = "kind" in card ? row?.resolution : row?.activeInteraction
          if (latest?.bubble_id !== card.bubble_id || latest.interaction_id !== card.interaction_id
            || latest.status_version !== card.status_version || latest.task_id !== card.task_id) return
          const existing = useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scope]?.messages
            .find((item) => item.id === card.bubble_id)
          if (!local && existing) return
          if (bubble && (bubble.scene_id !== sceneId || bubble.agent_instance_id !== owner || bubble.bubble_id !== card.bubble_id
            || (bubble.task_id && bubble.task_id !== card.task_id) || !Array.isArray(bubble.interaction_options)
            || (bubble.role !== "agent" && bubble.role !== "assistant")
            || (bubble.metadata?.interaction_id && bubble.metadata.interaction_id !== card.interaction_id))) return
          if ("kind" in card) {
            if (!bubble || row?.resolution?.kind !== card.kind) return
            if (card.kind === "superseded") {
              if (bubble.interaction_state === "answered" || bubble.selected_option_id) return
              this.dispatchIncrementalBubbles(sceneId, [{ agentInstanceId: owner, bubbles: [{ ...bubble,
                interaction_state: "none", metadata: { ...bubble.metadata, interaction_resolution: "superseded" },
              }] }], scene.rootAgentInstanceId)
              return
            }
            if ((bubble.selected_option_id && bubble.selected_option_id !== card.selected_option_id)
              || (card.selected_option_id && !bubble.interaction_options.some((option) => option.id === card.selected_option_id))) return
            if (bubble.interaction_state !== "answered" || (bubble.selected_option_id ?? null) !== card.selected_option_id) {
              sink.answered(sceneId, owner, { interactionMessageId: card.bubble_id,
                interactionId: card.interaction_id, optionId: card.selected_option_id ?? undefined, confirmed: true },
                chatBubbleToMessage(bubble))
            }
            this.dispatchIncrementalBubbles(sceneId, [{ agentInstanceId: owner, bubbles: [{ ...bubble,
              interaction_state: "answered", selected_option_id: card.selected_option_id }] }], scene.rootAgentInstanceId)
          } else if (bubble) {
            this.dispatchIncrementalBubbles(sceneId, [{ agentInstanceId: owner, bubbles: [bubble] }], scene.rootAgentInstanceId)
          } else {
            // Only an exact, typed not-found permits creation. Save to Outbox before enabling reply.
            const message = activeInteractionMessage(card)
            if (!this.bubblePersistenceSink) return
            this.bubblePersistenceSink(sceneId, conversationMessageToCreateRequest(sceneId, message),
              message.createdAt, "interaction bubble", message.id)
            this.dispatchIncrementalBubbles(sceneId, [{ agentInstanceId: owner,
              bubbles: [conversationMessageToBubble(sceneId, message)] }], scene.rootAgentInstanceId)
          }
        }
        void align().catch(() => {
          if (current()) console.warn("[chat] interaction lookup unavailable")
        })
      }
    }
  }

  public setSceneTransportGeneration(sceneId: string, generation: { streamId?: string; bootId?: string }): void {
    this.inventorySink?.cancel(sceneId)
    const previous = this.sceneTransportGenerations.get(sceneId)
    this.sceneTransportGenerations.set(sceneId, { ...previous, ...generation })
  }

  public resetSceneTransportGeneration(sceneId: string, generation: { streamId?: string; bootId?: string } = {}): void {
    this.inventorySink?.cancel(sceneId)
    this.heldUsage.delete(sceneId)
    this.sceneTransportReceivedCursors.delete(sceneId)
    this.sceneAppliedCursors.delete(sceneId)
    this.sceneDeferredEvents.delete(sceneId)
    const scopeIds = this.sceneScopeIds(sceneId)
    for (const scopeId of scopeIds) {
      // Keep a bumped generation tombstone so an in-flight baseline cannot become current again.
      this.hydrationGenerations.set(scopeId, this.getHydrationGeneration(scopeId) + 1)
      chatEventRouter.invalidateConversationHistoryOrigin(scopeId, this.getHydrationGeneration(scopeId))
      this.scopeProjectionWatermarks.delete(scopeId)
      this.scopeHydrationBarriers.delete(scopeId)
      this.scopeHydrationBuffers.delete(scopeId)
      this.scopeIncrementalBuffers.delete(scopeId)
      this.activeExecutionMetadataByScope.delete(scopeId)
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

  private sceneScopeIds(sceneId: string): Set<string> {
    const prefix = `${sceneId}:`
    const scopeIds = new Set<string>()
    for (const scope of Object.values(useConversationUiStore.getState().scopes)) {
      if (scope.sceneId === sceneId) scopeIds.add(scope.scopeId)
    }
    for (const scopeId of this.scopeProjectionWatermarks.keys()) if (scopeId.startsWith(prefix)) scopeIds.add(scopeId)
    for (const scopeId of this.hydrationGenerations.keys()) if (scopeId.startsWith(prefix)) scopeIds.add(scopeId)
    for (const scopeId of this.scopeHydrationBarriers.keys()) if (scopeId.startsWith(prefix)) scopeIds.add(scopeId)
    for (const scopeId of this.scopeHydrationBuffers.keys()) if (scopeId.startsWith(prefix)) scopeIds.add(scopeId)
    for (const scopeId of this.scopeIncrementalBuffers.keys()) if (scopeId.startsWith(prefix)) scopeIds.add(scopeId)
    for (const scopeId of this.activeExecutionMetadataByScope.keys()) if (scopeId.startsWith(prefix)) scopeIds.add(scopeId)
    return scopeIds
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

  public releaseWorkingSet(sceneId?: string): void {
    if (sceneId !== undefined) {
      clearMarkdownRenderCacheScope(sceneId)
      this.clearScene(sceneId)
      useConversationUiStore.getState().clearScene(sceneId)
      useTimelineUiStore.getState().clearScene(sceneId)
    } else {
      clearMarkdownRenderCache()
      this.clearAll({ keepBindings: true })
      useConversationUiStore.getState().clearAll()
      useTimelineUiStore.getState().clearAll()
    }
  }

  public clearScene(sceneId: string): void {
    this.inventorySink?.cancel(sceneId)
    this.heldUsage.delete(sceneId)
    this.sceneTransportReceivedCursors.delete(sceneId)
    this.sceneAppliedCursors.delete(sceneId)
    this.sceneTransportGenerations.delete(sceneId)
    for (const scopeId of this.sceneScopeIds(sceneId)) {
      this.hydrationGenerations.delete(scopeId)
      chatEventRouter.invalidateConversationHistoryOrigin(scopeId, 0)
      this.scopeProjectionWatermarks.delete(scopeId)
      this.scopeHydrationBarriers.delete(scopeId)
      this.scopeHydrationBuffers.delete(scopeId)
      this.scopeIncrementalBuffers.delete(scopeId)
      this.activeExecutionMetadataByScope.delete(scopeId)
    }
    this.sceneDeferredEvents.delete(sceneId)
    for (const [key, timer] of this.focusDebounceTimers) {
      if (!key.startsWith(`${sceneId}:`)) continue
      clearTimeout(timer)
      this.focusDebounceTimers.delete(key)
    }
  }

  public clearAll(options: { keepBindings?: boolean } = {}): void {
    this.inventorySink?.cancel()
    this.sceneTransportReceivedCursors.clear()
    this.sceneAppliedCursors.clear()
    this.sceneTransportGenerations.clear()
    this.scopeProjectionWatermarks.clear()
    this.hydrationGenerations.clear()
    this.scopeHydrationBarriers.clear()
    this.scopeHydrationBuffers.clear()
    this.scopeIncrementalBuffers.clear()
    this.sceneDeferredEvents.clear()
    this.activeExecutionMetadataByScope.clear()
    this.heldUsage.clear()
    if (!options.keepBindings) {
      this.bubblePersistenceSink = null
      this.replaySink = null
    }
    for (const timer of this.focusDebounceTimers.values()) clearTimeout(timer)
    this.focusDebounceTimers.clear()
    for (const scopeId of Object.keys(useConversationUiStore.getState().scopes)) {
      chatEventRouter.invalidateConversationHistoryOrigin(scopeId, this.getHydrationGeneration(scopeId))
    }
  }

  /**
   * 启动某个 Agent scope 的 baseline 水合屏障，并自增 generation 代数。
   */
  public beginHydration(scopeId: string): number {
    const nextGen = this.nextRequestGeneration = Math.max(this.nextRequestGeneration, this.getHydrationGeneration(scopeId)) + 1
    this.hydrationGenerations.set(scopeId, nextGen)
    this.scopeHydrationBarriers.set(scopeId, true)
    if (!this.scopeHydrationBuffers.has(scopeId)) {
      this.scopeHydrationBuffers.set(scopeId, [])
    }
    chatEventRouter.invalidateConversationHistoryOrigin(scopeId, nextGen)
    return nextGen
  }

  /**
   * 取消或中断水合屏障。
   */
  public cancelHydration(scopeId: string, expectedGeneration?: number): boolean {
    const currentGeneration = this.getHydrationGeneration(scopeId)
    if (expectedGeneration !== undefined && expectedGeneration !== currentGeneration) return false
    const nextGen = currentGeneration + 1
    this.hydrationGenerations.set(scopeId, nextGen)
    this.scopeHydrationBarriers.set(scopeId, false)
    chatEventRouter.invalidateConversationHistoryOrigin(scopeId, nextGen)
    const scene = Object.values(useChatStore.getState().scenes).find((item) => scopeId.startsWith(`${item.sceneId}:`))
    const { events, incremental } = this.takeHydrationBuffers(scene?.sceneId ?? "", scopeId)
    if (!scene) return true
    if (incremental) this.dispatchIncrementalBubbles(scene.sceneId, [incremental], scene.rootAgentInstanceId)
    this.applyLiveEvents(scene.sceneId, events, scene.rootAgentInstanceId)
    const owner = scene.agentRuntimeStates[scopeId]?.agentInstanceId
    if (owner) this.alignInteractionCards(scene.sceneId, owner)
    return true
  }

  /** Cancel every active hydration barrier owned by a scene. */
  public cancelSceneHydrations(sceneId: string): void {
    const scopeIds = new Set<string>()
    for (const scopeId of this.scopeHydrationBarriers.keys()) {
      if (scopeId.startsWith(`${sceneId}:`)) scopeIds.add(scopeId)
    }
    for (const scopeId of scopeIds) this.cancelHydration(scopeId)
  }

  /**
   * 派发 REST Baseline 水合批次。
   */
  public dispatchBaselineHydration(
    sceneId: string,
    batches: AgentScopedChatBubbleHydration[],
    requestGeneration: number,
    rootAgentInstanceId: string | null,
    tierOverride?: SceneCacheTier,
    snapshotWatermark?: { maxSeq?: number; maxSortOrder?: number },
  ): boolean {
    for (const batch of batches) {
      const agentInstanceId = batch.agentInstanceId?.trim()
      if (!agentInstanceId || !this.validHydrationBatch(sceneId, batch)) return false
      const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
      const currentGen = this.getHydrationGeneration(scopeId)

      // 代数校验：若请求代数过期，整批拒绝丢弃
      if (!useChatStore.getState().scenes[sceneId] || !this.isScopeHydrating(scopeId) || requestGeneration !== currentGen) {
        console.warn("[chatEventCoordinator] drop stale baseline hydration: generation mismatch", {
          scopeId,
          requestGeneration,
          currentGen,
        })
        chatTimelineDebug("coordinator.baseline_stale", { sceneId, scopeId, requestGeneration, currentGeneration: currentGen })
        return false
      }

      try {
        chatTimelineDebug("coordinator.baseline_start", { sceneId, scopeId, agentInstanceId, requestGeneration, currentGeneration: currentGen })
        // 提取原始 REST Baseline 证据（在 canonical 合并前）
        const rawCount = batch.bubbles.length
        let minRawSortOrder: number | null = null
        let maxRawSortOrder: number | null = null
        for (const bubble of batch.bubbles) {
          if (typeof bubble.sort_order === "number" && Number.isFinite(bubble.sort_order) && bubble.sort_order > 0) {
            if (minRawSortOrder === null || bubble.sort_order < minRawSortOrder) {
              minRawSortOrder = bubble.sort_order
            }
            if (maxRawSortOrder === null || bubble.sort_order > maxRawSortOrder) {
              maxRawSortOrder = bubble.sort_order
            }
          }
        }
        const baselineConversationMessages = batch.bubbles
          .map(chatBubbleToMessage)
          .filter(isConversationRenderableMessage)

        // Resolve durable bounds before merging newer local snapshots.
        let maxSortOrder = snapshotWatermark?.maxSortOrder ?? 0
        let maxBubbleCommSeq = 0
        for (const bubble of batch.bubbles) {
          if (typeof bubble.sort_order === "number") {
            maxSortOrder = Math.max(maxSortOrder, bubble.sort_order)
          }
          const commSeq = bubble.metadata?.communication_seq
          if (typeof commSeq === "number") {
            maxBubbleCommSeq = Math.max(maxBubbleCommSeq, commSeq)
          }
        }
        const before = useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]?.messages ?? []
        const local = before.filter((message) => durableBubbleSortOrder(message) === 0
          || Number(message.content.metadata?.communication_seq ?? 0) > maxBubbleCommSeq)
        const merged = mergeHydratedMessages(mergeHydratedMessages(before, batch.bubbles.map(chatBubbleToMessage), "baseline"), local, "incremental")
        useChatStore.getState().hydrateSceneFromAgentBubbles(sceneId, [{
          agentInstanceId, bubbles: merged.map((message) => conversationMessageToBubble(sceneId, message)),
        }], { mode: "baseline" })
        const tier = ownerTier(sceneId, agentInstanceId, tierOverride)
        if (useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]?.pendingInteraction) {
          this.syncConversationControls(sceneId, agentInstanceId, rootAgentInstanceId, tier)
        }
        chatEventRouter.routeHydratedBatches(sceneId, [this.canonicalBatch(sceneId, batch, true)], "baseline", rootAgentInstanceId, tier)
        chatEventRouter.routeConversationHistoryOrigin(scopeId, {
          generation: currentGen,
          rawCount,
          minRawSortOrder,
          maxRawSortOrder,
          baselineConversationMessages,
        })
        this.syncConversationControls(sceneId, agentInstanceId, rootAgentInstanceId, tier)
        const streamSeq = typeof snapshotWatermark?.maxSeq === "number"
          ? Math.max(this.getScopeWatermark(scopeId).lastAppliedSceneSeq, snapshotWatermark.maxSeq)
          : this.getScopeWatermark(scopeId).lastAppliedSceneSeq
        this.scopeProjectionWatermarks.set(scopeId, {
          lastAppliedSceneSeq: streamSeq,
          lastSortOrder: maxSortOrder,
        })
        this.activeExecutionMetadataByScope.delete(scopeId)
        const { events: bufferedEvents, incremental } = this.takeHydrationBuffers(sceneId, scopeId)
        this.scopeHydrationBarriers.set(scopeId, false)
        if (incremental) this.dispatchIncrementalBubbles(sceneId, [incremental], rootAgentInstanceId, tier)
        this.applyLiveEvents(sceneId, bufferedEvents, rootAgentInstanceId, tierOverride)
        this.alignInteractionCards(sceneId, agentInstanceId)
        chatTimelineDebug("coordinator.baseline_complete", { sceneId, scopeId, agentInstanceId, requestGeneration, bufferedEventCount: bufferedEvents.length, hadIncrementalBuffer: Boolean(incremental), maxSeq: streamSeq, maxSortOrder })
      } catch (error) {
        console.error("[chatEventCoordinator] baseline hydration failed", { sceneId, scopeId, error })
        chatTimelineDebug("coordinator.baseline_failed", { sceneId, scopeId, requestGeneration, error: error instanceof Error ? error.name : "unknown" })
        this.cancelHydration(scopeId, requestGeneration)
        return false
      }
    }
    return true
  }

  private validHydrationBatch(sceneId: string, batch: AgentScopedChatBubbleHydration): boolean {
    const owner = batch.agentInstanceId?.trim()
    return Boolean(owner && useChatStore.getState().scenes[sceneId])
      && batch.bubbles.every((bubble) => bubble.scene_id === sceneId && bubble.agent_instance_id?.trim() === owner)
  }

  private canonicalBatch(sceneId: string, batch: AgentScopedChatBubbleHydration, baseline: boolean): AgentScopedChatBubbleHydration {
    const scene = useChatStore.getState().scenes[sceneId]
    const scopeId = chatAgentRuntimeScopeId(sceneId, batch.agentInstanceId, scene?.rootAgentInstanceId ?? null)
    const messages = scene?.agentRuntimeStates[scopeId]?.messages ?? []
    let selected = messages
    if (!baseline) {
      const aliases = new Map<unknown, Set<string>>()
      for (const bubble of batch.bubbles) {
        const kind = bubble.metadata?.bubble_kind
        const keys = aliases.get(kind) ?? new Set<string>()
        keys.add(`id:${bubble.bubble_id}`)
        if (bubble.client_message_id) keys.add(`client:${bubble.client_message_id}`)
        if (bubble.pending_message_id) keys.add(`pending:${bubble.pending_message_id}`)
        if (bubble.backend_message_id) keys.add(`backend:${bubble.backend_message_id}`)
        aliases.set(kind, keys)
      }
      selected = messages.filter((message) => {
        const keys = aliases.get(message.content.metadata?.bubble_kind)
        const pending = message.content.metadata?.chat_bubble_pending_message_id
        return keys?.has(`id:${message.id}`)
          || (message.clientMessageId && keys?.has(`client:${message.clientMessageId}`))
          || (typeof pending === "string" && keys?.has(`pending:${pending}`))
          || (message.backendMessageId && keys?.has(`backend:${message.backendMessageId}`))
      })
    }
    return { agentInstanceId: batch.agentInstanceId, bubbles: selected.map((message) => conversationMessageToBubble(sceneId, message)) }
  }

  /**
   * 派发增量水合批次（如本地快照生成）。
   */
  public dispatchIncrementalBubbles(
    sceneId: string,
    batches: AgentScopedChatBubbleHydration[],
    rootAgentInstanceId: string | null,
    tierOverride?: SceneCacheTier,
  ): void {
    for (const batch of batches) {
      const tier = ownerTier(sceneId, batch.agentInstanceId, tierOverride)
      if (!this.validHydrationBatch(sceneId, batch)) continue
      const scopeId = chatAgentRuntimeScopeId(sceneId, batch.agentInstanceId, rootAgentInstanceId)
      if (this.isScopeHydrating(scopeId)) {
        const buffered = this.scopeIncrementalBuffers.get(scopeId)
        const usage = this.heldUsage.get(sceneId)
        if (!fitsRetainedPayloads(batch.bubbles, usage?.bytes, usage?.count)) {
          this.recoverOverflow(sceneId)
          this.dispatchIncrementalBubbles(sceneId, [batch], rootAgentInstanceId, tierOverride)
          continue
        }
        const messages = mergeHydratedMessages((buffered?.bubbles ?? []).map(chatBubbleToMessage), batch.bubbles.map(chatBubbleToMessage), "incremental")
        const bubbles = messages.map((message) => conversationMessageToBubble(sceneId, message))
        if (buffered) this.account(sceneId, buffered.bubbles, -1)
        const remaining = this.heldUsage.get(sceneId)
        if (!fitsRetainedPayloads(bubbles, remaining?.bytes, remaining?.count)) {
          if (buffered) this.account(sceneId, buffered.bubbles, 1)
          this.recoverOverflow(sceneId)
          this.dispatchIncrementalBubbles(sceneId, [batch], rootAgentInstanceId, tierOverride)
          continue
        }
        this.account(sceneId, bubbles, 1)
        this.scopeIncrementalBuffers.set(scopeId, { agentInstanceId: batch.agentInstanceId, bubbles })
        continue
      }
      useChatStore.getState().hydrateSceneFromAgentBubbles(sceneId, [batch], { mode: "incremental" })
      const active = this.activeExecutionMetadataByScope.get(scopeId)
      const activeBubbleId = (active as Record<string, unknown> | undefined)?.bubble_id
      if (active && typeof activeBubbleId === "string") {
        const acknowledged = batch.bubbles.find((bubble) => bubble.bubble_id === activeBubbleId && bubble.sort_order > 0)
        if (acknowledged) {
          this.activeExecutionMetadataByScope.set(scopeId, {
            ...active,
            chat_bubble_sort_order: acknowledged.sort_order,
          })
        }
      }
      const watermark = this.getScopeWatermark(scopeId)
      const maxDurableSortOrder = batch.bubbles.reduce((max, bubble) => Math.max(max, bubble.sort_order), 0)
      this.scopeProjectionWatermarks.set(scopeId, {
        lastAppliedSceneSeq: watermark.lastAppliedSceneSeq,
        lastSortOrder: Math.max(watermark.lastSortOrder, maxDurableSortOrder),
      })
      const canonical = this.canonicalBatch(sceneId, batch, false)
      const pending = useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]?.pendingInteraction
      if (pending && canonical.bubbles.some((bubble) => bubble.bubble_id === pending.eventId)) {
        this.syncConversationControls(sceneId, batch.agentInstanceId, rootAgentInstanceId, tier)
      }
      chatEventRouter.routeHydratedBatches(sceneId, [canonical], "incremental", rootAgentInstanceId, tier)
      if (canonical.bubbles.some((bubble) => bubble.metadata?.bubble_kind !== "execution_process")) {
        this.syncConversationControls(sceneId, batch.agentInstanceId, rootAgentInstanceId, tier)
      }
    }
  }

  /**
   * 派发实时 SSE 事件流。
   */
  public dispatchLiveEvents(
    sceneId: string,
    events: AgentEvent[],
    rootAgentInstanceId: string | null,
    tier?: SceneCacheTier,
  ): void {
    if (events.length === 0 || !useChatStore.getState().scenes[sceneId]) return
    chatTimelineDebug("coordinator.live_batch", { sceneId, eventCount: events.length, receivedCursor: this.getSceneTransportReceivedCursor(sceneId), appliedCursor: this.getSceneAppliedCursor(sceneId), rootAgentInstanceId })

    // 0. Transport Generation 校验：过滤 streamId 不匹配的陈旧流事件
    const generation = this.getSceneTransportGeneration(sceneId)
    const matchingEvents = events.filter((e) => {
      if (e.type.startsWith("agent.instance.") && (!generation?.streamId || e.stream_id !== generation.streamId || e.seq <= 0)) return false
      if (generation?.streamId && e.stream_id && e.stream_id !== generation.streamId) {
        console.warn("[chatEventCoordinator] drop live event: stream_id mismatch with current transport generation", {
          sceneId,
          eventStreamId: e.stream_id,
          expectedStreamId: generation.streamId,
          seq: e.seq,
        })
        chatTimelineDebug("coordinator.drop_stream_mismatch", { sceneId, seq: e.seq, eventType: e.type, eventStreamId: e.stream_id ?? "", expectedStreamId: generation.streamId })
        return false
      }
      return true
    })
    if (matchingEvents.length === 0) return

    const receivedCursor = this.getSceneTransportReceivedCursor(sceneId)
    // 过滤低于 transport received cursor 的乱序/重复接收项
    const deferredSeqs = new Set((this.sceneDeferredEvents.get(sceneId) ?? []).map((event) => event.seq))
    const freshEvents = matchingEvents.filter((e) => e.seq > receivedCursor || deferredSeqs.has(e.seq))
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
      const agentInstanceId = conversationEventOwner(event)
      chatTimelineDebug("coordinator.event_owner", { sceneId, seq: event.seq, eventType: event.type, agentInstanceId: agentInstanceId ?? "", hasPayloadOwner: Boolean((event.payload as Record<string, unknown> | undefined)?.agent_instance_id), hasMetadataOwner: Boolean(event.metadata?.agent_instance_id) })
      if (agentInstanceId) {
        const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
        if (this.isScopeHydrating(scopeId)) {
          // 放入该 scope 的水合缓冲区
          const usage = this.heldUsage.get(sceneId)
          if (!fitsRetainedPayloads([event], usage?.bytes, usage?.count)) {
            this.recoverOverflow(sceneId)
            return
          }
          this.account(sceneId, [event], 1)
          const buf = this.scopeHydrationBuffers.get(scopeId) ?? []
          buf.push(event)
          this.scopeHydrationBuffers.set(scopeId, buf)
          chatTimelineDebug("coordinator.scope_buffer", { sceneId, scopeId, agentInstanceId, seq: event.seq, eventType: event.type, bufferCount: buf.length })
          continue
        }
      }
      readyEvents.push(event)
    }

    if (readyEvents.length > 0) {
      this.applyLiveEvents(sceneId, readyEvents, rootAgentInstanceId, tier)
    }
    const applied = this.getSceneAppliedCursor(sceneId)
    if (freshEvents.some((event) => event.seq > applied && event.type.startsWith("agent.instance."))) {
      this.refreshInventory(sceneId)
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
    tier?: SceneCacheTier,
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
    const deferredSeqs = new Set(deferred.map((event) => event.seq))
    const unappliedEvents = sorted.filter((e) => e.seq > appliedCursor || deferredSeqs.has(e.seq))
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
      if (!fitsRetainedPayloads(deferredEvents)) {
        this.recoverOverflow(sceneId)
        return
      }
      this.sceneDeferredEvents.set(sceneId, deferredEvents)
      chatTimelineDebug("coordinator.scene_deferred", { sceneId, blockedSeq: blockedSeq ?? null, deferredCount: deferredEvents.length, readyCount: readyEvents.length })
    }
    if (readyEvents.length === 0) {
      chatTimelineDebug("coordinator.batch_fully_deferred", { sceneId, blockedSeq: blockedSeq ?? null, deferredCount: deferredEvents.length })
      return
    }

    // One transport batch must also be one canonical Store transaction. The reducer
    // already preserves terminal-output coalescing and ignores events at/below lastSeq,
    // so retrying a deferred suffix remains idempotent even after a projection failure.
    const canonicalEvents = readyEvents.filter((event) => event.seq > this.getSceneAppliedCursor(sceneId))
    if (canonicalEvents.length > 0) {
      const before = useChatStore.getState().scenes[sceneId]
      useChatStore.getState().appendEvents(sceneId, canonicalEvents)
      const after = useChatStore.getState().scenes[sceneId]
      if (after && (after.inventory !== before?.inventory || after.agentInstances !== before?.agentInstances)) {
        const owners = after.inventory.recoveryFloor ? new Set(after.agentInstanceOrder)
          : new Set(canonicalEvents.filter((event) => event.type.startsWith("agent.instance.")).map(conversationEventOwner))
        for (const owner of owners) {
          if (!owner) continue
          const scope = chatAgentRuntimeScopeId(sceneId, owner, after.rootAgentInstanceId)
          if (before?.agentRuntimeStates[scope]?.pendingInteraction !== after.agentRuntimeStates[scope]?.pendingInteraction) {
            this.syncConversationControls(sceneId, owner, after.rootAgentInstanceId)
          }
          const resolution = after.agentInstances[owner]?.resolution
          if (resolution && resolution !== before?.agentInstances[owner]?.resolution) this.alignInteractionCards(sceneId, owner)
        }
        if (after.inventory !== before?.inventory && after.inventory.refresh) this.refreshInventory(sceneId, !after.inventory.floor)
      }
    }

    for (let index = 0; index < readyEvents.length; index += 1) {
      const event = readyEvents[index]
      if (event.type.startsWith("terminal.") || event.type === "agent.instance.status_changed" || event.type === "agent.instance.removed") {
        this.sceneAppliedCursors.set(sceneId, Math.max(this.getSceneAppliedCursor(sceneId), event.seq))
        continue
      }
      let groupEnd = index + 1
      const groupKey = executionPhaseProjectionGroupKey(event)
      const scopeId = chatAgentRuntimeScopeId(sceneId, conversationEventOwner(event), rootAgentInstanceId)
      if (groupKey && event.seq > this.getScopeWatermark(scopeId).lastAppliedSceneSeq) {
        while (groupEnd < readyEvents.length
          && executionPhaseProjectionGroupKey(readyEvents[groupEnd]) === groupKey) {
          groupEnd += 1
        }
      }
      const projected = this.projectSingleLiveEvent(
        sceneId, event, rootAgentInstanceId, ownerTier(sceneId, conversationEventOwner(event), tier), readyEvents.slice(index, groupEnd),
      )
      const projectedEvent = readyEvents[groupEnd - 1]
      if (projected) this.sceneAppliedCursors.set(sceneId, Math.max(this.getSceneAppliedCursor(sceneId), projectedEvent.seq))
      if (!projected) {
        chatTimelineDebug("coordinator.projection_failed", { sceneId, scopeId: chatAgentRuntimeScopeId(sceneId, conversationEventOwner(event), rootAgentInstanceId), seq: event.seq, eventType: event.type, retryReadyCount: readyEvents.length - index, deferredCount: deferredEvents.length })
        const retryEvents = Array.from(new Map(
          [...readyEvents.slice(index), ...deferredEvents].map((candidate) => [candidate.seq, candidate]),
        ).values()).sort((left, right) => left.seq - right.seq)
        if (fitsRetainedPayloads(retryEvents)) this.sceneDeferredEvents.set(sceneId, retryEvents)
        else this.recoverOverflow(sceneId)
        break
      }
      index = groupEnd - 1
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
    tier?: SceneCacheTier,
  ): void {
    this.dispatchLiveEvents(sceneId, events, rootAgentInstanceId, tier)
  }

  /** Synchronize canonical queued messages and pending interaction into the left Conversation working set. */
  public syncConversationControls(
    sceneId: string,
    agentInstanceId: string,
    rootAgentInstanceId?: string | null,
    tier?: SceneCacheTier,
  ): void {
    const scene = useChatStore.getState().scenes[sceneId]
    const agentState = scene?.agentRuntimeStates[chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId ?? scene?.rootAgentInstanceId ?? null)]
    if (!agentState) return
    chatEventRouter.routeConversationControls(
      sceneId,
      agentInstanceId,
      rootAgentInstanceId ?? scene.rootAgentInstanceId ?? null,
      agentState.queuedUserMessages,
      agentState.pendingInteraction,
      tier ?? agentState.uiCacheTier,
    )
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
    const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
    const optimisticMessage = useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]?.messages
      .find((message) => message.clientMessageId === clientMessageId)
    if (!optimisticMessage) return
    chatEventRouter.routeOptimisticUserMessage(
      sceneId,
      agentInstanceId,
      rootAgentInstanceId,
      optimisticMessage,
      tier,
    )
    this.syncAnsweredInteraction(sceneId, agentInstanceId, interactionSelection?.interactionMessageId, tier)
    this.syncConversationControls(sceneId, agentInstanceId, rootAgentInstanceId, tier)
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
    const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
    const messages = useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]?.messages ?? []
    const assistantMessage = messages[messages.length - 1]
    if (!assistantMessage) return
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
      this.syncConversationControls(sceneId, agentInstanceId, rootAgentInstanceId, tier)
      chatEventRouter.invalidateConversationHistoryOrigin(scopeId, this.getHydrationGeneration(scopeId))
    }
  }

  private syncAnsweredInteraction(
    sceneId: string,
    agentInstanceId: string,
    interactionMessageId: unknown,
    tier: SceneCacheTier,
  ): void {
    if (typeof interactionMessageId !== "string") return
    const scene = useChatStore.getState().scenes[sceneId]
    if (!scene) return
    const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, scene.rootAgentInstanceId)
    const message = scene.agentRuntimeStates[scopeId]?.messages.find((item) => item.id === interactionMessageId)
    if (!message || message.interactionState !== "answered") return
    chatEventRouter.routeConversationMessage(sceneId, agentInstanceId, scene.rootAgentInstanceId, message, tier)
  }

  private persistConversationMessage(
    sceneId: string,
    message: ChatMessage,
    event: AgentEvent,
    label: string,
  ): void {
    if (!this.bubblePersistenceSink) return
    const body = conversationMessageToCreateRequest(sceneId, message)
    this.bubblePersistenceSink(sceneId, body, event.created_at, label, event.message_id)
  }

  /**
   * 将单条事件或一个已验证边界的执行阶段事件组投射到目标 UI Store。
   */
  private projectSingleLiveEvent(
    sceneId: string,
    event: AgentEvent,
    rootAgentInstanceId: string | null,
    tier: SceneCacheTier,
    eventGroup: AgentEvent[] = [event],
  ): boolean {
    const payload = event.payload as Record<string, unknown> | undefined
    const agentInstanceId = conversationEventOwner(event)
    if (!agentInstanceId || event.type.startsWith("terminal.")) {
      if (!event.type.startsWith("terminal.")) chatTimelineDebug("coordinator.drop_ownerless", { sceneId, seq: event.seq, eventType: event.type })
      return true
    }

    const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
    const watermark = this.getScopeWatermark(scopeId)

    // Scope 水位去重与防回退校验：若事件 seq 已被该 scope 应用过，直接跳过投影
    if (event.seq <= watermark.lastAppliedSceneSeq) {
      return true
    }

    try {
      // 双消费边界：task.completed / task.failed
      if (isTaskBoundaryEvent(event) || event.type === "agent.task.completed" || event.type === "agent.task.failed" || event.type === "agent.task.cancelled") {
        queryClient.removeQueries({ queryKey: focusContextKeys.all })
        const isFailed = event.type === "agent.task.failed"
        const isCancelled = event.type === "agent.task.cancelled"
        const boundaryStatus = isFailed ? "failed" : isCancelled ? "cancelled" : "completed"
        const boundaryMetadata = buildTaskBoundaryMetadata(
          event,
          agentInstanceId,
          typeof event.metadata.task_id === "string" ? event.metadata.task_id : null,
          typeof event.metadata.conversation_id === "string" ? event.metadata.conversation_id : null,
        )
        if (!boundaryMetadata) return true
        const boundaryBubble: ChatBubbleMessageDto = {
          bubble_id: `task-boundary-${event.message_id}`,
          scene_id: sceneId,
          agent_instance_id: agentInstanceId,
          task_id: boundaryMetadata.task_id,
          conversation_id: boundaryMetadata.conversation_id,
          role: "agent",
          status: boundaryStatus,
          text: taskBoundaryBubbleText(boundaryMetadata),
          text_format: "plain_text",
          channel: "web",
          client_message_id: null,
          backend_message_id: event.message_id,
          pending_message_id: null,
          interaction_options: [],
          interaction_state: "none",
          selected_option_id: null,
          // A new live boundary has no server-assigned ChatBubble order yet.
          // communication seq belongs only to metadata and must not position the bubble.
          sort_order: 0,
          created_at: event.created_at,
          updated_at: event.created_at,
          metadata: boundaryMetadata,
        }
        this.activeExecutionMetadataByScope.delete(scopeId)
        useChatStore.getState().appendProjectedMessage(sceneId, agentInstanceId, chatBubbleToMessage(boundaryBubble))
        chatEventRouter.routeChatBubble(sceneId, agentInstanceId, rootAgentInstanceId, boundaryBubble, tier)

        if (this.bubblePersistenceSink) {
          this.bubblePersistenceSink(sceneId, {
            bubble_id: boundaryBubble.bubble_id,
            agent_instance_id: agentInstanceId,
            task_id: boundaryBubble.task_id,
            conversation_id: boundaryBubble.conversation_id,
            role: "agent",
            status: boundaryStatus,
            text: boundaryBubble.text,
            text_format: "plain_text",
            channel: "web",
            backend_message_id: event.message_id,
            metadata: boundaryBubble.metadata,
          }, event.created_at, "task boundary bubble", event.message_id)
        }
        this.scopeProjectionWatermarks.set(scopeId, {
          lastAppliedSceneSeq: Math.max(watermark.lastAppliedSceneSeq, event.seq),
          lastSortOrder: Math.max(watermark.lastSortOrder, boundaryBubble.sort_order),
        })
        return true
      }

      // 2. 实时执行过程事件（llm.*, tool.call.*, agent.tool.*）
      if (isExecutionProcessEvent(event)) {
        const executionEvents = eventGroup.length > 0 ? eventGroup : [event]
        const lastEvent = executionEvents[executionEvents.length - 1]
        let active = this.activeExecutionMetadataByScope.get(scopeId)
        if (event.type === "llm.request.started" && active) {
          const incomingLlmId = executionProcessEventLlmId(event)
          if (isSupersededExecutionProcess(active, incomingLlmId)) {
            const finalized = finalizeSupersededExecutionProcess(active, event.created_at)
            const prevBubbleId = typeof (active as Record<string, unknown>).bubble_id === "string"
              ? ((active as Record<string, unknown>).bubble_id as string)
              : null
            if (prevBubbleId) {
              const currentMessages = useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]?.messages ?? []
              const existingPrev = currentMessages.find((message) => message.id === prevBubbleId)
              const activeSortOrder = (active as Record<string, unknown>).chat_bubble_sort_order
              const prevSortOrder = existingPrev
                ? durableBubbleSortOrder(existingPrev)
                : typeof activeSortOrder === "number" && Number.isFinite(activeSortOrder) && activeSortOrder > 0
                  ? activeSortOrder
                  : 0
              const prevCreatedAt = existingPrev?.createdAt ?? active.iterations[0]?.llm?.started_at ?? event.created_at
              const prevCommMessageId = typeof (active as Record<string, unknown>).communication_message_id === "string"
                ? ((active as Record<string, unknown>).communication_message_id as string)
                : (existingPrev?.backendMessageId ?? event.message_id)
              ;(finalized as Record<string, unknown>).bubble_id = prevBubbleId
              ;(finalized as Record<string, unknown>).chat_bubble_sort_order = prevSortOrder
              const finalizedBubble: ChatBubbleMessageDto = {
                bubble_id: prevBubbleId,
                scene_id: sceneId,
                agent_instance_id: agentInstanceId,
                task_id: (event.metadata.task_id as string) ?? null,
                conversation_id: (event.metadata.conversation_id as string) ?? null,
                role: "agent",
                status: finalized.process_status,
                text: executionProcessText(finalized),
                text_format: "plain_text",
                channel: "tool",
                client_message_id: null,
                backend_message_id: prevCommMessageId,
                pending_message_id: null,
                interaction_options: [],
                interaction_state: "none",
                selected_option_id: null,
                sort_order: prevSortOrder,
                created_at: prevCreatedAt,
                updated_at: event.created_at,
                metadata: finalized as unknown as Record<string, unknown>,
              }
              useChatStore.getState().appendProjectedMessage(sceneId, agentInstanceId, chatBubbleToMessage(finalizedBubble))
              chatEventRouter.routeChatBubble(sceneId, agentInstanceId, rootAgentInstanceId, finalizedBubble, tier)
              if (this.bubblePersistenceSink) {
                this.bubblePersistenceSink(sceneId, {
                  bubble_id: prevBubbleId,
                  agent_instance_id: agentInstanceId,
                  task_id: finalizedBubble.task_id,
                  conversation_id: finalizedBubble.conversation_id,
                  role: "agent",
                  status: finalized.process_status,
                  text: finalizedBubble.text,
                  text_format: "plain_text",
                  channel: "tool",
                  backend_message_id: prevCommMessageId,
                  metadata: finalized as unknown as Record<string, unknown>,
                }, event.created_at, "execution process bubble", prevCommMessageId)
              }
            }
            this.activeExecutionMetadataByScope.delete(scopeId)
            active = undefined
          }
        }
        const activeBubbleId = (active as Record<string, unknown> | undefined)?.bubble_id
        const canonicalMessages = useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]?.messages ?? []
        const canUseActiveIdentity = Boolean(active && typeof activeBubbleId === "string" && activeBubbleId)
        const previousExecutionMessage = canUseActiveIdentity ? null : performanceMonitor.measureSync("chat.execution.lookup", {
          event_type: event.type,
        }, () => findExecutionProcessMessageForEvent(canonicalMessages, event))
        const hasExistingExecutionBubble = canUseActiveIdentity || Boolean(previousExecutionMessage)
        chatTimelineDebug("coordinator.execution_match", { sceneId, scopeId, agentInstanceId, seq: event.seq, eventType: event.type, eventCount: executionEvents.length, hasActiveAggregation: Boolean(active), hasHistoricalBubble: Boolean(previousExecutionMessage), historicalBubbleId: previousExecutionMessage?.id ?? "", canonicalMessageCount: canonicalMessages.length })
        const seed = active
          ?? (previousExecutionMessage ? normalizeExecutionProcessMetadata(previousExecutionMessage.content.metadata) : normalizeExecutionProcessMetadata({}))
        let reduced = seed
        for (const executionEvent of executionEvents) {
          reduced = performanceMonitor.measureSync("chat.execution.reduce", {
            event_type: executionEvent.type, has_active_aggregation: Boolean(active),
          }, () => reduceExecutionProcessMetadata(reduced, executionEvent))
        }
        if (previousExecutionMessage) {
          const previousMetadata = previousExecutionMessage.content.metadata ?? {}
          const previousRound = previousMetadata.execution_round
          if (typeof previousRound === "number" && previousRound > 0 && reduced.execution_round === undefined) {
            reduced.execution_round = previousRound
          }
          ;(reduced as Record<string, unknown>).bubble_id = previousExecutionMessage.id
        } else if (canUseActiveIdentity) {
          ;(reduced as Record<string, unknown>).bubble_id = activeBubbleId
        } else if (!(reduced as Record<string, unknown>).bubble_id) {
          const previousTimeline = [...canonicalMessages].reverse().find((message) =>
            isExecutionProcessMessage(message) || message.content.metadata?.bubble_kind === "task_boundary",
          )
          reduced.execution_round = reduced.execution_round ?? nextExecutionRound(previousTimeline)
        }

        const status = executionProcessStatus(reduced)
        reduced.process_status = status
        reduced.communication_message_id = lastEvent.message_id
        reduced.communication_seq = lastEvent.seq
        reduced.updated_at = lastEvent.created_at
        reduced.agent_instance_id = agentInstanceId

        const bubbleId = (reduced as Record<string, unknown>).bubble_id as string | undefined
          ?? `execution-process-${event.message_id}`
        ;(reduced as Record<string, unknown>).bubble_id = bubbleId
        const reducedSortOrder = (reduced as Record<string, unknown>).chat_bubble_sort_order
        const durableSortOrder = previousExecutionMessage
          ? durableBubbleSortOrder(previousExecutionMessage)
          : typeof reducedSortOrder === "number" && Number.isFinite(reducedSortOrder) && reducedSortOrder > 0
            ? reducedSortOrder
            : 0
        // event.seq orders communication events, not ChatBubble rows. Keep existing durable order;
        // a brand-new live bubble stays at the local tail until its ACK supplies server order.
        ;(reduced as Record<string, unknown>).chat_bubble_sort_order = durableSortOrder
        this.activeExecutionMetadataByScope.set(scopeId, reduced)
        performanceMonitor.observe("stream", "chat.execution.projection_group_size", executionEvents.length, undefined, "count")

        const execBubble: ChatBubbleMessageDto = {
          bubble_id: bubbleId,
          scene_id: sceneId,
          agent_instance_id: agentInstanceId,
          task_id: (lastEvent.metadata.task_id as string) ?? null,
          conversation_id: (lastEvent.metadata.conversation_id as string) ?? null,
          role: "agent",
          status,
          text: executionProcessText(reduced),
          text_format: "plain_text",
          channel: "tool",
          client_message_id: null,
          backend_message_id: lastEvent.message_id,
          pending_message_id: null,
          interaction_options: [],
          interaction_state: "none",
          selected_option_id: null,
          sort_order: durableSortOrder,
          created_at: lastEvent.created_at,
          updated_at: lastEvent.created_at,
          metadata: reduced as unknown as Record<string, unknown>,
        }

        performanceMonitor.measureSync("chat.execution.project", undefined, () => {
          useChatStore.getState().appendProjectedMessage(sceneId, agentInstanceId, chatBubbleToMessage(execBubble))
          chatEventRouter.routeChatBubble(sceneId, agentInstanceId, rootAgentInstanceId, execBubble, tier)
        })
        chatTimelineDebug("coordinator.execution_bubble", { sceneId, scopeId, agentInstanceId, seq: lastEvent.seq, eventType: lastEvent.type, eventCount: executionEvents.length, bubbleId, status, executionRound: (reduced as Record<string, unknown>).execution_round ?? null, iterationCount: reduced.iterations.length })
        if (event.type === "tool.call.completed") {
          const userVisibleMessage = buildUserVisibleToolConversationMessage(event,
            useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]?.messages ?? [],
          )
          if (userVisibleMessage) {
            useChatStore.getState().appendProjectedMessage(sceneId, agentInstanceId, userVisibleMessage)
            chatEventRouter.routeUserVisibleToolResult(sceneId, agentInstanceId, rootAgentInstanceId, userVisibleMessage, tier)
            this.persistConversationMessage(sceneId, userVisibleMessage, event, "user-visible tool result bubble")
          }
        }

        if (this.bubblePersistenceSink) {
          const isTerminal = status === "completed" || status === "failed"
          const coalesceIntermediate = !isTerminal && hasExistingExecutionBubble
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
            backend_message_id: lastEvent.message_id,
            metadata: reduced as unknown as Record<string, unknown>,
          }, lastEvent.created_at, coalesceIntermediate || event.type === "llm.content.delta"
            ? "execution process delta" : "execution process bubble", lastEvent.message_id)
        }

        if (status === "completed" || status === "failed") {
          this.activeExecutionMetadataByScope.delete(scopeId)
        }
        this.scopeProjectionWatermarks.set(scopeId, {
          lastAppliedSceneSeq: Math.max(watermark.lastAppliedSceneSeq, lastEvent.seq),
          lastSortOrder: Math.max(watermark.lastSortOrder, durableSortOrder),
        })
        return true
      }

      if (event.type === "user.message.accepted") {
        this.activeExecutionMetadataByScope.delete(scopeId)
        const accepted = findAcceptedMessageForEvent(useChatStore.getState().scenes[sceneId], event, agentInstanceId)
        const message = buildAcceptedConversationMessage(event, accepted)
        if (!message) return false
        const acceptedPayload = event.payload as { pending_message_id?: string | null; client_message_id?: string | null }
        if (!accepted) {
          useChatStore.getState().appendProjectedMessage(sceneId, agentInstanceId, message)
        }
        chatEventRouter.routeAcceptedUserMessage(sceneId, agentInstanceId, rootAgentInstanceId, message, acceptedPayload.pending_message_id ?? undefined, acceptedPayload.client_message_id ?? undefined, tier)
        this.syncAnsweredInteraction(sceneId, agentInstanceId, message.content.metadata?.interaction_message_id, tier)
        this.syncConversationControls(sceneId, agentInstanceId, rootAgentInstanceId, tier)
        this.persistConversationMessage(sceneId, message, event, "accepted user bubble")
      } else if (event.type === "agent.assistant.message.received") {
        const message = buildAssistantConversationMessage(event)
        if (!message) return true
        useChatStore.getState().appendProjectedMessage(sceneId, agentInstanceId, message)
        chatEventRouter.routeConversationMessage(sceneId, agentInstanceId, rootAgentInstanceId, message, tier)
        this.persistConversationMessage(sceneId, message, event, "assistant bubble")
      } else if (event.type === "agent.lifecycle.message") {
        const message = buildLifecycleConversationMessage(event)
        if (!message) return true
        useChatStore.getState().appendProjectedMessage(sceneId, agentInstanceId, message)
        chatEventRouter.routeConversationMessage(sceneId, agentInstanceId, rootAgentInstanceId, message, tier)
        this.persistConversationMessage(sceneId, message, event, "lifecycle bubble")
      } else if (event.type === "agent.interaction.requested") {
        const projected = buildInteractionConversationMessage(event)
        if (!projected) return true
        const scene = useChatStore.getState().scenes[sceneId]
        const instance = scene?.agentInstances[agentInstanceId]
        const request = projected.pendingInteraction
        if (!scene || !instance || !request || event.metadata.agent_instance_id !== agentInstanceId
          || event.metadata.task_id !== instance.task_id || request.status_version !== instance.status_version
          || validStatus(instance)?.waiting_reason !== "user_input" || instance.interaction_id !== request.interaction_id) return true
        if (scene.agentRuntimeStates[scopeId]?.messages.some((item) => item.id === projected.message.id)) return true
        if (instance.activeInteraction) {
          this.alignInteractionCards(sceneId, agentInstanceId)
          return true
        }
        this.persistConversationMessage(sceneId, projected.message, event, "interaction bubble")
        useChatStore.getState().appendProjectedMessage(sceneId, agentInstanceId, projected.message)
        const ledger = useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]
        const message = ledger?.messages.find((item) => item.id === projected.message.id) ?? projected.message
        chatEventRouter.routeInteractionRequested(sceneId, agentInstanceId, rootAgentInstanceId, message, ledger?.pendingInteraction ?? null, tier)
      } else if (event.type === "agent.execution.interrupted") {
        this.activeExecutionMetadataByScope.delete(scopeId)
        const message = buildInterruptedConversationMessage(event)
        if (!message) return true
        useChatStore.getState().appendProjectedMessage(sceneId, agentInstanceId, message)
        chatEventRouter.routeConversationMessage(sceneId, agentInstanceId, rootAgentInstanceId, message, tier)
        this.persistConversationMessage(sceneId, message, event, "execution interrupted bubble")
      } else if (event.type === "tool.call.completed") {
        const message = buildUserVisibleToolConversationMessage(
          event,
          useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]?.messages ?? [],
        )
        if (message) {
          useChatStore.getState().appendProjectedMessage(sceneId, agentInstanceId, message)
          chatEventRouter.routeUserVisibleToolResult(sceneId, agentInstanceId, rootAgentInstanceId, message, tier)
        }
      } else if (event.type === "agent.focus.updated") {
        const eventPayload = event.payload as FocusUpdatedPayload | undefined
        const eventTaskId = (eventPayload?.task_id as string) || (event.metadata?.task_id as string) || null
        const activeInspectorTab = useInspectorUiStore.getState().getActiveTab(agentInstanceId)
        const scene = useChatStore.getState().scenes[sceneId]
        const currentSelectedAgentInstanceId = scene
          ? scene.selectedAgentInstanceId ?? scene.agentInstance?.instance_id ?? scene.rootAgentInstanceId
          : null

        const isCurrentlyViewingThisFocus =
          activeInspectorTab === "focus" && currentSelectedAgentInstanceId === agentInstanceId

        if (isCurrentlyViewingThisFocus) {
          // 当前处于问题列表 Tab 且正看着这个 Agent：防抖 150ms 重新拉取快照
          const timerKey = `${sceneId}:${eventTaskId ?? ""}:${agentInstanceId}`
          const existingTimer = this.focusDebounceTimers.get(timerKey)
          if (existingTimer) {
            clearTimeout(existingTimer)
          }
          this.focusDebounceTimers.set(
            timerKey,
            setTimeout(() => {
              this.focusDebounceTimers.delete(timerKey)
              const latestScene = useChatStore.getState().scenes[sceneId]
              const selected = latestScene?.selectedAgentInstanceId ?? latestScene?.agentInstance?.instance_id ?? latestScene?.rootAgentInstanceId
              const viewing = useInspectorUiStore.getState().getActiveTab(agentInstanceId) === "focus" && selected === agentInstanceId
              void queryClient.invalidateQueries({
                queryKey: focusContextKeys.detail(eventTaskId, agentInstanceId),
                refetchType: viewing ? "active" : "none",
              })
            }, 150),
          )
        } else {
          // 未在当前视野中（在 Timeline 或看着其他 Agent）：仅标记失效，坚决不发网络请求，坚决不加任何小圆点
          void queryClient.invalidateQueries({
            queryKey: focusContextKeys.detail(eventTaskId, agentInstanceId),
            refetchType: "none",
          })
        }
      } else {
        this.scopeProjectionWatermarks.set(scopeId, {
          lastAppliedSceneSeq: Math.max(watermark.lastAppliedSceneSeq, event.seq),
          lastSortOrder: watermark.lastSortOrder,
        })
        return true
      }
      this.scopeProjectionWatermarks.set(scopeId, {
        lastAppliedSceneSeq: Math.max(watermark.lastAppliedSceneSeq, event.seq),
        lastSortOrder: watermark.lastSortOrder,
      })
    } catch (error) {
      console.error("[chatEventCoordinator] project live event failed; keeping watermark retryable", {
        sceneId,
        scopeId,
        seq: event.seq,
        error,
      })
      return false
    }
    this.scopeProjectionWatermarks.set(scopeId, {
      lastAppliedSceneSeq: Math.max(watermark.lastAppliedSceneSeq, event.seq),
      lastSortOrder: watermark.lastSortOrder,
    })
    return true
  }
}

export const chatEventCoordinator = new ChatEventCoordinator()
