import { create } from "zustand"

import type {
  HubGroupMessage,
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
    set({
      hydrated: true,
      loading: false,
      errorMessage: null,
      streamId: snapshot.stream_id,
      eventStreamUrl: snapshot.event_stream_url,
      settings: snapshot.settings,
      clients: snapshot.clients,
      instances: snapshot.instances.filter((i) => !i.deleted),
      messages: snapshot.messages.slice(-MAX_STORE_MESSAGES),
      limits: snapshot.limits ?? DEFAULT_LIMITS,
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
      filterInstanceId: null,
      highlightedInstanceId: null,
      pinnedTargetInstanceId: null,
    })),
}))
