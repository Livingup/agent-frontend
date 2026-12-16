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
import {
  useChatStore,
  chatBubbleToMessage,
  markAgentScopesHydrationFailed,
  type AgentScopedChatBubbleHydration,
  type SceneCacheTier,
  durableBubbleSortOrder,
  mergeHydratedMessages,
} from "@/features/chat/model/chatStore"
import type {
  AgentRuntimeInstance,
  BubbleChanges,
  BubbleCheckpoint,
  ChatBubbleMessageDto,
  SceneInventory,
} from "@/features/chat/api/agentRuntimeApi"
import type { UserMessageAttachment } from "@/features/chat/api/fileResourceApi"
import type {
  ChatMessage,
  InteractionSelection,
} from "@/features/chat/model/chatTypes"
import { chatEventRouter } from "@/features/chat/runtime/chatEventRouter"
import { isConversationRenderableMessage } from "@/features/chat/model/conversationProjection"
import { conversationMessageToBubble, conversationEventOwner } from "@/features/chat/runtime/conversationEventProjector"
import { isTaskBoundaryEvent } from "@/features/chat/runtime/executionProcess"
import { queryClient } from "@/shared/api/queryClient"
import { useInspectorUiStore } from "@/features/chat/model/inspectorUiStore"
import { useConversationUiStore } from "@/features/chat/model/conversationUiStore"
import { useTimelineUiStore } from "@/features/chat/model/timelineUiStore"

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

type ChangeReader = (sceneId: string, after: BubbleCheckpoint | null, signal: AbortSignal) =>
  Promise<BubbleChanges & { runtimeBootId: string | null }>

type ChangeSession = {
  controller: AbortController
  current: () => boolean
  read: ChangeReader
  acceptBoot: (boot: string | null) => boolean
  reset: (reattach: boolean) => void
  ready: boolean
  running?: Promise<void>
  again: boolean
}

class ChatEventCoordinator {
  private changeSessions = new Map<string, ChangeSession>()
  private checkpoints = new Map<string, BubbleCheckpoint>()
  private deletions = new Map<string, Set<string>>()

  private cancelChanges(sceneId: string): void {
    const session = this.changeSessions.get(sceneId)
    this.changeSessions.delete(sceneId)
    session?.controller.abort()
  }

  public async pinBubbleChanges(
    sceneId: string, read: ChangeReader, acceptBoot: ChangeSession["acceptBoot"], reset: ChangeSession["reset"],
  ): Promise<AbortSignal> {
    this.cancelChanges(sceneId)
    let generation = this.getSceneTransportGeneration(sceneId)
    const controller = new AbortController()
    const current = () => !controller.signal.aborted && generation !== undefined
      && this.getSceneTransportGeneration(sceneId) === generation
      && useChatStore.getState().scenes[sceneId]?.streamId === generation.streamId
    const session: ChangeSession = { controller, current, read, acceptBoot, reset, ready: false, again: false }
    this.changeSessions.set(sceneId, session)
    const page = await read(sceneId, null, controller.signal)
    if (!current() || !acceptBoot(page.runtimeBootId) || !current()) throw new Error("Stale bubble checkpoint")
    const previous = this.checkpoints.get(sceneId)
    if (previous && (previous.storage_id !== page.storage_id || BigInt(previous.cursor) > BigInt(page.cursor))) {
      this.discardTransportBuffers(sceneId, generation)
      generation = this.getSceneTransportGeneration(sceneId)
      this.forgetBubbleHistory(sceneId)
      reset(false)
      if (!current()) throw new Error("Stale bubble checkpoint")
    }
    if (!this.checkpoints.has(sceneId)) {
      this.checkpoints.set(sceneId, { storage_id: page.storage_id, cursor: page.cursor })
    }
    return controller.signal
  }

