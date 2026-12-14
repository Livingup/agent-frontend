import { create } from "zustand"
import { performanceMonitor } from "@/shared/performance/performanceMonitor"

import type {
  ChatMessage,
  PendingInteraction,
  QueuedUserMessage,
} from "@/features/chat/model/chatTypes"
import {
  type SceneCacheTier,
  compareDurableBubbleBaselineOrder,
  durableBubbleSortOrder,
  mergeHydratedMessages,
  reconcileQueuedUserMessages,
} from "@/features/chat/model/chatStore"
import {
  buildConversationRenderableMessages,
  buildInteractionSuccessorMessages,
  conversationProjectionMessageAliases,
  conversationProjectionMessageIdentity,
  isConversationRenderableMessage,
} from "@/features/chat/model/conversationProjection"
import {
  buildInteractionProjection,
  visibleConversationWindow,
  type InteractionResolution,
} from "@/features/chat/model/agentUiProjection"
import {
  allocateConversationHistoryRevision,
  createDefaultConversationHistoryOrigin,
  type ConversationHistoryOrigin,
} from "@/features/chat/model/conversationHistory"
import { MAX_CONVERSATION_VISIBLE_MESSAGES } from "@/features/chat/runtime/runtimeConfig"

export const MAX_HOT_CONVERSATION_EXPANDED_HISTORY = 400

export type ConversationScopeUiState = {
  scopeId: string
  sceneId: string
  agentInstanceId: string
  messages: ChatMessage[]
  allVisibleMessages: ChatMessage[]
  visibleMessages: ChatMessage[]
  hiddenConversationMessageCount: number
  queuedUserMessages: QueuedUserMessage[]
  pendingInteraction: PendingInteraction | null
  interactionResolutionByIdentity: Record<string, InteractionResolution>
  interactionSelectedOptionIdByIdentity: Record<string, string>
  visibleIdentityKey: string
  historyOrigin: ConversationHistoryOrigin
  loadedHistoryCount: number
}

function conversationVisibleIdentityKey(messages: ChatMessage[]): string {
  if (messages.length === 0) return "empty"
  return messages.map(conversationProjectionMessageIdentity).join("|")
}

function messageQuotaForTier(tier: SceneCacheTier): number {
  if (tier === "cold") return 0
  if (tier === "warm") return 100
  return 200
}

/**
 * 裁剪消息并强制常驻未决交互（Pending Interaction Pinning）。
 * 仅保留左侧会话可渲染消息与未决交互消息，避免非会话气泡占用左侧保留配额。
 */
function trimRetainedMessages(messages: ChatMessage[], quota: number, pending: PendingInteraction | null): ChatMessage[] {
  const candidates = messages.filter(isConversationRenderableMessage)
  if (candidates.length <= quota) return candidates
  const tail = quota > 0 ? candidates.slice(-quota) : []
  if (!pending || tail.some((message) => message.id === pending.eventId)) return tail
  const card = candidates.find((message) => message.id === pending.eventId)
  return card ? [card, ...tail] : tail
}

function detectEvictedDurableMessages(
  previousMessages: ChatMessage[],
  nextRetainedMessages: ChatMessage[],
): boolean {
  if (previousMessages.length === 0) return false
  const nextAliases = new Set<string>()
  for (const msg of nextRetainedMessages) {
    for (const alias of conversationProjectionMessageAliases(msg)) {
      nextAliases.add(alias)
    }
  }

  for (const prev of previousMessages) {
    const so = durableBubbleSortOrder(prev)
    if (so > 0 && isConversationRenderableMessage(prev)) {
      const aliases = conversationProjectionMessageAliases(prev)
      if (!aliases.some((a) => nextAliases.has(a))) {
        return true
      }
    }
  }
  return false
}

