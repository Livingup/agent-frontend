import { create } from "zustand"
import { useShallow } from "zustand/react/shallow"

import type { AgentRuntimeInstance, ChatBubbleMessageDto, PendingAgentUserMessage } from "@/features/chat/api/agentRuntimeApi"
import type {
  AgentExecutionInterruptedPayload,
  AgentEvent,
  AskUserRequestedPayload,
  FrontendDebugElementSelectedPayload,
  LifecycleFrontendMessagePayload,
  LlmRequestCompletedPayload,
  LlmRequestFailedPayload,
  LlmRequestStartedPayload,
  TerminalDeletedPayload,
  TerminalOutputDeltaPayload,
  TerminalSessionCompletedPayload,
  TerminalSessionStartedPayload,
  TokenUsage,
  ToolCallCompletedPayload,
  ToolCallFailedPayload,
  ToolCallProgressPayload,
  ToolCallStartedPayload,
  UserMessageAcceptedPayload,
} from "@/features/chat/model/agentEvents"
import type { ChatMessage, ExecutionBlock, ExecutionIteration, InteractionSelection, LlmStage, PendingInteraction, QueuedUserMessage, TerminalSession, TimelineItem, ToolActivity } from "@/features/chat/model/chatTypes"

/** 每个 Agent 终端在前端最多保留和显示的输出行数，超出后丢弃最早历史。 */
const MAX_TERMINAL_VISIBLE_LINES_PER_TERMINAL = 1000
const WARM_SCENE_COUNT = 3
const COLD_AFTER_INACTIVE_MS = 2 * 60 * 60 * 1000
const MAX_HOT_MESSAGES = 200
const MAX_WARM_MESSAGES = 200
const MAX_COLD_MESSAGES = 30
const MAX_HOT_RAW_EVENTS = 300
const MAX_WARM_RAW_EVENTS = 120
const MAX_COLD_RAW_EVENTS = 30
const MAX_WARM_TERMINAL_LINES = 300
const MAX_COLD_TERMINAL_LINES = 50
const MAX_WARM_TIMELINE_ITEMS = 260
const MAX_COLD_TIMELINE_ITEMS = 50
const MAX_WARM_ACTIVITIES = 80
const MAX_COLD_ACTIVITIES = 20

export type SceneCacheTier = "hot" | "warm" | "cold"
export type SceneRestoreReason = "cold" | "heartbeat_expired" | "sse_gap" | "manual" | null

export type TokenUsageTotals = {
  input_tokens: number
  output_tokens: number
  total_tokens: number
  cached_tokens: number
  reasoning_tokens: number
  cache_creation_tokens: number
  rounds: number
}

const EMPTY_TOKEN_USAGE_TOTALS: TokenUsageTotals = {
  input_tokens: 0,
  output_tokens: 0,
  total_tokens: 0,
  cached_tokens: 0,
  reasoning_tokens: 0,
  cache_creation_tokens: 0,
  rounds: 0,
}

/**
 * 单个对话场景的状态切片。
 *
 * 每个 Tab 对应一个独立的 SceneSlice，同时在 chatStore 里以 sceneId 为键存放，
 * 从而支持多场景并行运行：Agent 运行实例、会话时间线、工具活动、终端会话、
 * SSE seq 进度、token 用量、上下文窗口上限等都不会互相污染。
 */
export type SceneSlice = {
  sceneId: string
  sceneName: string
  cacheTier: SceneCacheTier
  lastActivatedAt: number
  lastBackgroundAt: number | null
  lastHydratedAt: number | null
  isDirty: boolean
  isRestoring: boolean
  restoreReason: SceneRestoreReason
  messageCount: number
  retainedMessageCount: number
  taskId: string
  runStatus: string
  agentInstance: AgentRuntimeInstance | null
  rootAgentInstanceId: string | null
  timeline: TimelineItem[]
  messages: ChatMessage[]
  queuedUserMessages: QueuedUserMessage[]
  activities: ToolActivity[]
  terminalSessions: TerminalSession[]
  pendingInteraction: PendingInteraction | null
  composerDraft: string
  rawEvents: AgentEvent[]
  streamId: string | null
  lastSeq: number
  lastTokenUsage: TokenUsage | null
  tokenUsageTotals: TokenUsageTotals
  contextWindowMax: number | null
}

export type ChatStore = {
  scenes: Record<string, SceneSlice>
  activeSceneId: string | null
  openScene: (sceneId: string, sceneName: string) => void
  renameScene: (sceneId: string, sceneName: string) => void
  closeScene: (sceneId: string) => void
  setActiveScene: (sceneId: string | null) => void
  applySceneCachePolicy: () => void
  markSceneDirty: (sceneId: string, isDirty?: boolean) => void
  markSceneRestoring: (sceneId: string, isRestoring: boolean, reason?: SceneRestoreReason) => void
  resetScene: (sceneId: string) => void
  setAgentInstance: (sceneId: string, instance: AgentRuntimeInstance | null, options?: { syncRunStatus?: boolean }) => void
  setStreamId: (sceneId: string, streamId: string | null) => void
  setRootAgentInstanceId: (sceneId: string, rootAgentInstanceId: string | null) => void
  setComposerDraft: (sceneId: string, draft: string) => void
  appendUserMessage: (sceneId: string, text: string, clientMessageId: string, interactionSelection?: InteractionSelection) => void
  enqueueUserMessage: (sceneId: string, message: QueuedUserMessage, interactionSelection?: InteractionSelection) => void
  markQueuedUserMessageFailed: (sceneId: string, clientMessageId: string, errorMessage: string) => void
  appendAssistantMessage: (sceneId: string, text: string) => void
  appendEvent: (sceneId: string, event: AgentEvent) => void
  appendEvents: (sceneId: string, events: AgentEvent[]) => void
  hydrateScene: (sceneId: string, events: AgentEvent[]) => void
  hydrateSceneFromBubbles: (sceneId: string, bubbles: ChatBubbleMessageDto[]) => void
  hydrateTerminalSessions: (sceneId: string, sessions: TerminalSession[]) => void
  removeTerminalSessions: (sceneId: string, terminalId: string) => void
  restoreQueuedUserMessages: (sceneId: string, pendingMessages: PendingAgentUserMessage[], agentInstanceId?: string | null) => void
  clearAllScenes: () => void
}

function createEmptySceneSlice(sceneId: string, sceneName: string): SceneSlice {
  const now = Date.now()
  return {
    sceneId,
    sceneName,
    cacheTier: "hot",
    lastActivatedAt: now,
    lastBackgroundAt: null,
    lastHydratedAt: null,
    isDirty: false,
    isRestoring: false,
    restoreReason: null,
    messageCount: 0,
    retainedMessageCount: 0,
    taskId: "",
    runStatus: "created",
    agentInstance: null,
    rootAgentInstanceId: null,
    timeline: [],
    messages: [],
    queuedUserMessages: [],
    activities: [],
    terminalSessions: [],
    pendingInteraction: null,
    composerDraft: "",
    rawEvents: [],
    streamId: null,
    lastSeq: 0,
    lastTokenUsage: null,
    tokenUsageTotals: EMPTY_TOKEN_USAGE_TOTALS,
    contextWindowMax: null,
  }
}