  public reconcileBubbles(sceneId: string, baselineFinished = false): Promise<void> {
    const session = this.changeSessions.get(sceneId)
    if (!session?.current()) return Promise.resolve()
    if (baselineFinished) session.ready = true
    if (!session.ready) return Promise.resolve()
    if (session.running) {
      session.again = true
      return session.running
    }
    const drain = async () => {
      do {
        session.again = false
        const after = this.checkpoints.get(sceneId)
        if (!after) return
        const page = await session.read(sceneId, after, session.controller.signal)
        if (!session.current() || !session.acceptBoot(page.runtimeBootId) || !session.current()) return
        if (page.reset) {
          this.resetSceneTransportGeneration(sceneId)
          this.forgetBubbleHistory(sceneId)
          session.reset(true)
          return
        }
        const scene = useChatStore.getState().scenes[sceneId]
        const grouped = new Map<string, ChatBubbleMessageDto[]>()
        for (const bubble of page.messages) {
          const owner = bubble.agent_instance_id
          if (!owner || bubble.scene_id !== sceneId) throw new Error("Invalid change owner")
          const items = grouped.get(owner) ?? []
          items.push(bubble)
          grouped.set(owner, items)
        }
        for (const { agent_instance_id: owner, bubble_id: id } of page.deleted) {
          this.removeBubble(sceneId, owner, id)
        }
        for (const [agentInstanceId, bubbles] of grouped) {
          this.dispatchIncrementalBubbles(sceneId, [{ agentInstanceId, bubbles }], scene.rootAgentInstanceId)
          if (!session.current()) return
        }
        if (!session.current()) return
        this.checkpoints.set(sceneId, { storage_id: page.storage_id, cursor: page.cursor })
        if (page.has_more) session.again = true
      } while (session.again && session.current())
    }
    session.running = drain().catch(() => {
      if (session.current()) console.warn("[chat] durable bubble reconciliation deferred")
    }).finally(() => { session.running = undefined })
    return session.running
  }

  private forgetBubbleHistory(sceneId: string): void {
    clearMarkdownRenderCacheScope(sceneId)
    this.deletions.delete(sceneId)
    this.checkpoints.delete(sceneId)
    const scene = useChatStore.getState().scenes[sceneId]
    if (!scene) return
    for (const ledger of Object.values(scene.agentRuntimeStates)) {
      this.removeStoredMessages(sceneId, ledger.agentInstanceId, null)
    }
    useConversationUiStore.getState().clearScene(sceneId)
    useTimelineUiStore.getState().clearScene(sceneId)
  }

  public removeBubble(sceneId: string, owner: string, id: string): void {
    const scene = useChatStore.getState().scenes[sceneId]
    if (!scene || !owner || !id) return
    const deleted = this.deletions.get(sceneId) ?? new Set<string>()
    deleted.add(id)
    this.deletions.set(sceneId, deleted)
    this.removeStoredMessages(sceneId, owner, id)
    const scope = chatAgentRuntimeScopeId(sceneId, owner, scene.rootAgentInstanceId)
    const tier = ownerTier(sceneId, owner)
    // Invalidate pending older-history requests even when the deleted row is outside the window.
    chatEventRouter.invalidateConversationHistoryOrigin(scope, this.getHydrationGeneration(scope))
    const left = useConversationUiStore.getState().scopes[scope]
    if (left?.messages.some((m) => m.id === id)) {
      useConversationUiStore.getState().hydrateScope(scope, sceneId, owner, left.messages.filter((m) => m.id !== id),
        left.queuedUserMessages, left.pendingInteraction, tier)
    }
    const right = useTimelineUiStore.getState().scopes[scope]
    if (right) {
      const blocks = right.allBlocks.filter((b) => (b.kind === "execution" ? b.sourceMessageId : b.messageId) !== id)
      if (blocks.length !== right.allBlocks.length) {
        useTimelineUiStore.getState().hydrateBlocks(scope, sceneId, owner, blocks, tier)
      }
    }
  }

  private removeStoredMessages(sceneId: string, owner: string, id: string | null): void {
    useChatStore.getState().removeDurableBubbles(sceneId, owner, id)
  }

