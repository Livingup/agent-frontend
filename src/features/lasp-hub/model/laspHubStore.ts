import { create } from "zustand"

import {
  compareHubMessages,
  estimateHubMessageBytes,
  sortDispatchesFifo,
} from "./laspHubRules"
import type {
  HubComposerDraftRestore,
  HubGroupMessage,
  HubGroupMessagePage,
  HubInteractionAnswerPayload,
  HubInteractionResolution,
  HubPendingDispatch,
  HubSystemErrorNotice,
  InteractionSubmissionState,
  LaspHubSettings,
  LaspHubSnapshot,
  ManagedLaspInstance,
  RegisteredLaspClient,
} from "./laspHubTypes"

export type HydrateSnapshotOptions = {
  preserveHistoryIfViewing?: boolean
}

export type LaspHubStoreState = {
  generation: number
  hydrated: boolean
  loading: boolean
  sseState: "idle" | "connecting" | "live" | "reconnecting" | "error"
  errorMessage: string | null
  streamId: string
  eventStreamUrl: string
  settings: LaspHubSettings
  clients: RegisteredLaspClient[]
  instances: ManagedLaspInstance[]
  messages: HubGroupMessage[]
  messagesApproxBytes: number
  messageBytesById: Map<string, number>
  isViewingHistory: boolean
  hasNewerUnloadedMessages: boolean
  unseenNewerMessageCount: number
  firstItemIndex: number
  messagePageHasMore: boolean
  messageNextBeforeOrderNs: number | null
  messageNextBeforeEntryId: string | null
  loadingOlderMessages: boolean
  olderMessagesError: string | null
  dispatches: HubPendingDispatch[]
  systemErrors: HubSystemErrorNotice[]
  interactionSubmissions: Record<string, InteractionSubmissionState>
  draftRestore: (HubComposerDraftRestore & { nonce: number }) | null
  limits: {
    max_attachments_per_message: number
    max_attachment_total_bytes: number
  }
  filterInstanceId: string | null
  highlightedInstanceId: string | null
  pinnedTargetInstanceId: string | null

  bumpGeneration: () => number
  setLoading: (loading: boolean) => void
  setSseState: (sseState: LaspHubStoreState["sseState"]) => void
  setErrorMessage: (message: string | null) => void
  setViewingHistory: (viewing: boolean) => void
  hydrateSnapshot: (
    snapshot: LaspHubSnapshot,
    expectedGeneration?: number,
    options?: HydrateSnapshotOptions,
  ) => boolean
  setLoadingOlderMessages: (loading: boolean) => void
  setOlderMessagesError: (message: string | null) => void
  prependMessagesPage: (page: HubGroupMessagePage, expectedGeneration?: number) => boolean
  upsertClient: (client: RegisteredLaspClient) => void
  upsertInstance: (instance: ManagedLaspInstance) => void
  markInstanceDeleted: (instanceId: string) => void
  resetInstanceEpoch: (instance: ManagedLaspInstance, previousEpoch: number) => void
  appendMessage: (message: HubGroupMessage) => void
  markInteractionResolved: (
    instanceId: string,
    epoch: number,
    interactionId: string,
    meta?: {
      resolution?: HubInteractionResolution | null
      resolved_summary?: string | null
      answers?: HubInteractionAnswerPayload[]
    },
  ) => void
  setInteractionSubmission: (key: string, next: InteractionSubmissionState | null) => void
  upsertDispatch: (dispatch: HubPendingDispatch) => void
  syncDispatchBatch: (primaryId: string, dispatches: HubPendingDispatch[]) => void
  removeDispatch: (dispatchId: string) => void
  appendSystemError: (error: HubSystemErrorNotice) => void
  clearSystemErrorsForDispatch: (dispatchId: string) => void
  setDraftRestore: (restore: HubComposerDraftRestore | null) => void
  updateSettings: (settings: LaspHubSettings) => void
  setFilterInstanceId: (instanceId: string | null) => void
  setHighlightedInstanceId: (instanceId: string | null) => void
  setPinnedTargetInstanceId: (instanceId: string | null) => void
  resetAll: () => void
}