export const useChatStore = create<ChatStore>((set) => ({
  scenes: {},
  activeSceneId: null,
  openScene: (sceneId, sceneName) =>
    set((state) => {
      const now = Date.now()
      const existing = state.scenes[sceneId]
      const slice = existing
        ? { ...existing, sceneName, cacheTier: "hot" as const, lastActivatedAt: now, lastBackgroundAt: null }
        : createEmptySceneSlice(sceneId, sceneName)
      return applyCachePolicyToState({
        scenes: { ...state.scenes, [sceneId]: slice },
        activeSceneId: sceneId,
      })
    }),
  renameScene: (sceneId, sceneName) =>
    set((state) => {
      const existing = state.scenes[sceneId]
      if (!existing) return state
      return { scenes: { ...state.scenes, [sceneId]: { ...existing, sceneName } } }
    }),
  closeScene: (sceneId) =>
    set((state) => {
      if (!state.scenes[sceneId]) return state
      const { [sceneId]: _removed, ...rest } = state.scenes
      const remainingIds = Object.keys(rest)
      const nextActive =
        state.activeSceneId === sceneId
          ? remainingIds.length > 0
            ? remainingIds[0]
            : null
          : state.activeSceneId
      const now = Date.now()
      const scenes = nextActive && rest[nextActive]
        ? {
            ...rest,
            [nextActive]: {
              ...rest[nextActive],
              cacheTier: "hot" as const,
              lastActivatedAt: now,
              lastBackgroundAt: null,
            },
          }
        : rest
      return applyCachePolicyToState({ scenes, activeSceneId: nextActive })
    }),
  setActiveScene: (sceneId) =>
    set((state) => {
      const now = Date.now()
      const scenes = Object.fromEntries(
        Object.entries(state.scenes).map(([id, slice]) => {
          if (id === sceneId) {
            return [id, { ...slice, cacheTier: "hot" as const, lastActivatedAt: now, lastBackgroundAt: null }]
          }
          if (id === state.activeSceneId) {
            return [id, { ...slice, lastActivatedAt: now, lastBackgroundAt: now }]
          }
          return [id, slice]
        }),
      )
      return applyCachePolicyToState({ scenes, activeSceneId: sceneId })
    }),
  applySceneCachePolicy: () => set((state) => applyCachePolicyToState(state)),
  markSceneDirty: (sceneId, isDirty = true) =>
    set((state) => patchSlice(state, sceneId, (slice) => ({ ...slice, isDirty }))),
  markSceneRestoring: (sceneId, isRestoring, reason = null) =>
    set((state) =>
      patchSlice(state, sceneId, (slice) => ({
        ...slice,
        isRestoring,
        restoreReason: isRestoring ? reason : null,
      })),
    ),
  resetScene: (sceneId) =>
    set((state) => {
      const existing = state.scenes[sceneId]
      if (!existing) return state
      const reset = createEmptySceneSlice(sceneId, existing.sceneName)
      return {
        scenes: {
          ...state.scenes,
          [sceneId]: {
            ...reset,
            cacheTier: existing.cacheTier,
            lastActivatedAt: existing.lastActivatedAt,
            lastBackgroundAt: existing.lastBackgroundAt,
          },
        },
      }
    }),
  setAgentInstance: (sceneId, instance, options) =>
    set((state) =>
      patchSlice(state, sceneId, (slice) => {
        const syncRunStatus = options?.syncRunStatus ?? true
        const contextUsage = instance?.context_usage
        const snapshotUsedTokens = typeof contextUsage?.context_window_used_tokens === "number"
          ? Math.max(0, Math.round(contextUsage.context_window_used_tokens))
          : 0
        const snapshotTokenUsage = contextUsage?.token_usage ?? (
          contextUsage
            ? {
                input_tokens: snapshotUsedTokens,
                output_tokens: 0,
                total_tokens: snapshotUsedTokens,
                cached_tokens: 0,
              }
            : null
        )
        const snapshotContextWindow = typeof contextUsage?.context_window_max === "number" && contextUsage.context_window_max > 0
          ? contextUsage.context_window_max
          : null
        return {
          ...slice,
          taskId: instance?.task_id ?? slice.taskId,
          runStatus: syncRunStatus ? instance?.status ?? "created" : slice.runStatus,
          agentInstance: instance,
          rootAgentInstanceId: instance?.instance_id ?? null,
          lastTokenUsage: contextUsage ? snapshotTokenUsage : slice.lastTokenUsage,
          contextWindowMax: contextUsage ? snapshotContextWindow : slice.contextWindowMax,
        }
      }),
    ),
  setStreamId: (sceneId, streamId) =>
    set((state) => patchSlice(state, sceneId, (slice) => ({ ...slice, streamId }))),
  setRootAgentInstanceId: (sceneId, rootAgentInstanceId) =>
    set((state) => patchSlice(state, sceneId, (slice) => ({ ...slice, rootAgentInstanceId }))),
  setComposerDraft: (sceneId, draft) =>
    set((state) => patchSlice(state, sceneId, (slice) => ({ ...slice, composerDraft: draft }))),
  appendUserMessage: (sceneId, text, clientMessageId, interactionSelection) =>
    set((state) =>
      patchSlice(state, sceneId, (slice) => {
        if (slice.messages.some((message) => message.clientMessageId === clientMessageId)) {
          return touchSceneActivity(finalizeUserSubmission(slice, interactionSelection))
        }
        const appended = appendMessage(slice, {
          id: `user-${clientMessageId}`,
          role: "user",
          createdAt: new Date().toISOString(),
          status: "sending",
          content: { text, text_format: "markdown", channel: "web" },
          clientMessageId,
          agentInstanceId: slice.rootAgentInstanceId ?? undefined,
        })
        return touchSceneActivity(finalizeUserSubmission(appended, interactionSelection))
      }),
    ),
  enqueueUserMessage: (sceneId, message, interactionSelection) =>
    set((state) =>
      patchSlice(state, sceneId, (slice) => {
        const alreadyAccepted = slice.messages.some((existing) => existing.clientMessageId === message.clientMessageId)
        if (alreadyAccepted) {
          return touchSceneActivity(finalizeUserSubmission(slice, interactionSelection))
        }
        const duplicated = slice.queuedUserMessages.some(
          (queued) =>
            queued.pendingMessageId === message.pendingMessageId ||
            queued.clientMessageId === message.clientMessageId,
        )
        const queuedUserMessages = duplicated
          ? slice.queuedUserMessages
          : [...slice.queuedUserMessages, message]
        return touchSceneActivity(finalizeUserSubmission({ ...slice, queuedUserMessages }, interactionSelection))
      }),
    ),
  markQueuedUserMessageFailed: (sceneId, clientMessageId, errorMessage) =>
    set((state) =>
      patchSlice(state, sceneId, (slice) => ({
        ...slice,
        queuedUserMessages: slice.queuedUserMessages.map((message) =>
          message.clientMessageId === clientMessageId
            ? { ...message, status: "failed", errorMessage }
            : message,
        ),
      })),
    ),
  appendAssistantMessage: (sceneId, text) =>
    set((state) =>
      patchSlice(state, sceneId, (slice) =>
        touchSceneActivity(appendMessage(slice, {
          id: `assistant-${crypto.randomUUID()}`,
          role: "assistant",
          createdAt: new Date().toISOString(),
          status: "completed",
          content: { text, text_format: "markdown", channel: "web" },
        })),
      ),
    ),
  appendEvent: (sceneId, event) =>
    set((state) => patchSlice(state, sceneId, (slice) => touchSceneActivity(normalizeSceneSlice(reduceAgentEvent(slice, event))))),
  appendEvents: (sceneId, events) => {
    if (events.length === 0) return
    set((state) => patchSlice(state, sceneId, (slice) => touchSceneActivity(normalizeSceneSlice(reduceAgentEvents(slice, events)))))
  },
  hydrateScene: (sceneId, events) =>
    set((state) => {
      const existing = state.scenes[sceneId]
      if (!existing) return state
      // 仅保留与 attach 结果绑定的「身份字段」：sceneName、agentInstance、streamId 等；
      // 其它运行态字段（timeline/messages/activities/terminalSessions/lastSeq/totals…）
      // 全部按空切片重置，再逐条 replay 历史事件。
      const reset: SceneSlice = {
        ...createEmptySceneSlice(sceneId, existing.sceneName),
        cacheTier: existing.cacheTier,
        lastActivatedAt: existing.lastActivatedAt,
        lastBackgroundAt: existing.lastBackgroundAt,
        taskId: existing.taskId,
        agentInstance: existing.agentInstance,
        rootAgentInstanceId: existing.rootAgentInstanceId,
        streamId: existing.streamId,
      }
      const replayed = events.reduce<SceneSlice>(
        (slice, event) => reduceAgentEvent(slice, event),
        reset,
      )
      return { scenes: { ...state.scenes, [sceneId]: normalizeSceneSlice(replayed) } }
    }),
  hydrateSceneFromBubbles: (sceneId, bubbles) =>
    set((state) => {
      const existing = state.scenes[sceneId]
      if (!existing) return state
      const hydratedMessages = bubbles.map(chatBubbleToMessage)
      const messages = mergeHydratedMessages(existing.messages, hydratedMessages)
      const timeline = mergeHydratedMessagesIntoTimeline(existing.timeline, messages)
      const pendingInteraction = restorePendingInteractionFromMessages(messages)
      const hydrated: SceneSlice = {
        ...existing,
        lastHydratedAt: Date.now(),
        isDirty: false,
        isRestoring: false,
        restoreReason: null,
        messageCount: Math.max(existing.messageCount, messages.length),
        retainedMessageCount: messages.length,
        taskId: existing.taskId,
        runStatus: pendingInteraction ? "paused" : existing.runStatus,
        agentInstance: existing.agentInstance,
        rootAgentInstanceId: existing.rootAgentInstanceId,
        streamId: existing.streamId,
        messages,
        timeline,
        queuedUserMessages: existing.queuedUserMessages,
        pendingInteraction,
      }
      return { scenes: { ...state.scenes, [sceneId]: normalizeSceneSlice(hydrated) } }
    }),
  hydrateTerminalSessions: (sceneId, sessions) =>
    set((state) =>
      patchSlice(state, sceneId, (slice) => ({
        ...slice,
        terminalSessions: compactTerminalSessions(sessions, terminalLineLimitForTier(slice.cacheTier)),
      })),
    ),
  removeTerminalSessions: (sceneId, terminalId) =>
    set((state) => patchSlice(state, sceneId, (slice) => removeTerminalSessionsById(slice, terminalId))),
  restoreQueuedUserMessages: (sceneId, pendingMessages, agentInstanceId) =>
    set((state) =>
      patchSlice(state, sceneId, (slice) => {
        const queuedUserMessages = pendingMessages
          .filter((message) => !slice.messages.some((accepted) => accepted.clientMessageId === (message.client_message_id ?? message.message_id)))
          .map<QueuedUserMessage>((message) => ({
            id: message.message_id,
            pendingMessageId: message.message_id,
            clientMessageId: message.client_message_id ?? message.message_id,
            text: message.user_text,
            createdAt: message.received_at,
            status: "queued",
            agentInstanceId: agentInstanceId ?? slice.rootAgentInstanceId ?? undefined,
          }))
        return { ...slice, queuedUserMessages }
      }),
    ),
  clearAllScenes: () => set(() => ({ scenes: {}, activeSceneId: null })),
}))