  private withoutDeleted(sceneId: string, batch: AgentScopedChatBubbleHydration): AgentScopedChatBubbleHydration {
    const deleted = this.deletions.get(sceneId)
    return deleted ? { ...batch, bubbles: batch.bubbles.filter((b) => !deleted.has(b.bubble_id)) } : batch
  }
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
          const bubble = await sink.lookup(sceneId, owner, card.bubble_id)
          if (!current() || this.inventorySink !== sink || this.isScopeHydrating(scope)) return
          const row = useChatStore.getState().scenes[sceneId]?.agentInstances[owner]
          const latest = "kind" in card ? row?.resolution : row?.activeInteraction
          if (latest?.bubble_id !== card.bubble_id || latest.interaction_id !== card.interaction_id
            || latest.status_version !== card.status_version || latest.task_id !== card.task_id) return
          if (!bubble || bubble.scene_id !== sceneId || bubble.agent_instance_id !== owner || bubble.bubble_id !== card.bubble_id
            || (bubble.task_id && bubble.task_id !== card.task_id) || !Array.isArray(bubble.interaction_options)
            || (bubble.role !== "agent" && bubble.role !== "assistant")
            || (bubble.metadata?.interaction_id && bubble.metadata.interaction_id !== card.interaction_id)) return
          this.dispatchIncrementalBubbles(sceneId, [{ agentInstanceId: owner, bubbles: [bubble] }], scene.rootAgentInstanceId)
        }
        void align().catch(() => {
          if (current()) console.warn("[chat] interaction lookup unavailable")
        })
      }
    }
  }

  public setSceneTransportGeneration(sceneId: string, generation: { streamId?: string; bootId?: string }): void {
    this.cancelChanges(sceneId)
    this.inventorySink?.cancel(sceneId)
    const previous = this.sceneTransportGenerations.get(sceneId)
    this.sceneTransportGenerations.set(sceneId, { ...previous, ...generation })
  }

  public resetSceneTransportGeneration(sceneId: string, generation: { streamId?: string; bootId?: string } = {}): void {
    this.cancelChanges(sceneId)
    this.discardTransportBuffers(sceneId, generation)
  }

  private discardTransportBuffers(sceneId: string, generation: { streamId?: string; bootId?: string } = {}): void {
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
    }
    this.sceneTransportGenerations.set(sceneId, { ...generation })
  }

  public getSceneTransportGeneration(sceneId: string): { streamId?: string; bootId?: string } | undefined {
    return this.sceneTransportGenerations.get(sceneId)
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
    this.cancelChanges(sceneId)
    this.checkpoints.delete(sceneId)
    this.deletions.delete(sceneId)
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
    }
    this.sceneDeferredEvents.delete(sceneId)
    for (const [key, timer] of this.focusDebounceTimers) {
      if (!key.startsWith(`${sceneId}:`)) continue
      clearTimeout(timer)
      this.focusDebounceTimers.delete(key)
    }
  }

  public clearAll(options: { keepBindings?: boolean } = {}): void {
    for (const sceneId of this.changeSessions.keys()) this.cancelChanges(sceneId)
    this.checkpoints.clear()
    this.deletions.clear()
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
    this.heldUsage.clear()
    if (!options.keepBindings) {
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
    for (const incoming of batches) {
      const batch = this.withoutDeleted(sceneId, incoming)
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
        maxSortOrder = Math.max(maxSortOrder, maxRawSortOrder ?? 0)
        const before = useChatStore.getState().scenes[sceneId]?.agentRuntimeStates[scopeId]?.messages ?? []
        const local = before.filter((message) => durableBubbleSortOrder(message) === 0
          && message.role === "user" && message.status === "sending")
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
        const buffered = this.scopeHydrationBuffers.get(scopeId)
        const floor = buffered?.length ? buffered[0].seq - 1 : Number.MAX_SAFE_INTEGER
        const streamSeq = Math.max(this.getScopeWatermark(scopeId).lastAppliedSceneSeq,
          Math.min(floor, snapshotWatermark?.maxSeq ?? 0))
        this.scopeProjectionWatermarks.set(scopeId, {
          lastAppliedSceneSeq: streamSeq,
          lastSortOrder: Math.max(maxSortOrder, this.getScopeWatermark(scopeId).lastSortOrder),
        })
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
    const bubbles = selected.map((message) => conversationMessageToBubble(sceneId, message))
    if (!baseline && selected.length < batch.bubbles.length) {
      // Expanded conversation history has a separate quota. Only forward exact
      // retained identities, never use a change page to expand the visible window.
      const left = useConversationUiStore.getState().scopes[scopeId]
      if (left) {
        const routed = new Set(selected.map((message) => message.id))
        const extra = batch.bubbles.filter((bubble) => !routed.has(bubble.bubble_id)
          && bubble.sort_order > 0 && isConversationRenderableMessage(chatBubbleToMessage(bubble)))
        if (extra.length) {
          const retained = new Set(left.messages.map((message) => message.id))
          const updates = extra.filter((bubble) => retained.has(bubble.bubble_id))
          // appendMessages applies the same stable-slot revision guard to these rows.
          bubbles.push(...updates)
          if (updates.length !== extra.length) {
            chatEventRouter.invalidateConversationHistoryOrigin(scopeId, this.getHydrationGeneration(scopeId))
          }
        }
      }
    }
    return { agentInstanceId: batch.agentInstanceId, bubbles }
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
    for (const incoming of batches) {
      const batch = this.withoutDeleted(sceneId, incoming)
      if (!batch.bubbles.length) continue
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
      if ((e.type.startsWith("agent.instance.") || e.type.startsWith("chat.bubble."))
          && (!generation?.streamId || e.stream_id !== generation.streamId || !Number.isSafeInteger(e.seq) || e.seq <= 0)) return false
      if (e.type.startsWith("chat.bubble.") && (!e.metadata?.agent_instance_id
          || e.metadata.agent_instance_id !== conversationEventOwner(e)
          || (e.actor_id && e.actor_id !== e.metadata.agent_instance_id))) return false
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
      const owner = conversationEventOwner(event)
      const scope = chatAgentRuntimeScopeId(sceneId, owner, rootAgentInstanceId)
      const watermark = this.getScopeWatermark(scope)
      const projected = !owner || event.seq <= watermark.lastAppliedSceneSeq
        || this.applyRuntimeUpdate(sceneId, owner, rootAgentInstanceId, event, tier)
      if (projected) {
        if (owner && event.seq > watermark.lastAppliedSceneSeq) {
          this.scopeProjectionWatermarks.set(scope, { ...this.getScopeWatermark(scope), lastAppliedSceneSeq: event.seq })
        }
        this.sceneAppliedCursors.set(sceneId, Math.max(this.getSceneAppliedCursor(sceneId), event.seq))
      }
      if (!projected) {
        chatTimelineDebug("coordinator.projection_failed", { sceneId, scopeId: chatAgentRuntimeScopeId(sceneId, conversationEventOwner(event), rootAgentInstanceId), seq: event.seq, eventType: event.type, retryReadyCount: readyEvents.length - index, deferredCount: deferredEvents.length })
        const retryEvents = Array.from(new Map(
          [...readyEvents.slice(index), ...deferredEvents].map((candidate) => [candidate.seq, candidate]),
        ).values()).sort((left, right) => left.seq - right.seq)
        if (fitsRetainedPayloads(retryEvents)) this.sceneDeferredEvents.set(sceneId, retryEvents)
        else this.recoverOverflow(sceneId)
        break
      }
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

  private applyCommittedBubble(
    sceneId: string, owner: string, root: string | null, event: AgentEvent, tier: SceneCacheTier,
  ): void {
    const bubble = (event.payload as { bubble?: ChatBubbleMessageDto } | null)?.bubble
    if (!bubble || bubble.scene_id !== sceneId || bubble.agent_instance_id !== owner
      || !bubble.bubble_id || event.metadata.bubble_id !== bubble.bubble_id
      || !Number.isSafeInteger(bubble.sort_order) || bubble.sort_order <= 0
      || typeof bubble.text !== "string" || !Array.isArray(bubble.interaction_options)) return
    if (event.metadata.scene_id !== sceneId || event.source !== "chat_bubble_projection"
      || (event.metadata.task_id && bubble.task_id !== event.metadata.task_id)) return
    this.dispatchIncrementalBubbles(sceneId, [{ agentInstanceId: owner, bubbles: [bubble] }], root, tier)
    if (bubble.interaction_state === "pending") this.alignInteractionCards(sceneId, owner)
  }

  private applyRuntimeUpdate(
    sceneId: string, owner: string, root: string | null, event: AgentEvent, tier?: SceneCacheTier,
  ): boolean {
    try {
      if (event.type === "chat.bubble.upserted") {
        this.applyCommittedBubble(sceneId, owner, root, event, ownerTier(sceneId, owner, tier))
      } else if (event.type === "chat.bubble.resync" && event.source === "chat_bubble_projection"
          && event.metadata.scene_id === sceneId) {
        const id = (event.payload as { bubble_id?: string })?.bubble_id
        const sink = this.inventorySink
        const current = this.captureInstanceRequest(sceneId, owner)
        if (sink && typeof id === "string" && id.trim() && current()) {
          void sink.lookup(sceneId, owner, id).then((bubble) => {
            if (!current() || this.inventorySink !== sink) return
            if (!bubble || bubble.scene_id !== sceneId || bubble.agent_instance_id !== owner
                || bubble.bubble_id !== id || !Number.isSafeInteger(bubble.sort_order) || bubble.sort_order <= 0
                || !Array.isArray(bubble.interaction_options) || typeof bubble.text !== "string") {
              markAgentScopesHydrationFailed(sceneId, [owner])
              return
            }
            this.dispatchIncrementalBubbles(sceneId, [{ agentInstanceId: owner, bubbles: [bubble] }], root)
          }).catch(() => {
            if (current() && this.inventorySink === sink) markAgentScopesHydrationFailed(sceneId, [owner])
          })
        }
      } else if (isTaskBoundaryEvent(event) || event.type === "agent.task.cancelled") {
        queryClient.removeQueries({ queryKey: focusContextKeys.all })
      } else if (event.type === "agent.focus.updated") {
        const agentInstanceId = owner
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
      }
      return true
    } catch (error) {
      console.error("[chat] Runtime snapshot failed", { sceneId, owner, seq: event.seq, error })
      return false
    }
  }
}

export const chatEventCoordinator = new ChatEventCoordinator()
