import { requestJson } from "@/shared/api/httpClient"
import { getFrontendWebEntryReference } from "@/shared/api/runtimeAccess"

import type {
  HubAttachmentRef,
  HubComposerDraftRestore,
  HubGroupMessagePage,
  HubInteractionAnswerPayload,
  HubInteractionResolution,
  HubPendingDispatch,
  LaspHubSettings,
  LaspHubSnapshot,
  ManagedLaspInstance,
} from "../model/laspHubTypes"

export function getLaspHubDiscoveryUrl(): string {
  const ref = getFrontendWebEntryReference()
  const baseUrl = (ref.url ?? "http://127.0.0.1:8787").replace(/\/+$/, "")
  return `${baseUrl}/.well-known/lasp`
}

export function fetchLaspHubSnapshot(params?: { instanceId?: string; limit?: number }) {
  const qs = new URLSearchParams()
  if (params?.instanceId) qs.set("instance_id", params.instanceId)
  if (params?.limit) qs.set("limit", String(params.limit))
  const suffix = qs.toString()
  return requestJson<LaspHubSnapshot>(`/api/lasp-hub/snapshot${suffix ? `?${suffix}` : ""}`)
}

export function fetchLaspHubMessagesPage(params?: {
  instanceId?: string | null
  limit?: number
  beforeOrderNs?: number | null
  beforeEntryId?: string | null
}) {
  const qs = new URLSearchParams()
  if (params?.instanceId) qs.set("instance_id", params.instanceId)
  if (params?.limit) qs.set("limit", String(params.limit))
  if (params?.beforeOrderNs != null) qs.set("before_order_ns", String(params.beforeOrderNs))
  if (params?.beforeEntryId) qs.set("before_entry_id", params.beforeEntryId)
  const suffix = qs.toString()
  return requestJson<HubGroupMessagePage>(`/api/lasp-hub/messages${suffix ? `?${suffix}` : ""}`)
}

export function fetchLaspHubSettings(exposeSecret = false) {
  return requestJson<LaspHubSettings>(
    `/api/lasp-hub/settings${exposeSecret ? "?expose_secret=true" : ""}`,
  )
}

export function updateLaspHubSettings(body: {
  router_llm_policy_group_id?: string | null
  require_api_key_on_loopback?: boolean | null
}) {
  return requestJson<LaspHubSettings>("/api/lasp-hub/settings", {
    method: "PUT",
    body,
  })
}

export function rotateLaspHubApiKey() {
  return requestJson<LaspHubSettings>("/api/lasp-hub/settings/rotate-key", {
    method: "POST",
  })
}

export function uploadLaspHubAttachment(body: {
  kind: "image" | "pdf"
  name: string
  mime_type?: string | null
  base64_content: string
}) {
  return requestJson<HubAttachmentRef>("/api/lasp-hub/attachments", {
    method: "POST",
    body,
  })
}

export function submitLaspComposerMessage(body: {
  content: string
  router_instruction?: string | null
  target_instance_id?: string | null
  attachment_ids?: string[]
}) {
  return requestJson<{
    mode: "direct" | "router"
    target_instance_id?: string
    dispatch: HubPendingDispatch
  }>("/api/lasp-hub/messages", {
    method: "POST",
    body,
    timeoutMs: 30_000,
  })
}

export function retryLaspDispatch(dispatchId: string) {
  return requestJson<{ dispatch: HubPendingDispatch }>(
    `/api/lasp-hub/dispatches/${encodeURIComponent(dispatchId)}/retry`,
    { method: "POST" },
  )
}

export function submitLaspDispatchClarification(
  dispatchId: string,
  body: {
    clarification_id?: string | null
    action: "select_instance" | "create_instance" | "approve_tool" | "reject_tool"
    target_instance_id?: string | null
    client_id?: string | null
    agent_id?: string | null
    workspace_path?: string | null
    nickname?: string | null
    rejection_reason?: string | null
  },
) {
  return requestJson<{ dispatch: HubPendingDispatch }>(
    `/api/lasp-hub/dispatches/${encodeURIComponent(dispatchId)}/clarify`,
    { method: "POST", body },
  )
}

export function cancelLaspDispatch(dispatchId: string, keepAttachments = false) {
  const qs = keepAttachments ? "?keep_attachments=true" : ""
  return requestJson<{
    deleted: boolean
    dispatch_id: string
    restore?: HubComposerDraftRestore
  }>(`/api/lasp-hub/dispatches/${encodeURIComponent(dispatchId)}${qs}`, {
    method: "DELETE",
  })
}

export function resetLaspManagedInstance(instanceId: string, forceAbort = false) {
  return requestJson<{ instance: ManagedLaspInstance }>(
    `/api/lasp-hub/instances/${encodeURIComponent(instanceId)}/reset`,
    { method: "POST", body: { force_abort: forceAbort } },
  )
}

export function deleteLaspManagedInstance(instanceId: string) {
  return requestJson<{ deleted: boolean; instance_id: string }>(
    `/api/lasp-hub/instances/${encodeURIComponent(instanceId)}`,
    { method: "DELETE" },
  )
}

export function interruptLaspManagedInstance(instanceId: string) {
  return requestJson<{ instance: ManagedLaspInstance }>(
    `/api/lasp-hub/instances/${encodeURIComponent(instanceId)}/interrupt`,
    { method: "POST" },
  )
}

export function respondLaspInstanceInteraction(
  instanceId: string,
  body: {
    interaction_id: string
    action: "submit" | "skip"
    answers: HubInteractionAnswerPayload[]
    request_id?: string | null
  },
) {
  return requestJson<{
    instance_id: string
    epoch: number
    interaction_id: string
    resolution: HubInteractionResolution
    resolved_summary?: string | null
    answers?: HubInteractionAnswerPayload[]
  }>(
    `/api/lasp-hub/instances/${encodeURIComponent(instanceId)}/interaction-respond`,
    { method: "POST", body, timeoutMs: 25_000 },
  )
}