function patchSlice(
  state: ChatStore,
  sceneId: string,
  updater: (slice: SceneSlice) => SceneSlice,
): Partial<ChatStore> | ChatStore {
  const existing = state.scenes[sceneId]
  if (!existing) return state
  return { scenes: { ...state.scenes, [sceneId]: updater(existing) } }
}

function touchSceneActivity(slice: SceneSlice): SceneSlice {
  return { ...slice, lastActivatedAt: Date.now() }
}

function applyCachePolicyToState(state: Pick<ChatStore, "scenes" | "activeSceneId">): Pick<ChatStore, "scenes" | "activeSceneId"> {
  const now = Date.now()
  const entries = Object.entries(state.scenes)
  const warmSceneIds = new Set(
    entries
      .filter(([sceneId]) => sceneId !== state.activeSceneId)
      .sort(([, left], [, right]) => right.lastActivatedAt - left.lastActivatedAt)
      .filter(([, slice]) => now - slice.lastActivatedAt < COLD_AFTER_INACTIVE_MS)
      .slice(0, WARM_SCENE_COUNT)
      .map(([sceneId]) => sceneId),
  )
  const scenes = Object.fromEntries(
    entries.map(([sceneId, slice]) => {
      const cacheTier: SceneCacheTier = sceneId === state.activeSceneId
        ? "hot"
        : warmSceneIds.has(sceneId)
          ? "warm"
          : "cold"
      return [
        sceneId,
        normalizeSceneSlice({
          ...slice,
          cacheTier,
          lastBackgroundAt: cacheTier === "hot" ? null : slice.lastBackgroundAt ?? slice.lastActivatedAt,
        }),
      ]
    }),
  )
  return { scenes, activeSceneId: state.activeSceneId }
}

function normalizeSceneSlice(slice: SceneSlice): SceneSlice {
  const messages = trimMessagesForTier(slice.messages, slice.cacheTier, slice.pendingInteraction)
  const timeline = trimTimelineForTier(slice.timeline, messages, slice.cacheTier)
  const terminalSessions = compactTerminalSessions(slice.terminalSessions, terminalLineLimitForTier(slice.cacheTier))
  const messageCount = Math.max(slice.messageCount, slice.messages.length, messages.length)
  return {
    ...slice,
    messages,
    timeline,
    terminalSessions,
    activities: trimByTier(slice.activities, activityLimitForTier(slice.cacheTier)),
    rawEvents: trimTailByTier(slice.rawEvents, rawEventLimitForTier(slice.cacheTier)),
    messageCount,
    retainedMessageCount: messages.length,
  }
}

function messageLimitForTier(tier: SceneCacheTier): number {
  if (tier === "cold") return MAX_COLD_MESSAGES
  if (tier === "warm") return MAX_WARM_MESSAGES
  return MAX_HOT_MESSAGES
}

function rawEventLimitForTier(tier: SceneCacheTier): number {
  if (tier === "cold") return MAX_COLD_RAW_EVENTS
  if (tier === "warm") return MAX_WARM_RAW_EVENTS
  return MAX_HOT_RAW_EVENTS
}

