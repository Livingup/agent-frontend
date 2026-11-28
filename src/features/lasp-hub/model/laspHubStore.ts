import { create } from "zustand"

import { sortDispatchesFifo } from "./laspHubRules"
import type {
  HubComposerDraftRestore,
  HubGroupMessage,
  HubPendingDispatch,
  HubSystemErrorNotice,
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
  dispatches: HubPendingDispatch[]
  systemErrors: HubSystemErrorNotice[]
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
  upsertClient: (client: RegisteredLaspClient) => void
  upsertInstance: (instance: ManagedLaspInstance) => void
  markInstanceDeleted: (instanceId: string) => void
  resetInstanceEpoch: (instance: ManagedLaspInstance, previousEpoch: number) => void
  appendMessage: (message: HubGroupMessage) => void
  markInteractionResolved: (instanceId: string, epoch: number, interactionId: string) => void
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

const MAX_STORE_MESSAGES = 400
const MAX_SYSTEM_ERRORS = 40

let draftRestoreNonce = 1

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
  dispatches: [],
  systemErrors: [],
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

  hydrateSnapshot: (snapshot, expectedGeneration) => {
    if (expectedGeneration !== undefined && expectedGeneration !== get().generation) {
      return false
    }
    const nextDispatches = sortDispatchesFifo(snapshot.dispatches ?? [])
    const activeIds = new Set(nextDispatches.map((d) => d.dispatch_id))
    set((state) => ({
      hydrated: true,
      loading: false,
      errorMessage: null,
      streamId: snapshot.stream_id,
      eventStreamUrl: snapshot.event_stream_url,
      settings: snapshot.settings,
      clients: snapshot.clients,
      instances: snapshot.instances.filter((i) => !i.deleted),
      messages: snapshot.messages.slice(-MAX_STORE_MESSAGES),
      dispatches: nextDispatches,
      // 系统错误仅保留仍对应存活失败/待重发队列项的内存提示；刷新或重启天然清空
      systemErrors: state.systemErrors.filter((e) => activeIds.has(e.dispatch_id)),
      limits: snapshot.limits ?? DEFAULT_LIMITS,
    }))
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
      messages: state.messages.filter((m) => m.instance_id !== instanceId),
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
      return { instances, messages }
    }),

  appendMessage: (message) =>
    set((state) => {
      if (state.messages.some((m) => m.entry_id === message.entry_id)) {
        return state
      }
      return { messages: [...state.messages, message].slice(-MAX_STORE_MESSAGES) }
    }),

  markInteractionResolved: (instanceId, epoch, interactionId) =>
    set((state) => ({
      messages: state.messages.map((m) =>
        m.instance_id === instanceId
        && m.epoch === epoch
        && m.interaction_id === interactionId
          ? { ...m, interaction_resolved: true }
          : m,
      ),
    })),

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
      dispatches: [],
      systemErrors: [],
      draftRestore: null,
      filterInstanceId: null,
      highlightedInstanceId: null,
      pinnedTargetInstanceId: null,
    })),
}))
