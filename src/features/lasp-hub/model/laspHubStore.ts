import { create } from "zustand"

import { sortDispatchesFifo } from "./laspHubRules"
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
  hydrateSnapshot: (snapshot: LaspHubSnapshot, expectedGeneration?: number) => boolean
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
const MAX_STORE_MESSAGES = 2000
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

  hydrateSnapshot: (snapshot, expectedGeneration) => {
    if (expectedGeneration !== undefined && expectedGeneration !== get().generation) {
      return false
    }
    const liveInstances = snapshot.instances.filter((i) => !i.deleted)
    const filteredMessages = snapshot.messages
      .filter((m) => isAllowedActiveMessage(m, true, liveInstances))
      .slice(-MAX_STORE_MESSAGES)
    const nextDispatches = sortDispatchesFifo(snapshot.dispatches ?? [])
    const activeIds = new Set(nextDispatches.map((d) => d.dispatch_id))
    const resolvedKeys = new Set(
      filteredMessages
        .filter((m) => m.interaction_resolved && m.instance_id && m.interaction_id)
        .map((m) => `${m.instance_id}:${m.epoch ?? 1}:${m.interaction_id}`),
    )
    set((state) => ({
      hydrated: true,
      loading: false,
      errorMessage: null,
      streamId: snapshot.stream_id,
      eventStreamUrl: snapshot.event_stream_url,
      settings: snapshot.settings,
      clients: snapshot.clients,
      instances: liveInstances,
      messages: filteredMessages,
      messagePageHasMore: Boolean(snapshot.message_page?.has_more),
      messageNextBeforeOrderNs: snapshot.message_page?.next_before_order_ns ?? null,
      messageNextBeforeEntryId: snapshot.message_page?.next_before_entry_id ?? null,
      loadingOlderMessages: false,
      olderMessagesError: null,
      dispatches: nextDispatches,
      // 系统错误仅保留仍对应存活失败/待重发队列项的内存提示；刷新或重启天然清空
      systemErrors: state.systemErrors.filter((e) => activeIds.has(e.dispatch_id)),
      interactionSubmissions: Object.fromEntries(
        Object.entries(state.interactionSubmissions).filter(([k]) => !resolvedKeys.has(k)),
      ),
      limits: snapshot.limits ?? DEFAULT_LIMITS,
    }))
    return true
  },

  prependMessagesPage: (page, expectedGeneration) => {
    if (expectedGeneration !== undefined && expectedGeneration !== get().generation) {
      return false
    }
    set((state) => {
      const existingIds = new Set(state.messages.map((m) => m.entry_id))
      const freshOlder = page.messages.filter(
        (m) =>
          !existingIds.has(m.entry_id)
          && isAllowedActiveMessage(m, state.hydrated, state.instances),
      )
      return {
        messages: [...freshOlder, ...state.messages],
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
        return {
          instances: state.instances.filter((i) => i.instance_id !== instance.instance_id),
        }
      }
      const idx = state.instances.findIndex((i) => i.instance_id === instance.instance_id)
      const instances =
        idx >= 0
          ? state.instances.map((i, k) => (k === idx ? instance : i))
          : [...state.instances, instance]
      return { instances }
    }),

  markInstanceDeleted: (instanceId) =>
    set((state) => ({
      instances: state.instances.filter((i) => i.instance_id !== instanceId),
      messages: state.messages.filter(
        (m) =>
          Boolean(m.instance_id)
          && m.instance_id !== instanceId
          && m.target_instance_id !== instanceId,
      ),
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
    })),

  resetInstanceEpoch: (instance, previousEpoch) =>
    set((state) => {
      const idx = state.instances.findIndex((i) => i.instance_id === instance.instance_id)
      const instances =
        idx >= 0
          ? state.instances.map((i, k) => (k === idx ? instance : i))
          : [...state.instances, instance]
      const messages = state.messages.filter(
        (m) => !(m.instance_id === instance.instance_id && m.epoch === previousEpoch),
      )
      const oldPrefix = `${instance.instance_id}:${previousEpoch}:`
      const interactionSubmissions = Object.fromEntries(
        Object.entries(state.interactionSubmissions).filter(([k]) => !k.startsWith(oldPrefix)),
      )
      return { instances, messages, interactionSubmissions }
    }),

  appendMessage: (message) =>
    set((state) => {
      if (!message.instance_id) {
        return state
      }
      if (state.messages.some((m) => m.entry_id === message.entry_id)) {
        return state
      }
      return { messages: [...state.messages, message].slice(-MAX_STORE_MESSAGES) }
    }),

  markInteractionResolved: (instanceId, epoch, interactionId, meta) =>
    set((state) => {
      const targetKey = `${instanceId}:${epoch}:${interactionId}`
      const nextSubmissions = { ...state.interactionSubmissions }
      delete nextSubmissions[targetKey]
      return {
        interactionSubmissions: nextSubmissions,
        messages: state.messages.map((m) =>
          m.instance_id === instanceId
          && m.epoch === epoch
          && m.interaction_id === interactionId
            ? {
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
            : m,
        ),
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