function terminalLineLimitForTier(tier: SceneCacheTier): number {
  if (tier === "cold") return MAX_COLD_TERMINAL_LINES
  if (tier === "warm") return MAX_WARM_TERMINAL_LINES
  return MAX_TERMINAL_VISIBLE_LINES_PER_TERMINAL
}

function timelineLimitForTier(tier: SceneCacheTier): number | null {
  if (tier === "cold") return MAX_COLD_TIMELINE_ITEMS
  if (tier === "warm") return MAX_WARM_TIMELINE_ITEMS
  return null
}

function activityLimitForTier(tier: SceneCacheTier): number | null {
  if (tier === "cold") return MAX_COLD_ACTIVITIES
  if (tier === "warm") return MAX_WARM_ACTIVITIES
  return null
}

function trimMessagesForTier(messages: ChatMessage[], tier: SceneCacheTier, pendingInteraction: PendingInteraction | null): ChatMessage[] {
  const limit = messageLimitForTier(tier)
  if (messages.length <= limit) return messages
  const retained = messages.slice(-limit)
  if (!pendingInteraction) return retained
  if (retained.some((message) => message.id === pendingInteraction.eventId)) return retained
  const pendingMessage = messages.find((message) => message.id === pendingInteraction.eventId)
  return pendingMessage ? [pendingMessage, ...retained] : retained
}

function trimTimelineForTier(timeline: TimelineItem[], messages: ChatMessage[], tier: SceneCacheTier): TimelineItem[] {
  const limit = timelineLimitForTier(tier)
  if (!limit || timeline.length <= limit) return syncTimelineMessages(timeline, messages)
  return syncTimelineMessages(timeline, messages).slice(-limit)
}

function syncTimelineMessages(timeline: TimelineItem[], messages: ChatMessage[]): TimelineItem[] {
  const messageById = new Map(messages.map((message) => [message.id, message]))
  const consumedMessageIds = new Set<string>()
  const synced: TimelineItem[] = []
  for (const item of timeline) {
    if (item.kind !== "message") {
      synced.push(item)
      continue
    }
    const message = messageById.get(item.message.id)
    if (message) {
      synced.push({ id: message.id, kind: "message", message })
      consumedMessageIds.add(message.id)
    }
  }
  for (const message of messages) {
    if (consumedMessageIds.has(message.id)) continue
    synced.push({ id: message.id, kind: "message", message })
  }
  return synced
}

function trimByTier<T>(items: T[], limit: number | null): T[] {
  if (!limit || items.length <= limit) return items
  return items.slice(0, limit)
}

function trimTailByTier<T>(items: T[], limit: number): T[] {
  if (items.length <= limit) return items
  return items.slice(-limit)
}

/** 选中当前活动场景的切片，未选中时返回 null。 */
export const selectActiveSlice = (state: ChatStore): SceneSlice | null =>
  state.activeSceneId ? state.scenes[state.activeSceneId] ?? null : null

/** 读取所有已打开场景的切片列表（未排序、以插入顺序为准）。 */
export const selectOpenedScenes = (state: ChatStore): SceneSlice[] =>
  Object.values(state.scenes)

/** Hook 版：返回已打开的场景列表并采用 shallow 比较避免不必要重渲染。 */
export const useOpenedScenes = (): SceneSlice[] =>
  useChatStore(useShallow(selectOpenedScenes))