const DEFAULT_SETTINGS: LaspHubSettings = {
  router_llm_policy_group_id: null,
  api_key_configured: false,
  api_key_preview: "",
  require_api_key_on_loopback: false,
}

const DEFAULT_LIMITS = {
  max_attachments_per_message: 4,
  max_attachment_total_bytes: 2 * 1024 * 1024,
}

export const LASP_HUB_MESSAGE_PAGE_SIZE = 50
export const MAX_STORE_MESSAGES = 2000
export const MAX_STORE_BYTES = 8 * 1024 * 1024
export const INITIAL_FIRST_ITEM_INDEX = 1_000_000
const MAX_SYSTEM_ERRORS = 40

let draftRestoreNonce = 1

function isAllowedActiveMessage(
  message: HubGroupMessage,
  hydrated: boolean,
  instances: readonly ManagedLaspInstance[],
): boolean {
  if (!message.instance_id) return false
  if (!hydrated) return true
  const matched = instances.find((i) => !i.deleted && i.instance_id === message.instance_id)
  if (!matched) return false
  return message.epoch == null || message.epoch === matched.active_epoch
}

function buildWindowFromTail(
  orderedMessages: readonly HubGroupMessage[],
  maxCount: number,
  maxBytes: number,
): {
  messages: HubGroupMessage[]
  bytesById: Map<string, number>
  totalBytes: number
  trimmedHeadCount: number
} {
  const bytesById = new Map<string, number>()
  if (orderedMessages.length === 0) {
    return { messages: [], bytesById, totalBytes: 0, trimmedHeadCount: 0 }
  }
  const sizes = orderedMessages.map((m) => estimateHubMessageBytes(m))
  let totalBytes = 0
  let startIdx = orderedMessages.length
  for (let i = orderedMessages.length - 1; i >= 0; i -= 1) {
    const count = orderedMessages.length - i
    const nextBytes = totalBytes + sizes[i]
    if (count > 1 && (count > maxCount || nextBytes > maxBytes)) {
      break
    }
    totalBytes = nextBytes
    startIdx = i
  }
  const kept = orderedMessages.slice(startIdx)
  for (let i = startIdx; i < orderedMessages.length; i += 1) {
    bytesById.set(orderedMessages[i].entry_id, sizes[i])
  }
  return {
    messages: kept,
    bytesById,
    totalBytes,
    trimmedHeadCount: startIdx,
  }
}

function rebuildMessageMetrics(messages: readonly HubGroupMessage[]): {
  bytesById: Map<string, number>
  totalBytes: number
} {
  const bytesById = new Map<string, number>()
  let totalBytes = 0
  for (const m of messages) {
    const size = estimateHubMessageBytes(m)
    bytesById.set(m.entry_id, size)
    totalBytes += size
  }
  return { bytesById, totalBytes }
}

function buildDeletedInstancePatch(
  state: LaspHubStoreState,
  instanceId: string,
): Partial<LaspHubStoreState> {
  const nextMessages = state.messages.filter(
    (m) =>
      Boolean(m.instance_id)
      && m.instance_id !== instanceId
      && m.target_instance_id !== instanceId,
  )
  const metrics = rebuildMessageMetrics(nextMessages)
  return {
    instances: state.instances.filter((i) => i.instance_id !== instanceId),
    messages: nextMessages,
    messagesApproxBytes: metrics.totalBytes,
    messageBytesById: metrics.bytesById,
    dispatches: state.dispatches.filter(
      (d) =>
        !(
          d.target_instance_id === instanceId
          && (d.state === "queued_send" || d.state === "send_failed")
        ),
    ),
    systemErrors: state.systemErrors.filter((e) => e.target_instance_id !== instanceId),
    interactionSubmissions: Object.fromEntries(
      Object.entries(state.interactionSubmissions).filter(
        ([k]) => !k.startsWith(`${instanceId}:`),
      ),
    ),
    filterInstanceId: state.filterInstanceId === instanceId ? null : state.filterInstanceId,
    pinnedTargetInstanceId: state.pinnedTargetInstanceId === instanceId ? null : state.pinnedTargetInstanceId,
    highlightedInstanceId: state.highlightedInstanceId === instanceId ? null : state.highlightedInstanceId,
  }
}

