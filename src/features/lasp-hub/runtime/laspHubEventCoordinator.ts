import { requestJson } from "@/shared/api/httpClient"
import { performanceMonitor } from "@/shared/performance/performanceMonitor"
import { SseClient } from "@/shared/api/sseClient"

import { fetchLaspHubSnapshot } from "../api/laspHubApi"
import { LASP_HUB_MESSAGE_PAGE_SIZE, useLaspHubStore } from "../model/laspHubStore"
import type {
  HubGroupMessage,
  HubInteractionAnswerPayload,
  HubInteractionResolution,
  HubPendingDispatch,
  HubSystemErrorNotice,
  LaspHubSettings,
  ManagedLaspInstance,
  RegisteredLaspClient,
} from "../model/laspHubTypes"

type CommunicationSseEnvelope = {
  seq?: number
  type?: string
  payload?: Record<string, unknown>
}

export class LaspHubEventCoordinator {
  private sse: SseClient<CommunicationSseEnvelope> | null = null
  private disposed = false
  private lastSeq = 0
  private streamId = "lasp-hub-global"
  private eventStreamUrl = "/api/communication/streams/lasp-hub-global/events"
  private hadConnectedOnce = false

  async start(): Promise<void> {
    this.disposed = false
    await this.hydrateSnapshotAndCursor("initial")
    if (this.disposed) return
    this.connectSse()
  }

  async resyncLatest(): Promise<void> {
    if (this.disposed) return
    await this.hydrateSnapshotAndCursor("jump_to_latest")
  }

  dispose(): void {
    this.disposed = true
    if (this.sse) {
      this.sse.close()
      this.sse = null
    }
    useLaspHubStore.getState().resetAll()
  }

  private async hydrateSnapshotAndCursor(
    mode: "initial" | "reconnect" | "jump_to_latest" = "initial",
  ): Promise<void> {
    const startedAt = typeof performance !== "undefined" ? performance.now() : Date.now()
    let outcome: "ok" | "stale" | "error" = "ok"
    const store = useLaspHubStore.getState()
    const gen = store.bumpGeneration()
    if (mode === "initial") {
      store.setLoading(true)
    }
    try {
      const snapshot = await fetchLaspHubSnapshot({
        limit: LASP_HUB_MESSAGE_PAGE_SIZE,
      })
      if (this.disposed) {
        outcome = "stale"
        return
      }
      const applied = useLaspHubStore.getState().hydrateSnapshot(snapshot, gen, {
        preserveHistoryIfViewing: mode === "reconnect",
      })
      if (!applied) {
        outcome = "stale"
        return
      }
      this.streamId = snapshot.stream_id || "lasp-hub-global"
      this.eventStreamUrl =
        snapshot.event_stream_url || `/api/communication/streams/${this.streamId}/events`
      const tail = await requestJson<Array<{ seq?: number }>>(
        `/api/communication/streams/${encodeURIComponent(this.streamId)}/messages?latest=true&limit=1`,
      ).catch(() => [])
      if (Array.isArray(tail) && tail.length > 0) {
        const latestSeq = Number(tail[tail.length - 1]?.seq ?? 0)
        if (Number.isFinite(latestSeq) && latestSeq > this.lastSeq) {
          this.lastSeq = latestSeq
        }
      }
    } catch (error) {
      outcome = "error"
      if (this.disposed) return
      useLaspHubStore
        .getState()
        .setErrorMessage(error instanceof Error ? error.message : "加载 LASP 全局群聊快照失败")
      useLaspHubStore.getState().setLoading(false)
    } finally {
      const now = typeof performance !== "undefined" ? performance.now() : Date.now()
      performanceMonitor.observe("span", "lasp_hub.store.resync", Math.max(0, now - startedAt), {
        mode,
        outcome,
      })
    }
  }