function computeScopeDerivations(
  scopeId: string,
  sceneId: string,
  agentInstanceId: string,
  rawMessages: ChatMessage[],
  queuedUserMessages: QueuedUserMessage[],
  pendingInteraction: PendingInteraction | null,
  tier: SceneCacheTier = "hot",
  historyOrigin: ConversationHistoryOrigin,
  loadedHistoryCount = 0,
  previousMessages: ChatMessage[] = [],
): ConversationScopeUiState {
  const effectiveLoadedHistoryCount = tier === "hot" ? loadedHistoryCount : 0
  const baseQuota = messageQuotaForTier(tier)
  // 当为活跃 hot 状态时，为用户主动展开或实时追加的窗口提供配额保护；切走或降级时正常收拢
  const quota = tier === "hot"
    ? Math.max(baseQuota, baseQuota + effectiveLoadedHistoryCount)
    : baseQuota
  const retainedMessages = trimRetainedMessages(rawMessages, quota, pendingInteraction)
  const allVisibleMessages = buildConversationRenderableMessages(retainedMessages)
  const effectiveVisibleLimit = MAX_CONVERSATION_VISIBLE_MESSAGES + effectiveLoadedHistoryCount
  const visibleMessages = visibleConversationWindow(allVisibleMessages, effectiveVisibleLimit, pendingInteraction)
  const hiddenConversationMessageCount = allVisibleMessages.length - visibleMessages.length
  const interactionProjection = buildInteractionProjection(
    buildInteractionSuccessorMessages(retainedMessages), pendingInteraction,
  )

  let effectiveHistoryOrigin = historyOrigin
  if (detectEvictedDurableMessages(previousMessages, retainedMessages)) {
    const maxKnownDurableSortOrder = Math.max(
      0,
      ...previousMessages.map(durableBubbleSortOrder),
      ...rawMessages.map(durableBubbleSortOrder),
    )
    effectiveHistoryOrigin = {
      revision: allocateConversationHistoryRevision(),
      hydrationGeneration: historyOrigin.hydrationGeneration,
      beforeSortOrder: null,
      upperSortOrder: maxKnownDurableSortOrder > 0 ? maxKnownDurableSortOrder : null,
      knownEmpty: false,
    }
  }

  return {
    scopeId,
    sceneId,
    agentInstanceId,
    messages: retainedMessages,
    allVisibleMessages,
    visibleMessages,
    hiddenConversationMessageCount,
    queuedUserMessages: reconcileQueuedUserMessages(queuedUserMessages, rawMessages),
    pendingInteraction,
    interactionResolutionByIdentity: interactionProjection.resolutions,
    interactionSelectedOptionIdByIdentity: interactionProjection.selectedOptionIds,
    visibleIdentityKey: conversationVisibleIdentityKey(visibleMessages),
    historyOrigin: effectiveHistoryOrigin,
    loadedHistoryCount: effectiveLoadedHistoryCount,
  }
}

export type ConversationUiStore = {
  scopes: Record<string, ConversationScopeUiState>
  setScopeState: (scopeId: string, state: ConversationScopeUiState) => void
  ensureHistoryScope: (
    scopeId: string,
    sceneId: string,
    agentInstanceId: string,
    generation: number,
  ) => void
  recordHistoryOrigin: (
    scopeId: string,
    params: {
      generation: number
      rawCount: number
      minRawSortOrder: number | null
      maxRawSortOrder: number | null
      baselineConversationMessages: ChatMessage[]
    },
  ) => void
  invalidateHistoryOrigin: (scopeId: string, generation: number) => void
  expandHistoryWindow: (
    scopeId: string,
    count: number,
    expectedRevision: number,
  ) => boolean
  prependMessages: (
    scopeId: string,
    sceneId: string,
    agentInstanceId: string,
    olderMessages: ChatMessage[],
    expectedRevision: number,
    tier?: SceneCacheTier,
  ) => boolean
  hydrateScope: (
    scopeId: string,
    sceneId: string,
    agentInstanceId: string,
    messages: ChatMessage[],
    queuedUserMessages: QueuedUserMessage[],
    pendingInteraction: PendingInteraction | null,
    tier?: SceneCacheTier,
  ) => void
  appendMessages: (
    scopeId: string,
    sceneId: string,
    agentInstanceId: string,
    newMessages: ChatMessage[],
    tier?: SceneCacheTier,
  ) => void
  updatePendingInteraction: (
    scopeId: string,
    pendingInteraction: PendingInteraction | null,
  ) => void
  updateQueuedUserMessages: (
    scopeId: string,
    queuedUserMessages: QueuedUserMessage[],
    sceneId?: string,
    agentInstanceId?: string,
    tier?: SceneCacheTier,
  ) => void
  enqueueQueuedUserMessage: (
    scopeId: string,
    sceneId: string,
    agentInstanceId: string,
    queuedUserMessage: QueuedUserMessage,
    tier?: SceneCacheTier,
  ) => void
  removeQueuedUserMessage: (
    scopeId: string,
    pendingMessageId?: string,
    clientMessageId?: string,
    sceneId?: string,
    agentInstanceId?: string,
    tier?: SceneCacheTier,
  ) => void
  markQueuedUserMessageFailed: (
    scopeId: string,
    clientMessageId: string,
    errorMessage: string,
    sceneId?: string,
    agentInstanceId?: string,
    tier?: SceneCacheTier,
  ) => void
  clearScope: (scopeId: string) => void
  clearScene: (sceneId: string) => void
  clearAll: () => void
}