function reduceAgentEvent(state: SceneSlice, event: AgentEvent): SceneSlice {
  if (event.seq <= state.lastSeq) return state
  const rawEvents = [...state.rawEvents, compactRawEvent(event)].slice(-300)
  const baseState = { ...state, rawEvents, lastSeq: event.seq, streamId: event.stream_id }
  const metadataAgentInstanceId = (event.metadata as Record<string, unknown>).agent_instance_id
  const eventAgentInstanceId =
    typeof metadataAgentInstanceId === "string" && metadataAgentInstanceId.length > 0
      ? metadataAgentInstanceId
      : state.rootAgentInstanceId ?? undefined

  if (event.metadata.task_id && event.metadata.task_id !== state.taskId) {
    baseState.taskId = event.metadata.task_id
  }

  if (event.type === "agent.task.started") {
    return { ...baseState, runStatus: "running" }
  }

  if (event.type === "agent.task.paused") {
    return completeAllExecutionBlocks({ ...baseState, runStatus: "paused" }, "completed", event.created_at)
  }

  if (event.type === "agent.task.completed") {
    return completeAllExecutionBlocks({ ...baseState, runStatus: "completed" }, "completed", event.created_at)
  }

  if (event.type === "agent.task.failed") {
    return completeAllExecutionBlocks({ ...baseState, runStatus: "failed" }, "failed", event.created_at)
  }

  if (event.type === "agent.task.cancelled") {
    return completeAllExecutionBlocks({ ...baseState, runStatus: "cancelled" }, "failed", event.created_at)
  }

  if (event.type === "agent.execution.interrupted") {
    const payload = event.payload as AgentExecutionInterruptedPayload
    const interruptedAgentInstanceId = payload.agent_instance_id || eventAgentInstanceId
    return closeAgentExecutionBlock(
      {
        ...baseState,
        runStatus: "ready",
      },
      interruptedAgentInstanceId,
      event.created_at,
      "failed",
    )
  }

  if (event.type === "user.message.accepted") {
    const payload = event.payload as UserMessageAcceptedPayload
    return confirmUserMessage(baseState, payload, event)
  }

  if (event.type === "agent.lifecycle.message") {
    const payload = event.payload as LifecycleFrontendMessagePayload
    const message: ChatMessage = {
      id: event.message_id,
      role: "assistant",
      createdAt: event.created_at,
      status: payload.loop_control.decision === "fail" ? "failed" : "completed",
      content: payload.frontend_message,
      agentInstanceId: eventAgentInstanceId,
    }
    return appendMessage(closeAgentExecutionBlock(baseState, eventAgentInstanceId, event.created_at), message)
  }

  if (event.type === "agent.interaction.requested") {
    const payload = event.payload as AskUserRequestedPayload
    const pendingInteraction = { ...payload, eventId: event.message_id }
    const message: ChatMessage = {
      id: event.message_id,
      role: "assistant",
      createdAt: event.created_at,
      status: "completed",
      content: {
        text: payload.question.text,
        text_format: payload.question.text_format,
        channel: "web",
      },
      interactionOptions: payload.options,
      agentInstanceId: eventAgentInstanceId,
    }
    return { ...appendMessage(closeAgentExecutionBlock(baseState, eventAgentInstanceId, event.created_at), message), pendingInteraction, runStatus: "paused" }
  }

  if (event.type === "llm.request.started") {
    return updateCurrentIteration(baseState, eventAgentInstanceId, (iteration) => ({
      ...iteration,
      llm: {
        status: "waiting",
        label: "等待 LLM 回复...",
        modelAlias: (event.payload as LlmRequestStartedPayload).model_alias,
        startedAt: event.created_at,
      },
    }), "waiting_llm")
  }

  if (event.type === "llm.request.attempt.started") {
    return updateCurrentIteration(baseState, eventAgentInstanceId, (iteration) => {
      if (iteration.llm?.status === "completed" || iteration.llm?.status === "failed") {
        return iteration
      }
      return {
        ...iteration,
        llm: iteration.llm
          ? { ...iteration.llm, status: "thinking", label: "思考中..." }
          : { status: "thinking", label: "思考中...", startedAt: event.created_at },
      }
    }, "thinking")
  }

  if (event.type === "llm.thinking.received") {
    return updateCurrentIteration(baseState, eventAgentInstanceId, (iteration) => {
      if (iteration.llm?.status === "completed" || iteration.llm?.status === "failed") {
        return iteration
      }
      return {
        ...iteration,
        llm: iteration.llm
          ? { ...iteration.llm, status: "thinking", label: "思考中..." }
          : { status: "thinking", label: "思考中...", startedAt: event.created_at },
      }
    }, "thinking")
  }

  if (event.type === "llm.request.completed") {
    const payload = event.payload as LlmRequestCompletedPayload
    const usage = payload.token_usage ?? null
    const nextTotals = usage ? accumulateTokenUsage(baseState.tokenUsageTotals, usage) : baseState.tokenUsageTotals
    const nextContextWindow = typeof payload.context_window_max === "number" && payload.context_window_max > 0
      ? payload.context_window_max
      : baseState.contextWindowMax
    const stateWithUsage: SceneSlice = {
      ...baseState,
      lastTokenUsage: usage,
      tokenUsageTotals: nextTotals,
      contextWindowMax: nextContextWindow,
    }
    return updateCurrentIteration(stateWithUsage, eventAgentInstanceId, (iteration) => ({
      ...iteration,
      llm: {
        ...(iteration.llm ?? { label: "思考完成" }),
        status: "completed",
        label: "思考完成",
        completedAt: event.created_at,
        durationMs: payload.duration_ms,
        toolUseCount: payload.tool_use_part_count,
        modelAlias: payload.model_alias,
        tokenUsage: usage ?? undefined,
        contextWindowMax: typeof payload.context_window_max === "number" ? payload.context_window_max : undefined,
      },
    }), payload.tool_use_part_count > 0 ? "tool_running" : "completed")
  }

  if (event.type === "llm.request.failed") {
    const payload = event.payload as LlmRequestFailedPayload
    return updateCurrentIteration(baseState, eventAgentInstanceId, (iteration) => ({
      ...iteration,
      llm: {
        ...(iteration.llm ?? { label: "LLM 请求失败" }),
        status: "failed",
        label: "LLM 请求失败",
        completedAt: event.created_at,
        errorMessage: payload.error_message,
      },
    }), "failed")
  }

  if (event.type === "tool.call.started") {
    const payload = event.payload as ToolCallStartedPayload
    const activity: ToolActivity = {
      id: event.message_id,
      toolCallId: payload.tool_call_id,
      toolName: payload.tool_name,
      title: payload.title ?? payload.tool_name,
      status: "running",
      startedAt: event.created_at,
      argumentsPreview: payload.arguments_preview,
      terminalSessionId: payload.terminal_session_id,
      agentInstanceId: eventAgentInstanceId,
    }
    return appendToolActivity(baseState, activity, eventAgentInstanceId)
  }

  if (event.type === "tool.call.progress") {
    const payload = event.payload as ToolCallProgressPayload
    return updateToolActivity(baseState, payload.tool_call_id, { title: payload.message })
  }

  if (event.type === "tool.call.completed") {
    const payload = event.payload as ToolCallCompletedPayload
    return updateToolActivity(baseState, payload.tool_call_id, {
      status: payload.success ? "completed" : "failed",
      completedAt: event.created_at,
      durationMs: payload.duration_ms,
      resultPreview: payload.result_preview,
      errorMessage: payload.error_message ?? undefined,
    })
  }

  if (event.type === "tool.call.failed") {
    const payload = event.payload as ToolCallFailedPayload
    return updateToolActivity(baseState, payload.tool_call_id, {
      status: "failed",
      completedAt: event.created_at,
      durationMs: payload.duration_ms,
      errorMessage: payload.error_message,
    })
  }

  if (event.type === "terminal.session.started") {
    const payload = event.payload as TerminalSessionStartedPayload
    const session: TerminalSession = {
      id: payload.terminal_session_id,
      terminalId: payload.terminal_id,
      commandVisible: true,
      toolCallId: payload.tool_call_id,
      commandLine: payload.command_line,
      cwd: payload.cwd,
      shell: payload.shell,
      status: "running",
      output: [],
      agentInstanceId: eventAgentInstanceId,
    }
    return { ...baseState, terminalSessions: compactTerminalSessions([session, ...state.terminalSessions], terminalLineLimitForTier(state.cacheTier)) }
  }

  if (event.type === "terminal.output.delta") {
    return reduceTerminalOutputDeltaEvents(state, [event], true)
  }

  if (event.type === "terminal.session.completed") {
    const payload = event.payload as TerminalSessionCompletedPayload
    return {
      ...baseState,
      terminalSessions: compactTerminalSessions(
        state.terminalSessions.map((session) =>
          session.id === payload.terminal_session_id
            ? { ...session, status: payload.exit_code === 0 ? "completed" : "failed", exitCode: payload.exit_code }
            : session,
        ),
        terminalLineLimitForTier(state.cacheTier),
      ),
    }
  }

  if (event.type === "terminal.deleted") {
    const payload = event.payload as TerminalDeletedPayload
    return removeTerminalSessionsById(baseState, payload.terminal_id)
  }

  if (event.type === "frontend.debug.element.selected") {
    const payload = event.payload as FrontendDebugElementSelectedPayload
    return {
      ...baseState,
      composerDraft: formatFrontendDebugElementDraft(payload),
    }
  }

  return baseState
}

function reduceAgentEvents(state: SceneSlice, events: AgentEvent[]): SceneSlice {
  let current = state
  let hasUncompactedTerminalOutput = false
  let pendingTerminalOutputEvents: AgentEvent[] = []

  const flushPendingTerminalOutputEvents = () => {
    if (pendingTerminalOutputEvents.length === 0) return
    const previous = current
    current = reduceTerminalOutputDeltaEvents(current, pendingTerminalOutputEvents, false)
    if (current !== previous) hasUncompactedTerminalOutput = true
    pendingTerminalOutputEvents = []
  }

  for (const event of events) {
    if (event.type === "terminal.output.delta") {
      pendingTerminalOutputEvents.push(event)
      continue
    }

    flushPendingTerminalOutputEvents()
    current = reduceAgentEvent(current, event)
    if (event.type === "terminal.session.started" || event.type === "terminal.session.completed") {
      hasUncompactedTerminalOutput = false
    }
  }

  flushPendingTerminalOutputEvents()
  if (hasUncompactedTerminalOutput) {
    return { ...current, terminalSessions: compactTerminalSessions(current.terminalSessions, terminalLineLimitForTier(current.cacheTier)) }
  }
  return current
}