  private connectSse(): void {
    if (this.sse) {
      this.sse.close()
      this.sse = null
    }
    const store = useLaspHubStore.getState()
    store.setSseState("connecting")

    this.sse = new SseClient<CommunicationSseEnvelope>({
      buildUrl: () => {
        const sep = this.eventStreamUrl.includes("?") ? "&" : "?"
        return `${this.eventStreamUrl}${sep}after_seq=${this.lastSeq}`
      },
      eventTypes: ["communication.message"],
      activityEventTypes: ["communication.ping"],
      terminalEventTypes: ["communication.auth_invalid"],
      onOpen: () => {
        if (this.disposed) return
        const wasReconnect = this.hadConnectedOnce
        this.hadConnectedOnce = true
        useLaspHubStore.getState().setSseState("live")
        if (wasReconnect) {
          void this.hydrateSnapshotAndCursor("reconnect")
        }
      },
      onError: () => {
        if (this.disposed) return
        useLaspHubStore.getState().setSseState("reconnecting")
      },
      onTerminalEvent: () => {
        if (this.disposed) return
        useLaspHubStore.getState().setSseState("error")
      },
      onEvent: (envelope) => {
        if (this.disposed || !envelope) return
        const seq = Number(envelope.seq ?? 0)
        if (Number.isFinite(seq) && seq > this.lastSeq) {
          this.lastSeq = seq
        }
        this.applyEvent(envelope.type ?? "", envelope.payload ?? {})
      },
    })
    this.sse.connect()
  }

  private applyEvent(eventType: string, payload: Record<string, unknown>): void {
    performanceMonitor.measureSync(
      "lasp_hub.sse.apply_event",
      { event_type: eventType || "unknown" },
      () => {
        this.applyEventInner(eventType, payload)
      },
    )
  }

  private applyEventInner(eventType: string, payload: Record<string, unknown>): void {
    const store = useLaspHubStore.getState()
    if (eventType === "lasp.client.updated" && payload.client) {
      store.upsertClient(payload.client as RegisteredLaspClient)
      return
    }
    if (eventType === "lasp.instance.updated" && payload.instance) {
      store.upsertInstance(payload.instance as ManagedLaspInstance)
      return
    }
    if (eventType === "lasp.instance.reset" && payload.instance) {
      store.resetInstanceEpoch(
        payload.instance as ManagedLaspInstance,
        Number(payload.previous_epoch ?? 0),
      )
      return
    }
    if (eventType === "lasp.instance.deleted" && payload.instance_id) {
      store.markInstanceDeleted(String(payload.instance_id))
      return
    }
    if (eventType === "lasp.message.appended" && payload.message) {
      store.appendMessage(payload.message as HubGroupMessage)
      return
    }
    if (
      (eventType === "lasp.dispatch.created" || eventType === "lasp.dispatch.updated")
      && payload.dispatch
    ) {
      store.upsertDispatch(payload.dispatch as HubPendingDispatch)
      return
    }
    if (
      eventType === "lasp.dispatch.batch_synced"
      && payload.primary_id
      && Array.isArray(payload.dispatches)
    ) {
      store.syncDispatchBatch(
        String(payload.primary_id),
        payload.dispatches as HubPendingDispatch[],
      )
      return
    }
    if (eventType === "lasp.dispatch.removed" && payload.dispatch_id) {
      store.removeDispatch(String(payload.dispatch_id))
      return
    }
    if (eventType === "lasp.system_error" && payload.error) {
      store.appendSystemError(payload.error as HubSystemErrorNotice)
      return
    }
    if (eventType === "lasp.system_error.cleared" && payload.dispatch_id) {
      store.clearSystemErrorsForDispatch(String(payload.dispatch_id))
      return
    }
    if (
      eventType === "lasp.interaction.resolved"
      && payload.instance_id
      && payload.interaction_id
    ) {
      const rawRes = payload.resolution
      const resolution: HubInteractionResolution | null =
        rawRes === "submitted"
        || rawRes === "skipped"
        || rawRes === "external"
        || rawRes === "expired"
          ? rawRes
          : null
      const resolvedSummary =
        typeof payload.resolved_summary === "string" ? payload.resolved_summary : null
      const answers = Array.isArray(payload.answers)
        ? (payload.answers as HubInteractionAnswerPayload[])
        : undefined
      store.markInteractionResolved(
        String(payload.instance_id),
        Number(payload.epoch ?? 1),
        String(payload.interaction_id),
        {
          resolution,
          resolved_summary: resolvedSummary,
          answers,
        },
      )
      return
    }
    if (eventType === "lasp.settings.updated" && payload.settings) {
      store.updateSettings(payload.settings as LaspHubSettings)
    }
  }
}