export const useConversationUiStore = create<ConversationUiStore>((set) => ({
  scopes: {},

  setScopeState: (scopeId, scopeState) =>
    set((state) => {
      const previous = state.scopes[scopeId]
      const evicted = detectEvictedDurableMessages(previous?.messages ?? [], scopeState.messages)
      const maxKnownSortOrder = Math.max(
        previous?.historyOrigin.upperSortOrder ?? 0,
        scopeState.historyOrigin.upperSortOrder ?? 0,
        ...((previous?.messages ?? []).map(durableBubbleSortOrder)),
        ...scopeState.messages.map(durableBubbleSortOrder),
      )
      const nextScope: ConversationScopeUiState = {
        ...scopeState,
        historyOrigin: {
          ...scopeState.historyOrigin,
          revision: allocateConversationHistoryRevision(),
          ...(evicted ? {
            beforeSortOrder: null,
            upperSortOrder: maxKnownSortOrder > 0 ? maxKnownSortOrder : null,
            knownEmpty: false,
          } : {}),
        },
      }
      return {
        scopes: {
          ...state.scopes,
          [scopeId]: nextScope,
        },
      }
    }),

  ensureHistoryScope: (scopeId, sceneId, agentInstanceId, generation) =>
    set((state) => {
      const existing = state.scopes[scopeId]
      if (existing && existing.sceneId === sceneId && existing.agentInstanceId === agentInstanceId) {
        return state
      }
      const initialOrigin = createDefaultConversationHistoryOrigin(generation)
      const newScope = computeScopeDerivations(
        scopeId,
        sceneId,
        agentInstanceId,
        [],
        [],
        null,
        "hot",
        initialOrigin,
        0,
        [],
      )
      return {
        scopes: {
          ...state.scopes,
          [scopeId]: newScope,
        },
      }
    }),

  recordHistoryOrigin: (scopeId, params) =>
    set((state) => {
      const existing = state.scopes[scopeId]
      if (!existing) return state
      const { generation, rawCount, minRawSortOrder, maxRawSortOrder, baselineConversationMessages } = params

      const maxKnownSortOrder = Math.max(
        maxRawSortOrder ?? 0,
        ...existing.messages.map(durableBubbleSortOrder),
      )
      const upperSortOrder = maxKnownSortOrder > 0 ? maxKnownSortOrder : null

      const currentAliases = new Set<string>()
      for (const msg of existing.messages) {
        for (const alias of conversationProjectionMessageAliases(msg)) {
          currentAliases.add(alias)
        }
      }

      let isBaselineEvicted = false
      for (const baselineMsg of baselineConversationMessages) {
        const aliases = conversationProjectionMessageAliases(baselineMsg)
        if (!aliases.some((a) => currentAliases.has(a))) {
          isBaselineEvicted = true
          break
        }
      }

      let beforeSortOrder: number | null = null
      let knownEmpty = false
      if (rawCount === 0) {
        knownEmpty = true
        beforeSortOrder = null
      } else if (isBaselineEvicted) {
        knownEmpty = false
        beforeSortOrder = null
      } else {
        knownEmpty = false
        beforeSortOrder = minRawSortOrder
      }

      const nextOrigin: ConversationHistoryOrigin = {
        revision: allocateConversationHistoryRevision(),
        hydrationGeneration: generation,
        beforeSortOrder,
        upperSortOrder,
        knownEmpty,
      }

      return {
        scopes: {
          ...state.scopes,
          [scopeId]: {
            ...existing,
            historyOrigin: nextOrigin,
          },
        },
      }
    }),

  invalidateHistoryOrigin: (scopeId, generation) =>
    set((state) => {
      const existing = state.scopes[scopeId]
      if (!existing) return state
      const maxKnownSortOrder = Math.max(
        0,
        ...existing.messages.map(durableBubbleSortOrder),
      )
      const nextOrigin: ConversationHistoryOrigin = {
        revision: allocateConversationHistoryRevision(),
        hydrationGeneration: generation,
        beforeSortOrder: null,
        upperSortOrder: maxKnownSortOrder > 0 ? maxKnownSortOrder : null,
        knownEmpty: false,
      }
      return {
        scopes: {
          ...state.scopes,
          [scopeId]: {
            ...existing,
            historyOrigin: nextOrigin,
          },
        },
      }
    }),

  expandHistoryWindow: (scopeId, count, expectedRevision) => {
    let succeeded = false
    set((state) => {
      const existing = state.scopes[scopeId]
      if (!existing || existing.historyOrigin.revision !== expectedRevision) {
        return state
      }
      const hiddenCount = existing.hiddenConversationMessageCount
      if (hiddenCount <= 0) return state
      const delta = Math.min(count, hiddenCount)
      if (delta <= 0) return state

      const nextLoadedHistoryCount = existing.loadedHistoryCount + delta
      const nextScope = computeScopeDerivations(
        scopeId,
        existing.sceneId,
        existing.agentInstanceId,
        existing.messages,
        existing.queuedUserMessages,
        existing.pendingInteraction,
        "hot",
        existing.historyOrigin,
        nextLoadedHistoryCount,
        existing.messages,
      )
      succeeded = true
      return {
        scopes: {
          ...state.scopes,
          [scopeId]: nextScope,
        },
      }
    })
    return succeeded
  },

  prependMessages: (scopeId, sceneId, agentInstanceId, olderMessages, expectedRevision, tier = "hot") => {
    let succeeded = false
    set((state) => {
      const existing = state.scopes[scopeId]
      if (
        !existing ||
        existing.sceneId !== sceneId ||
        existing.agentInstanceId !== agentInstanceId ||
        existing.historyOrigin.revision !== expectedRevision
      ) {
        return state
      }
      const currentMessages = existing.messages
      if (!olderMessages || olderMessages.length === 0) {
        succeeded = true
        return state
      }
      // 使用 baseline 模式合并去重，并严格保证按 sortOrder 升序排列
      const combinedMessages = mergeHydratedMessages([], [...currentMessages, ...olderMessages], "baseline")
      const previousRenderableCount = existing.allVisibleMessages.length
      const nextRenderableCount = buildConversationRenderableMessages(combinedMessages).length
      const newlyAddedCount = Math.max(0, nextRenderableCount - previousRenderableCount)
      const nextLoadedCount = existing.loadedHistoryCount + newlyAddedCount
      const nextScope = computeScopeDerivations(
        scopeId,
        sceneId,
        agentInstanceId,
        combinedMessages,
        existing.queuedUserMessages,
        existing.pendingInteraction,
        tier,
        existing.historyOrigin,
        nextLoadedCount,
        currentMessages,
      )
      succeeded = true
      return {
        scopes: {
          ...state.scopes,
          [scopeId]: nextScope,
        },
      }
    })
    return succeeded
  },

  hydrateScope: (scopeId, sceneId, agentInstanceId, messages, queuedUserMessages, pendingInteraction, tier = "hot") =>
    set((state) => {
      const existing = state.scopes[scopeId]
      const currentOrigin = existing?.historyOrigin ?? createDefaultConversationHistoryOrigin()
      const merged = mergeHydratedMessages(existing?.messages ?? [], messages, "baseline")
      const nextScope = computeScopeDerivations(
        scopeId,
        sceneId,
        agentInstanceId,
        merged,
        queuedUserMessages,
        pendingInteraction,
        tier,
        currentOrigin,
        existing?.loadedHistoryCount ?? 0,
        existing?.messages ?? [],
      )
      return {
        scopes: {
          ...state.scopes,
          [scopeId]: nextScope,
        },
      }
    }),

  appendMessages: (scopeId, sceneId, agentInstanceId, newMessages, tier = "hot") =>
    set((state) => performanceMonitor.measureSync("chat.conversation.append", {
      scope_id: scopeId, scene_id: sceneId, agent_instance_id: agentInstanceId, message_count: newMessages?.length ?? 0,
    }, () => {
      if (!newMessages || newMessages.length === 0) return state
      const existing = state.scopes[scopeId]
      const currentMessages = existing?.messages ?? []
      const combinedMessages = mergeHydratedMessages(currentMessages, newMessages, "incremental")
      const currentLoadedHistoryCount = existing?.loadedHistoryCount ?? 0
      let nextLoadedHistoryCount = currentLoadedHistoryCount
      if (existing && tier === "hot") {
        const previousRenderableCount = existing.allVisibleMessages.length
        const nextRenderableCount = buildConversationRenderableMessages(combinedMessages).length
        const appendedRenderableCount = Math.max(0, nextRenderableCount - previousRenderableCount)
        if (appendedRenderableCount > 0) {
          const targetVisibleCount = existing.visibleMessages.length + appendedRenderableCount
          const requiredLoadedHistoryCount = Math.max(
            0,
            targetVisibleCount - MAX_CONVERSATION_VISIBLE_MESSAGES,
          )
          nextLoadedHistoryCount = Math.max(
            currentLoadedHistoryCount,
            Math.min(MAX_HOT_CONVERSATION_EXPANDED_HISTORY, requiredLoadedHistoryCount),
          )
        }
      }
      const currentOrigin = existing?.historyOrigin ?? createDefaultConversationHistoryOrigin()
      const nextScope = computeScopeDerivations(
        scopeId,
        sceneId,
        agentInstanceId,
        combinedMessages,
        existing?.queuedUserMessages ?? [],
        existing?.pendingInteraction ?? null,
        tier,
        currentOrigin,
        nextLoadedHistoryCount,
        currentMessages,
      )
      return {
        scopes: {
          ...state.scopes,
          [scopeId]: nextScope,
        },
      }
    })),

  updatePendingInteraction: (scopeId, pendingInteraction) =>
    set((state) => {
      const existing = state.scopes[scopeId]
      if (!existing || existing.pendingInteraction === pendingInteraction) return state
      const projection = buildInteractionProjection(buildInteractionSuccessorMessages(existing.messages), pendingInteraction)
      const visibleMessages = visibleConversationWindow(existing.allVisibleMessages,
        MAX_CONVERSATION_VISIBLE_MESSAGES + existing.loadedHistoryCount, pendingInteraction)
      return {
        scopes: {
          ...state.scopes,
          [scopeId]: {
            ...existing,
            pendingInteraction,
            visibleMessages,
            hiddenConversationMessageCount: existing.allVisibleMessages.length - visibleMessages.length,
            visibleIdentityKey: conversationVisibleIdentityKey(visibleMessages),
            interactionResolutionByIdentity: projection.resolutions,
            interactionSelectedOptionIdByIdentity: projection.selectedOptionIds,
          },
        },
      }
    }),

  updateQueuedUserMessages: (scopeId, queuedUserMessages, sceneId, agentInstanceId, tier = "hot") =>
    set((state) => {
      const existing = state.scopes[scopeId]
      if (!existing && (!sceneId || !agentInstanceId)) return state
      const resolvedSceneId = existing?.sceneId ?? sceneId!
      const resolvedAgentInstanceId = existing?.agentInstanceId ?? agentInstanceId!
      const currentOrigin = existing?.historyOrigin ?? createDefaultConversationHistoryOrigin()
      const nextScope = computeScopeDerivations(
        scopeId,
        resolvedSceneId,
        resolvedAgentInstanceId,
        existing?.messages ?? [],
        queuedUserMessages,
        existing?.pendingInteraction ?? null,
        tier,
        currentOrigin,
        existing?.loadedHistoryCount ?? 0,
        existing?.messages ?? [],
      )
      return { scopes: { ...state.scopes, [scopeId]: nextScope } }
    }),

  enqueueQueuedUserMessage: (scopeId, sceneId, agentInstanceId, queuedUserMessage, tier = "hot") =>
    set((state) => {
      const existing = state.scopes[scopeId]
      const current = existing?.queuedUserMessages ?? []
      const matches = (message: QueuedUserMessage) =>
        message.pendingMessageId === queuedUserMessage.pendingMessageId
        || message.clientMessageId === queuedUserMessage.clientMessageId
      const nextQueued = current.some(matches)
        ? current.map((message) => matches(message)
          ? { ...message, ...queuedUserMessage, interactionSelection: queuedUserMessage.interactionSelection ?? message.interactionSelection }
          : message)
        : [...current, queuedUserMessage]
      const currentOrigin = existing?.historyOrigin ?? createDefaultConversationHistoryOrigin()
      const nextScope = computeScopeDerivations(
        scopeId,
        sceneId,
        agentInstanceId,
        existing?.messages ?? [],
        nextQueued,
        existing?.pendingInteraction ?? null,
        tier,
        currentOrigin,
        existing?.loadedHistoryCount ?? 0,
        existing?.messages ?? [],
      )
      return { scopes: { ...state.scopes, [scopeId]: nextScope } }
    }),

  removeQueuedUserMessage: (scopeId, pendingMessageId, clientMessageId, sceneId, agentInstanceId, tier = "hot") =>
    set((state) => {
      const existing = state.scopes[scopeId]
      if (!existing && (!sceneId || !agentInstanceId)) return state
      const resolvedSceneId = existing?.sceneId ?? sceneId!
      const resolvedAgentInstanceId = existing?.agentInstanceId ?? agentInstanceId!
      const currentQueued = existing?.queuedUserMessages ?? []
      const nextQueued = currentQueued.filter((message) =>
        !((pendingMessageId && message.pendingMessageId === pendingMessageId)
          || (clientMessageId && message.clientMessageId === clientMessageId)),
      )
      if (existing && nextQueued.length === currentQueued.length) return state
      const currentOrigin = existing?.historyOrigin ?? createDefaultConversationHistoryOrigin()
      const nextScope = computeScopeDerivations(
        scopeId,
        resolvedSceneId,
        resolvedAgentInstanceId,
        existing?.messages ?? [],
        nextQueued,
        existing?.pendingInteraction ?? null,
        tier,
        currentOrigin,
        existing?.loadedHistoryCount ?? 0,
        existing?.messages ?? [],
      )
      return { scopes: { ...state.scopes, [scopeId]: nextScope } }
    }),

  markQueuedUserMessageFailed: (scopeId, clientMessageId, errorMessage, sceneId, agentInstanceId, tier = "hot") =>
    set((state) => {
      const existing = state.scopes[scopeId]
      if (!existing && (!sceneId || !agentInstanceId)) return state
      const resolvedSceneId = existing?.sceneId ?? sceneId!
      const resolvedAgentInstanceId = existing?.agentInstanceId ?? agentInstanceId!
      const currentQueued = existing?.queuedUserMessages ?? []
      const nextQueued = currentQueued.map((message) =>
        message.clientMessageId === clientMessageId ? { ...message, status: "failed" as const, errorMessage } : message,
      )
      const currentOrigin = existing?.historyOrigin ?? createDefaultConversationHistoryOrigin()
      const nextScope = computeScopeDerivations(
        scopeId,
        resolvedSceneId,
        resolvedAgentInstanceId,
        existing?.messages ?? [],
        nextQueued,
        existing?.pendingInteraction ?? null,
        tier,
        currentOrigin,
        existing?.loadedHistoryCount ?? 0,
        existing?.messages ?? [],
      )
      return { scopes: { ...state.scopes, [scopeId]: nextScope } }
    }),

  clearScope: (scopeId) =>
    set((state) => {
      if (!state.scopes[scopeId]) return state
      const { [scopeId]: _removed, ...rest } = state.scopes
      return { scopes: rest }
    }),

  clearScene: (sceneId) =>
    set((state) => {
      let changed = false
      const nextScopes: Record<string, ConversationScopeUiState> = {}
      for (const [scopeId, scope] of Object.entries(state.scopes)) {
        if (scope.sceneId === sceneId) {
          changed = true
        } else {
          nextScopes[scopeId] = scope
        }
      }
      return changed ? { scopes: nextScopes } : state
    }),

  clearAll: () => set({ scopes: {} }),
}))