function reduceTerminalOutputDeltaEvents(state: SceneSlice, events: AgentEvent[], compact: boolean): SceneSlice {
  const acceptedEvents = events.filter((event) => event.seq > state.lastSeq)
  if (acceptedEvents.length === 0) return state

  let taskId = state.taskId
  for (const event of acceptedEvents) {
    if (event.metadata.task_id && event.metadata.task_id !== taskId) {
      taskId = event.metadata.task_id
    }
  }

  const rawEvents = [...state.rawEvents, ...acceptedEvents.map(compactRawEvent)].slice(-300)
  const lastEvent = acceptedEvents[acceptedEvents.length - 1]
  const baseState = { ...state, rawEvents, lastSeq: lastEvent.seq, streamId: lastEvent.stream_id, taskId }
  const outputBySessionId = new Map<string, TerminalOutputDeltaPayload[]>()

  for (const event of acceptedEvents) {
    const payload = event.payload as TerminalOutputDeltaPayload
    const output = outputBySessionId.get(payload.terminal_session_id) ?? []
    output.push(payload)
    outputBySessionId.set(payload.terminal_session_id, output)
  }

  const terminalSessions = state.terminalSessions.map((session) =>
    outputBySessionId.has(session.id)
      ? { ...session, output: [...session.output, ...(outputBySessionId.get(session.id) ?? [])] }
      : session,
  )
  return {
    ...baseState,
    terminalSessions: compact ? compactTerminalSessions(terminalSessions, terminalLineLimitForTier(state.cacheTier)) : terminalSessions,
  }
}

function removeTerminalSessionsById(state: SceneSlice, terminalId: string): SceneSlice {
  const terminalSessions = state.terminalSessions.filter((session) => (session.terminalId ?? session.id) !== terminalId)
  if (terminalSessions.length === state.terminalSessions.length) return state
  return { ...state, terminalSessions }
}

function compactRawEvent(event: AgentEvent): AgentEvent {
  if (event.type !== "terminal.output.delta") return event
  const payload = event.payload as TerminalOutputDeltaPayload
  return { ...event, payload: { ...payload, chunk: "" } }
}

function formatFrontendDebugElementDraft(payload: FrontendDebugElementSelectedPayload): string {
  const element = payload.element ?? {}
  const rect = element.bounding_rect
  const attributes = element.attributes ? JSON.stringify(element.attributes, null, 2) : "{}"
  const outerHtml = element.outer_html?.trim() || ""
  const text = element.text?.trim() || ""
  const lines = [
    "我选择了一个前端页面元素，请基于这个元素上下文继续分析或修改：",
    "",
    `- 调试会话：${payload.session_name || payload.session_id}`,
    `- 目标页面：${payload.target_url}`,
    `- 调试页面：${payload.debug_url}`,
    `- 实际页面：${element.page_url || "未知"}`,
    `- 文档标题：${element.document_title || "未知"}`,
    `- 元素标签：${element.tag_name || "未知"}`,
    `- CSS Selector：${element.selector || "未知"}`,
    `- XPath：${element.xpath || "未知"}`,
    `- 元素 ID：${element.id || "无"}`,
    `- 元素 class：${element.class_name || "无"}`,
    rect
      ? `- 元素位置：x=${rect.x ?? "?"}, y=${rect.y ?? "?"}, width=${rect.width ?? "?"}, height=${rect.height ?? "?"}`
      : "- 元素位置：未知",
    "",
    "元素文本：",
    "```text",
    text || "<empty>",
    "```",
    "",
    "元素属性：",
    "```json",
    attributes,
    "```",
    "",
    "元素 HTML：",
    "```html",
    outerHtml || "<empty>",
    "```",
  ]
  return lines.join("\n")
}

function compactTerminalSessions(sessions: TerminalSession[], maxVisibleLines: number = MAX_TERMINAL_VISIBLE_LINES_PER_TERMINAL): TerminalSession[] {
  const sessionsByTerminal = new Map<string, TerminalSession[]>()

  for (const session of sessions) {
    const terminalKey = terminalSessionKey(session)
    const terminalSessions = sessionsByTerminal.get(terminalKey) ?? []
    terminalSessions.push(session)
    sessionsByTerminal.set(terminalKey, terminalSessions)
  }

  const compactedBySessionId = new Map<string, TerminalSession>()

  for (const terminalSessions of sessionsByTerminal.values()) {
    let remainingLines = maxVisibleLines

    for (const session of terminalSessions) {
      if (remainingLines <= 0) break

      const outputLineCount = countOutputLines(session.output)
      const commandLineCount = session.commandVisible === false ? 0 : 1
      const sessionLineCount = commandLineCount + outputLineCount

      if (sessionLineCount <= remainingLines) {
        compactedBySessionId.set(session.id, session)
        remainingLines -= sessionLineCount
        continue
      }

      if (outputLineCount >= remainingLines) {
        compactedBySessionId.set(session.id, {
          ...session,
          commandVisible: false,
          output: trimOutputToLineLimit(session.output, remainingLines),
        })
        break
      }

      compactedBySessionId.set(session.id, {
        ...session,
        commandVisible: commandLineCount > 0 && remainingLines > outputLineCount,
      })
      break
    }
  }

  return sessions.filter((session) => compactedBySessionId.has(session.id)).map((session) => compactedBySessionId.get(session.id) ?? session)
}

function terminalSessionKey(session: TerminalSession): string {
  return session.terminalId ?? session.id
}

function countOutputLines(output: TerminalOutputDeltaPayload[]): number {
  if (output.length === 0) return 0
  return 1 + output.reduce((total, chunk) => total + countLineBreaks(chunk.chunk), 0)
}

function countLineBreaks(text: string): number {
  return text.match(/\r\n|\r|\n/g)?.length ?? 0
}

function trimOutputToLineLimit(output: TerminalOutputDeltaPayload[], maxLines: number): TerminalOutputDeltaPayload[] {
  if (maxLines <= 0 || output.length === 0) return []
  const outputLineCount = countOutputLines(output)
  if (outputLineCount <= maxLines) return output

  let linesToDrop = outputLineCount - maxLines
  const trimmed: TerminalOutputDeltaPayload[] = []

  for (const chunk of output) {
    let text = chunk.chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n")
    while (linesToDrop > 0 && text.length > 0) {
      const nextLineBreak = text.indexOf("\n")
      if (nextLineBreak < 0) {
        text = ""
        break
      }
      text = text.slice(nextLineBreak + 1)
      linesToDrop -= 1
    }
    if (linesToDrop <= 0 && text.length > 0) {
      trimmed.push({ ...chunk, chunk: text })
    }
  }

  if (trimmed.length === 0 && maxLines > 0) {
    return [{ ...output[output.length - 1], chunk: "" }]
  }
  return trimmed
}

function appendMessage(state: SceneSlice, message: ChatMessage): SceneSlice {
  const messages = [...state.messages, message]
  return {
    ...state,
    messages,
    timeline: [...state.timeline, { id: message.id, kind: "message", message }],
    messageCount: Math.max(state.messageCount, messages.length),
    retainedMessageCount: messages.length,
  }
}

function mergeHydratedMessages(existingMessages: ChatMessage[], hydratedMessages: ChatMessage[]): ChatMessage[] {
  const hydratedByIdentity = indexMessagesByIdentity(hydratedMessages)
  const consumedHydratedIds = new Set<string>()
  const messages: ChatMessage[] = []

  for (const existingMessage of existingMessages) {
    const hydratedMessage = findMessageByIdentity(existingMessage, hydratedByIdentity, consumedHydratedIds)
    if (hydratedMessage) {
      messages.push(hydratedMessage)
      consumedHydratedIds.add(hydratedMessage.id)
    } else {
      messages.push(existingMessage)
    }
  }

  for (const hydratedMessage of hydratedMessages) {
    if (consumedHydratedIds.has(hydratedMessage.id)) continue
    messages.push(hydratedMessage)
    consumedHydratedIds.add(hydratedMessage.id)
  }

  return messages
}