function buildResetEpochPatch(
  state: LaspHubStoreState,
  instance: ManagedLaspInstance,
): Partial<LaspHubStoreState> {
  const idx = state.instances.findIndex((i) => i.instance_id === instance.instance_id)
  const instances =
    idx >= 0
      ? state.instances.map((i, k) => (k === idx ? instance : i))
      : [...state.instances, instance]
  const messages = state.messages.filter(
    (m) => !(m.instance_id === instance.instance_id && m.epoch !== instance.active_epoch),
  )
  const metrics = rebuildMessageMetrics(messages)
  const instPrefix = `${instance.instance_id}:`
  const currentPrefix = `${instance.instance_id}:${instance.active_epoch}:`
  const interactionSubmissions = Object.fromEntries(
    Object.entries(state.interactionSubmissions).filter(
      ([k]) => !k.startsWith(instPrefix) || k.startsWith(currentPrefix),
    ),
  )
  return {
    instances,
    messages,
    messagesApproxBytes: metrics.totalBytes,
    messageBytesById: metrics.bytesById,
    interactionSubmissions,
  }
}

export const useLaspHubStore = create<LaspHubStoreState>((set, get) => ({
  generation: 0,
  hydrated: false,
  loading: false,
  sseState: "idle",
  errorMessage: null,
  streamId: "lasp-hub-global",
  eventStreamUrl: "/api/communication/streams/lasp-hub-global/events",
  settings: DEFAULT_SETTINGS,
  clients: [],
  instances: [],
  messages: [],
  messagesApproxBytes: 0,
  messageBytesById: new Map(),
  isViewingHistory: false,
  hasNewerUnloadedMessages: false,
  unseenNewerMessageCount: 0,
  firstItemIndex: INITIAL_FIRST_ITEM_INDEX,
  messagePageHasMore: false,
  messageNextBeforeOrderNs: null,
  messageNextBeforeEntryId: null,
  loadingOlderMessages: false,
  olderMessagesError: null,
  dispatches: [],
  systemErrors: [],
  interactionSubmissions: {},
  draftRestore: null,
  limits: DEFAULT_LIMITS,
  filterInstanceId: null,
  highlightedInstanceId: null,
  pinnedTargetInstanceId: null,

  bumpGeneration: () => {
    const next = get().generation + 1
    set({ generation: next })
    return next
  },

  setLoading: (loading) => set({ loading }),
  setSseState: (sseState) => set({ sseState }),
  setErrorMessage: (errorMessage) => set({ errorMessage }),
  setLoadingOlderMessages: (loadingOlderMessages) => set({ loadingOlderMessages }),
  setOlderMessagesError: (olderMessagesError) => set({ olderMessagesError }),
  setViewingHistory: (viewing) =>
    set((state) => ({
      isViewingHistory: viewing,
      unseenNewerMessageCount: !viewing && !state.hasNewerUnloadedMessages
        ? 0
        : state.unseenNewerMessageCount,
    })),

  hydrateSnapshot: (snapshot, expectedGeneration, options) => {
    if (expectedGeneration !== undefined && expectedGeneration !== get().generation) {
      return false
    }
    const liveInstances = snapshot.instances.filter((i) => !i.deleted)
    const seenSnapIds = new Set<string>()
    const dedupedSnapMessages: HubGroupMessage[] = []
    for (const msg of snapshot.messages) {
      if (!msg.entry_id || seenSnapIds.has(msg.entry_id)) continue
      if (!isAllowedActiveMessage(msg, true, liveInstances)) continue
      seenSnapIds.add(msg.entry_id)
      dedupedSnapMessages.push(msg)
    }
    const nextDispatches = sortDispatchesFifo(snapshot.dispatches ?? [])
    const activeIds = new Set(nextDispatches.map((d) => d.dispatch_id))

    set((state) => {
      const commonMeta = {
        hydrated: true,
        loading: false,
        errorMessage: null,
        streamId: snapshot.stream_id,
        eventStreamUrl: snapshot.event_stream_url,
        settings: snapshot.settings,
        clients: snapshot.clients,
        instances: liveInstances,
        loadingOlderMessages: false,
        olderMessagesError: null,
        dispatches: nextDispatches,
        // 系统错误仅保留仍对应存活失败/待重发队列项的内存提示；刷新或重启天然清空
        systemErrors: state.systemErrors.filter((e) => activeIds.has(e.dispatch_id)),
        limits: snapshot.limits ?? DEFAULT_LIMITS,
      }

      if (options?.preserveHistoryIfViewing && state.isViewingHistory && state.messages.length > 0) {
        const retained = state.messages.filter((m) => isAllowedActiveMessage(m, true, liveInstances))
        if (retained.length > 0) {
          const retainedMetrics = rebuildMessageMetrics(retained)
          const tailMsg = retained[retained.length - 1]
          const hasOverlap = dedupedSnapMessages.some((m) => retainedMetrics.bytesById.has(m.entry_id))
          const freshNewer = dedupedSnapMessages.filter(
            (m) => !retainedMetrics.bytesById.has(m.entry_id) && compareHubMessages(m, tailMsg) > 0,
          )

          let finalMessages = retained
          let finalMap = retainedMetrics.bytesById
          let finalBytes = retainedMetrics.totalBytes
          let nextDetached = state.hasNewerUnloadedMessages
          let nextUnseen = state.unseenNewerMessageCount

          if (freshNewer.length > 0) {
            nextUnseen += freshNewer.length
            let freshBytes = 0
            for (const item of freshNewer) freshBytes += estimateHubMessageBytes(item)
            const canAppendContinuous =
              !state.hasNewerUnloadedMessages
              && hasOverlap
              && retained.length + freshNewer.length <= MAX_STORE_MESSAGES
              && retainedMetrics.totalBytes + freshBytes <= MAX_STORE_BYTES
            if (canAppendContinuous) {
              finalMessages = [...retained, ...freshNewer]
              finalMap = new Map(retainedMetrics.bytesById)
              for (const item of freshNewer) {
                const sz = estimateHubMessageBytes(item)
                finalMap.set(item.entry_id, sz)
                finalBytes += sz
              }
            } else {
              nextDetached = true
            }
          }

          const resolvedKeys = new Set(
            finalMessages
              .filter((m) => m.interaction_resolved && m.instance_id && m.interaction_id)
              .map((m) => `${m.instance_id}:${m.epoch ?? 1}:${m.interaction_id}`),
          )
          return {
            ...commonMeta,
            messages: finalMessages,
            messagesApproxBytes: finalBytes,
            messageBytesById: finalMap,
            hasNewerUnloadedMessages: nextDetached,
            unseenNewerMessageCount: nextUnseen,
            interactionSubmissions: Object.fromEntries(
              Object.entries(state.interactionSubmissions).filter(([k]) => !resolvedKeys.has(k)),
            ),
          }
        }
      }

      const windowed = buildWindowFromTail(dedupedSnapMessages, MAX_STORE_MESSAGES, MAX_STORE_BYTES)
      const headTrimmed = windowed.trimmedHeadCount > 0 && windowed.messages.length > 0
      const resolvedKeys = new Set(
        windowed.messages
          .filter((m) => m.interaction_resolved && m.instance_id && m.interaction_id)
          .map((m) => `${m.instance_id}:${m.epoch ?? 1}:${m.interaction_id}`),
      )
      return {
        ...commonMeta,
        messages: windowed.messages,
        messagesApproxBytes: windowed.totalBytes,
        messageBytesById: windowed.bytesById,
        firstItemIndex: INITIAL_FIRST_ITEM_INDEX,
        isViewingHistory: false,
        hasNewerUnloadedMessages: false,
        unseenNewerMessageCount: 0,
        messagePageHasMore: headTrimmed ? true : Boolean(snapshot.message_page?.has_more),
        messageNextBeforeOrderNs: headTrimmed
          ? (windowed.messages[0].order_ns ?? snapshot.message_page?.next_before_order_ns ?? null)
          : (snapshot.message_page?.next_before_order_ns ?? null),
        messageNextBeforeEntryId: headTrimmed
          ? windowed.messages[0].entry_id
          : (snapshot.message_page?.next_before_entry_id ?? null),
        interactionSubmissions: Object.fromEntries(
          Object.entries(state.interactionSubmissions).filter(([k]) => !resolvedKeys.has(k)),
        ),
      }
    })
    return true
  },

  prependMessagesPage: (page, expectedGeneration) => {
    if (expectedGeneration !== undefined && expectedGeneration !== get().generation) {
      return false
    }
    set((state) => {
      const nextMap = new Map(state.messageBytesById)
      const freshOlder: HubGroupMessage[] = []
      const seenBatch = new Set<string>()
      let prependedBytes = 0
      for (const msg of page.messages) {
        if (!msg.entry_id || seenBatch.has(msg.entry_id) || nextMap.has(msg.entry_id)) continue
        if (!isAllowedActiveMessage(msg, state.hydrated, state.instances)) continue
        seenBatch.add(msg.entry_id)
        const sz = estimateHubMessageBytes(msg)
        freshOlder.push(msg)
        nextMap.set(msg.entry_id, sz)
        prependedBytes += sz
      }

      const combined = [...freshOlder, ...state.messages]
      let totalBytes = state.messagesApproxBytes + prependedBytes
      let nextFirstItemIndex = Math.max(1, state.firstItemIndex - freshOlder.length)
      let evictedTail = false
      while (
        (combined.length > MAX_STORE_MESSAGES || totalBytes > MAX_STORE_BYTES)
        && combined.length > 1
      ) {
        const removed = combined.pop()!
        const sz = nextMap.get(removed.entry_id) ?? estimateHubMessageBytes(removed)
        nextMap.delete(removed.entry_id)
        totalBytes = Math.max(0, totalBytes - sz)
        evictedTail = true
      }

      return {
        messages: combined,
        messagesApproxBytes: totalBytes,
        messageBytesById: nextMap,
        firstItemIndex: nextFirstItemIndex,
        hasNewerUnloadedMessages: state.hasNewerUnloadedMessages || evictedTail,
        messagePageHasMore: Boolean(page.has_more),
        messageNextBeforeOrderNs: page.next_before_order_ns ?? null,
        messageNextBeforeEntryId: page.next_before_entry_id ?? null,
        loadingOlderMessages: false,
        olderMessagesError: null,
      }
    })
    return true
  },

  upsertClient: (client) =>
    set((state) => {
      const idx = state.clients.findIndex((c) => c.client_id === client.client_id)
      const clients =
        idx >= 0
          ? state.clients.map((c, i) => (i === idx ? client : c))
          : [...state.clients, client]
      return { clients }
    }),

  upsertInstance: (instance) =>
    set((state) => {
      if (instance.deleted) {
        return buildDeletedInstancePatch(state, instance.instance_id)
      }
      const existing = state.instances.find((i) => i.instance_id === instance.instance_id)
      if (existing && instance.active_epoch > existing.active_epoch) {
        return buildResetEpochPatch(state, instance)
      }
      const instances = existing
        ? state.instances.map((i) => (i.instance_id === instance.instance_id ? instance : i))
        : [...state.instances, instance]
      return { instances }
    }),

  markInstanceDeleted: (instanceId) =>
    set((state) => buildDeletedInstancePatch(state, instanceId)),

  resetInstanceEpoch: (instance, _previousEpoch) =>
    set((state) => buildResetEpochPatch(state, instance)),

  appendMessage: (message) =>
    set((state) => {
      if (!message.instance_id || !message.entry_id) {
        return state
      }
      if (state.messageBytesById.has(message.entry_id)) {
        return state
      }
      const msgBytes = estimateHubMessageBytes(message)
      if (state.isViewingHistory) {
        if (state.hasNewerUnloadedMessages) {
          return { unseenNewerMessageCount: state.unseenNewerMessageCount + 1 }
        }
        const canFit =
          state.messages.length + 1 <= MAX_STORE_MESSAGES
          && state.messagesApproxBytes + msgBytes <= MAX_STORE_BYTES
        if (!canFit) {
          return {
            hasNewerUnloadedMessages: true,
            unseenNewerMessageCount: state.unseenNewerMessageCount + 1,
          }
        }
        const nextMap = new Map(state.messageBytesById)
        nextMap.set(message.entry_id, msgBytes)
        return {
          messages: [...state.messages, message],
          messagesApproxBytes: state.messagesApproxBytes + msgBytes,
          messageBytesById: nextMap,
          unseenNewerMessageCount: state.unseenNewerMessageCount + 1,
        }
      }

      const nextMap = new Map(state.messageBytesById)
      nextMap.set(message.entry_id, msgBytes)
      const nextMessages = [...state.messages, message]
      let nextBytes = state.messagesApproxBytes + msgBytes
      let evictedHead = 0
      while (
        (nextMessages.length - evictedHead > MAX_STORE_MESSAGES || nextBytes > MAX_STORE_BYTES)
        && nextMessages.length - evictedHead > 1
      ) {
        const dropped = nextMessages[evictedHead]
        const sz = nextMap.get(dropped.entry_id) ?? estimateHubMessageBytes(dropped)
        nextMap.delete(dropped.entry_id)
        nextBytes = Math.max(0, nextBytes - sz)
        evictedHead += 1
      }
      const finalMessages = evictedHead > 0 ? nextMessages.slice(evictedHead) : nextMessages
      if (evictedHead > 0 && finalMessages.length > 0) {
        return {
          messages: finalMessages,
          messagesApproxBytes: nextBytes,
          messageBytesById: nextMap,
          firstItemIndex: state.firstItemIndex + evictedHead,
          messagePageHasMore: true,
          messageNextBeforeEntryId: finalMessages[0].entry_id,
          messageNextBeforeOrderNs: finalMessages[0].order_ns ?? state.messageNextBeforeOrderNs,
        }
      }
      return {
        messages: finalMessages,
        messagesApproxBytes: nextBytes,
        messageBytesById: nextMap,
      }
    }),

  markInteractionResolved: (instanceId, epoch, interactionId, meta) =>
    set((state) => {
      const targetKey = `${instanceId}:${epoch}:${interactionId}`
      const nextSubmissions = { ...state.interactionSubmissions }
      delete nextSubmissions[targetKey]
      let changed = false
      const nextMap = new Map(state.messageBytesById)
      let nextBytes = state.messagesApproxBytes
      const nextMessages = state.messages.map((m) => {
        if (
          m.instance_id === instanceId
          && m.epoch === epoch
          && m.interaction_id === interactionId
        ) {
          changed = true
          const updated: HubGroupMessage = {
            ...m,
            interaction_resolved: true,
            interaction_resolution:
              meta?.resolution ?? m.interaction_resolution ?? "submitted",
            interaction_resolved_summary:
              meta?.resolved_summary ?? m.interaction_resolved_summary ?? null,
            interaction_answers:
              meta?.answers && meta.answers.length > 0
                ? meta.answers
                : m.interaction_answers,
          }
          const prevSz = nextMap.get(m.entry_id) ?? estimateHubMessageBytes(m)
          const nextSz = estimateHubMessageBytes(updated)
          nextMap.set(m.entry_id, nextSz)
          nextBytes = Math.max(0, nextBytes - prevSz + nextSz)
          return updated
        }
        return m
      })
      return {
        interactionSubmissions: nextSubmissions,
        messages: changed ? nextMessages : state.messages,
        messagesApproxBytes: changed ? nextBytes : state.messagesApproxBytes,
        messageBytesById: changed ? nextMap : state.messageBytesById,
      }
    }),

  setInteractionSubmission: (key, next) =>
    set((state) => {
      const nextSubmissions = { ...state.interactionSubmissions }
      if (next === null) {
        delete nextSubmissions[key]
      } else {
        nextSubmissions[key] = next
      }
      return { interactionSubmissions: nextSubmissions }
    }),

  upsertDispatch: (dispatch) =>
    set((state) => {
      const filtered = state.dispatches.filter((d) => d.dispatch_id !== dispatch.dispatch_id)
      return { dispatches: sortDispatchesFifo([...filtered, dispatch]) }
    }),

  syncDispatchBatch: (primaryId, dispatches) =>
    set((state) => {
      const incomingIds = new Set(dispatches.map((d) => d.dispatch_id))
      incomingIds.add(primaryId)
      const remaining = state.dispatches.filter((d) => !incomingIds.has(d.dispatch_id))
      return { dispatches: sortDispatchesFifo([...remaining, ...dispatches]) }
    }),

  removeDispatch: (dispatchId) =>
    set((state) => ({
      dispatches: state.dispatches.filter((d) => d.dispatch_id !== dispatchId),
    })),

  appendSystemError: (error) =>
    set((state) => {
      if (state.systemErrors.some((e) => e.error_id === error.error_id)) {
        return state
      }
      return { systemErrors: [...state.systemErrors, error].slice(-MAX_SYSTEM_ERRORS) }
    }),

  clearSystemErrorsForDispatch: (dispatchId) =>
    set((state) => ({
      systemErrors: state.systemErrors.filter((e) => e.dispatch_id !== dispatchId),
    })),

  setDraftRestore: (restore) =>
    set({
      draftRestore: restore ? { ...restore, nonce: draftRestoreNonce++ } : null,
    }),

  updateSettings: (settings) => set({ settings }),
  setFilterInstanceId: (filterInstanceId) => set({ filterInstanceId }),
  setHighlightedInstanceId: (highlightedInstanceId) => set({ highlightedInstanceId }),
  setPinnedTargetInstanceId: (pinnedTargetInstanceId) => set({ pinnedTargetInstanceId }),

  resetAll: () =>
    set((state) => ({
      generation: state.generation + 1,
      hydrated: false,
      loading: false,
      sseState: "idle",
      errorMessage: null,
      clients: [],
      instances: [],
      messages: [],
      messagesApproxBytes: 0,
      messageBytesById: new Map(),
      isViewingHistory: false,
      hasNewerUnloadedMessages: false,
      unseenNewerMessageCount: 0,
      firstItemIndex: INITIAL_FIRST_ITEM_INDEX,
      messagePageHasMore: false,
      messageNextBeforeOrderNs: null,
      messageNextBeforeEntryId: null,
      loadingOlderMessages: false,
      olderMessagesError: null,
      dispatches: [],
      systemErrors: [],
      interactionSubmissions: {},
      draftRestore: null,
      filterInstanceId: null,
      highlightedInstanceId: null,
      pinnedTargetInstanceId: null,
    })),
}))