function mergeHydratedMessagesIntoTimeline(existingTimeline: TimelineItem[], messages: ChatMessage[]): TimelineItem[] {
  const messageByIdentity = indexMessagesByIdentity(messages)
  const consumedMessageIds = new Set<string>()
  const timeline = existingTimeline.map((item) => {
    if (item.kind !== "message") return item
    const message = findMessageByIdentity(item.message, messageByIdentity, consumedMessageIds)
    if (!message) return item
    consumedMessageIds.add(message.id)
    return { id: message.id, kind: "message" as const, message }
  })

  for (const message of messages) {
    if (consumedMessageIds.has(message.id)) continue
    timeline.push({ id: message.id, kind: "message", message })
    consumedMessageIds.add(message.id)
  }

  return timeline
}

function indexMessagesByIdentity(messages: ChatMessage[]): Map<string, ChatMessage> {
  const index = new Map<string, ChatMessage>()
  for (const message of messages) {
    for (const key of messageIdentityKeys(message)) {
      if (!index.has(key)) index.set(key, message)
    }
  }
  return index
}

function findMessageByIdentity(
  message: ChatMessage,
  index: Map<string, ChatMessage>,
  consumedIds: Set<string>,
): ChatMessage | null {
  for (const key of messageIdentityKeys(message)) {
    const candidate = index.get(key)
    if (candidate && !consumedIds.has(candidate.id)) return candidate
  }
  return null
}

function messageIdentityKeys(message: ChatMessage): string[] {
  const keys = [`id:${message.id}`]
  if (message.clientMessageId) keys.push(`client:${message.clientMessageId}`)
  if (message.backendMessageId) keys.push(`backend:${message.backendMessageId}`)
  return keys
}

function chatBubbleToMessage(bubble: ChatBubbleMessageDto): ChatMessage {
  return {
    id: bubble.bubble_id,
    role: bubble.role,
    createdAt: bubble.created_at,
    status: bubble.status,
    content: {
      text: bubble.text,
      text_format: bubble.text_format,
      channel: bubble.channel ?? "web",
      metadata: bubble.metadata,
    },
    clientMessageId: bubble.client_message_id ?? undefined,
    backendMessageId: bubble.backend_message_id ?? null,
    interactionOptions: bubble.interaction_options.length > 0
      ? bubble.interaction_options.map((option) => ({
        id: option.id,
        label: option.label,
        description: option.description ?? undefined,
      }))
      : undefined,
    selectedOptionId: bubble.selected_option_id ?? undefined,
    agentInstanceId: bubble.agent_instance_id ?? undefined,
  }
}

function restorePendingInteractionFromMessages(messages: ChatMessage[]): PendingInteraction | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.role === "user") return null
    if (!message.interactionOptions || message.interactionOptions.length === 0) continue
    if (message.selectedOptionId) return null
    const metadata = message.content.metadata ?? {}
    const interactionId = typeof metadata.interaction_id === "string" && metadata.interaction_id
      ? metadata.interaction_id
      : message.id
    return {
      eventId: message.id,
      interaction_id: interactionId,
      question: {
        text: message.content.text,
        text_format: message.content.text_format,
      },
      options: message.interactionOptions,
      allow_free_text: metadata.allow_free_text === true,
      loop_control: { decision: "pause" },
    }
  }
  return null
}

function finalizeUserSubmission(state: SceneSlice, interactionSelection?: InteractionSelection): SceneSlice {
  if (!interactionSelection) {
    return { ...state, pendingInteraction: null, composerDraft: "" }
  }
  const markSelected = (message: ChatMessage): ChatMessage =>
    message.id === interactionSelection.interactionMessageId
      ? { ...message, selectedOptionId: interactionSelection.optionId }
      : message
  return {
    ...state,
    messages: state.messages.map(markSelected),
    timeline: state.timeline.map((item) =>
      item.kind === "message"
        ? { ...item, message: markSelected(item.message) }
        : item,
    ),
    pendingInteraction: null,
    composerDraft: "",
  }
}

function accumulateTokenUsage(totals: TokenUsageTotals, usage: TokenUsage): TokenUsageTotals {
  return {
    input_tokens: totals.input_tokens + (usage.input_tokens || 0),
    output_tokens: totals.output_tokens + (usage.output_tokens || 0),
    total_tokens: totals.total_tokens + (usage.total_tokens || 0),
    cached_tokens: totals.cached_tokens + (usage.cached_tokens || 0),
    reasoning_tokens: totals.reasoning_tokens + (usage.reasoning_tokens || 0),
    cache_creation_tokens: totals.cache_creation_tokens + (usage.cache_creation_tokens || 0),
    rounds: totals.rounds + 1,
  }
}

function confirmUserMessage(state: SceneSlice, payload: UserMessageAcceptedPayload, event: AgentEvent): SceneSlice {
  const pendingMessageId = payload.pending_message_id ?? undefined
  const clientMessageId = payload.client_message_id ?? undefined
  const queuedMessage = state.queuedUserMessages.find((message) =>
    (pendingMessageId && message.pendingMessageId === pendingMessageId) ||
    (clientMessageId && message.clientMessageId === clientMessageId),
  )
  if (queuedMessage) {
    const withoutQueuedMessages = {
      ...state,
      queuedUserMessages: state.queuedUserMessages.filter((message) => message.id !== queuedMessage.id),
    }
    return appendMessage(withoutQueuedMessages, {
      id: event.message_id,
      role: "user",
      createdAt: event.created_at,
      status: "accepted",
      content: { text: payload.text || queuedMessage.text, text_format: "markdown", channel: "web" },
      clientMessageId: queuedMessage.clientMessageId,
      backendMessageId: payload.user_message_id ?? null,
      agentInstanceId: queuedMessage.agentInstanceId,
    })
  }
  let matched = false
  const messages = state.messages.map((message) => {
    if (clientMessageId && message.clientMessageId === clientMessageId) {
      matched = true
      return { ...message, status: "accepted" as const, backendMessageId: payload.user_message_id ?? null }
    }
    return message
  })
  let nextState = {
    ...state,
    messages,
    timeline: state.timeline.map((item) =>
      item.kind === "message" && clientMessageId && item.message.clientMessageId === clientMessageId
        ? { ...item, message: { ...item.message, status: "accepted" as const, backendMessageId: payload.user_message_id ?? null } }
        : item,
    ),
  }
  if (!matched) {
    nextState = appendMessage(nextState, {
      id: event.message_id,
      role: "user",
      createdAt: event.created_at,
      status: "accepted",
      content: { text: payload.text, text_format: "markdown", channel: "web" },
      clientMessageId,
      backendMessageId: payload.user_message_id ?? null,
    })
  }
  return nextState
}

function closeAgentExecutionBlock(
  state: SceneSlice,
  agentInstanceId: string | undefined,
  completedAt?: string,
  nextStatus: ExecutionBlock["status"] = "completed",
): SceneSlice {
  const index = findLastExecutionBlockIndex(state.timeline, agentInstanceId)
  if (index < 0) return state
  const timeline = [...state.timeline]
  const item = timeline[index]
  if (item.kind !== "execution_block") return state
  const status = item.block.status === "failed" ? "failed" : nextStatus
  timeline[index] = { ...item, block: finalizeExecutionBlock(item.block, status, completedAt) }
  return { ...state, timeline }
}

function completeAllExecutionBlocks(state: SceneSlice, status: ExecutionBlock["status"] = "completed", completedAt?: string): SceneSlice {
  const timeline = state.timeline.map((item) => {
    if (item.kind !== "execution_block") return item
    const blockStatus = item.block.status === "completed" || item.block.status === "failed"
      ? item.block.status
      : status
    return { ...item, block: finalizeExecutionBlock(item.block, blockStatus, completedAt) }
  })
  return { ...state, timeline }
}

function finalizeExecutionBlock(block: ExecutionBlock, status: ExecutionBlock["status"], completedAt?: string): ExecutionBlock {
  return {
    ...block,
    status,
    iterations: block.iterations.map((iteration) => ({
      ...iteration,
      llm: finalizeLlmStage(iteration.llm, status, completedAt),
    })),
  }
}

function finalizeLlmStage(llm: LlmStage | undefined, blockStatus: ExecutionBlock["status"], completedAt?: string): LlmStage | undefined {
  if (!llm || llm.status === "completed" || llm.status === "failed") return llm
  const status = blockStatus === "failed" ? "failed" : "completed"
  const nextCompletedAt = completedAt ?? llm.completedAt
  return {
    ...llm,
    status,
    label: status === "failed" ? "思考失败" : "思考完成",
    completedAt: nextCompletedAt,
    durationMs: llm.durationMs ?? inferDurationMs(llm.startedAt, nextCompletedAt),
  }
}

function inferDurationMs(startedAt: string | undefined, completedAt: string | undefined): number | undefined {
  if (!startedAt || !completedAt) return undefined
  const durationMs = new Date(completedAt).getTime() - new Date(startedAt).getTime()
  return Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : undefined
}

function updateCurrentIteration(
  state: SceneSlice,
  agentInstanceId: string | undefined,
  updater: (iteration: ExecutionIteration) => ExecutionIteration,
  blockStatus: ExecutionBlock["status"],
): SceneSlice {
  const { state: ensuredState, blockIndex, iterationIndex } = ensureCurrentIteration(state, agentInstanceId)
  const timeline = [...ensuredState.timeline]
  const item = timeline[blockIndex]
  if (item.kind !== "execution_block") return ensuredState
  const iterations = [...item.block.iterations]
  iterations[iterationIndex] = updater(iterations[iterationIndex])
  timeline[blockIndex] = { ...item, block: { ...item.block, status: blockStatus, iterations } }
  return { ...ensuredState, timeline }
}

function appendToolActivity(state: SceneSlice, activity: ToolActivity, agentInstanceId: string | undefined): SceneSlice {
  const { state: ensuredState, blockIndex, iterationIndex } = ensureCurrentIteration(state, agentInstanceId)
  const timeline = [...ensuredState.timeline]
  const item = timeline[blockIndex]
  if (item.kind !== "execution_block") return ensuredState
  const iterations = [...item.block.iterations]
  const iteration = iterations[iterationIndex]
  if (iteration.tools.some((tool) => tool.toolCallId === activity.toolCallId)) return ensuredState
  iterations[iterationIndex] = { ...iteration, tools: [...iteration.tools, activity] }
  timeline[blockIndex] = { ...item, block: { ...item.block, status: "tool_running", iterations } }
  return { ...ensuredState, activities: [activity, ...ensuredState.activities], timeline }
}

function updateToolActivity(state: SceneSlice, toolCallId: string, patch: Partial<ToolActivity>): SceneSlice {
  const timeline = state.timeline.map((item) => {
    if (item.kind !== "execution_block") return item
    return {
      ...item,
      block: {
        ...item.block,
        iterations: item.block.iterations.map((iteration) => ({
          ...iteration,
          tools: iteration.tools.map((tool) => (tool.toolCallId === toolCallId ? { ...tool, ...patch } : tool)),
        })),
      },
    }
  })
  return {
    ...state,
    timeline,
    activities: state.activities.map((activity) => (activity.toolCallId === toolCallId ? { ...activity, ...patch } : activity)),
  }
}

function ensureCurrentIteration(state: SceneSlice, agentInstanceId: string | undefined): { state: SceneSlice; blockIndex: number; iterationIndex: number } {
  let blockIndex = findLastExecutionBlockIndex(state.timeline, agentInstanceId)
  let nextState = state
  const existingItem = blockIndex >= 0 ? state.timeline[blockIndex] : null
  const blockClosed =
    existingItem?.kind === "execution_block" &&
    (existingItem.block.status === "completed" || existingItem.block.status === "failed")
  if (
    blockIndex < 0 ||
    blockClosed ||
    hasLastTimelineMessageAfterBlock(state.timeline, blockIndex, agentInstanceId)
  ) {
    const block: ExecutionBlock = {
      id: `execution-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
      status: "waiting_llm",
      iterations: [],
      agentInstanceId,
    }
    nextState = { ...state, timeline: [...state.timeline, { id: block.id, kind: "execution_block", block }] }
    blockIndex = nextState.timeline.length - 1
  }
  const item = nextState.timeline[blockIndex]
  if (item.kind !== "execution_block") return { state: nextState, blockIndex, iterationIndex: 0 }
  const lastIteration = item.block.iterations[item.block.iterations.length - 1]
  const needsNextIteration = lastIteration?.llm?.status === "completed" && lastIteration.tools.length > 0 && lastIteration.tools.every((tool) => tool.status !== "running")
  if (!lastIteration || needsNextIteration) {
    const iteration: ExecutionIteration = {
      id: `iteration-${crypto.randomUUID()}`,
      index: item.block.iterations.length + 1,
      tools: [],
      agentInstanceId,
    }
    const timeline = [...nextState.timeline]
    timeline[blockIndex] = {
      ...item,
      block: { ...item.block, iterations: [...item.block.iterations, iteration] },
    }
    nextState = { ...nextState, timeline }
  }
  const updatedItem = nextState.timeline[blockIndex]
  return {
    state: nextState,
    blockIndex,
    iterationIndex: updatedItem.kind === "execution_block" ? updatedItem.block.iterations.length - 1 : 0,
  }
}

function findLastExecutionBlockIndex(timeline: TimelineItem[], agentInstanceId?: string): number {
  for (let index = timeline.length - 1; index >= 0; index -= 1) {
    const item = timeline[index]
    if (item.kind !== "execution_block") continue
    if (agentInstanceId && item.block.agentInstanceId !== agentInstanceId) continue
    return index
  }
  return -1
}

function hasLastTimelineMessageAfterBlock(timeline: TimelineItem[], blockIndex: number, agentInstanceId?: string): boolean {
  return timeline.slice(blockIndex + 1).some(
    (item) => item.kind === "message" && isExecutionBlockSeparatorMessage(item.message, agentInstanceId),
  )
}

function isExecutionBlockSeparatorMessage(message: ChatMessage, agentInstanceId?: string): boolean {
  if (agentInstanceId && message.agentInstanceId !== agentInstanceId) return false
  const bubbleKind = message.content.metadata?.bubble_kind
  return bubbleKind !== "execution_process" && bubbleKind !== "tool_call"
}
