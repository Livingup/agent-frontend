import { requestJson } from "@/shared/api/httpClient"

import type {
  HubAttachmentRef,
  HubGroupMessage,
  LaspClientSettings,
  LaspClientStatus,
  LaspHubSettings,
  LaspHubSnapshot,
  ManagedLaspInstance,
} from "../model/laspHubTypes"

export function fetchLaspHubSnapshot(params?: { instanceId?: string; limit?: number }) {
  const qs = new URLSearchParams()
  if (params?.instanceId) qs.set("instance_id", params.instanceId)
  if (params?.limit) qs.set("limit", String(params.limit))
  const suffix = qs.toString()
  return requestJson<LaspHubSnapshot>(`/api/lasp-hub/snapshot${suffix ? `?${suffix}` : ""}`)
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
  target_instance_id?: string | null
  attachment_ids?: string[]
}) {
  return requestJson<{
    mode: "direct" | "router"
    target_instance_id?: string
    forwarded_instance_ids?: string[]
    messages: HubGroupMessage[]
    error?: string
  }>("/api/lasp-hub/messages", {
    method: "POST",
    body,
    timeoutMs: 120_000,
  })
}

export function createLaspManagedInstance(body: {
  client_id: string
  agent_id: string
  workspace_path: string
  nickname?: string | null
}) {
  return requestJson<{ instance: ManagedLaspInstance }>("/api/lasp-hub/instances", {
    method: "POST",
    body,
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

export function replyLaspInstanceInteraction(
  instanceId: string,
  body: { interaction_id: string; reply_text: string },
) {
  return requestJson<{ message: HubGroupMessage }>(
    `/api/lasp-hub/instances/${encodeURIComponent(instanceId)}/interaction-reply`,
    { method: "POST", body },
  )
}

export function fetchLaspClientStatus() {
  return requestJson<LaspClientStatus>("/api/lasp-client/status")
}

export function fetchLaspClientSettings(exposeSecret = false) {
  return requestJson<LaspClientSettings>(
    `/api/lasp-client/settings${exposeSecret ? "?expose_secret=true" : ""}`,
  )
}

export function updateLaspClientSettings(body: {
  enabled: boolean
  use_local_hub: boolean
  registry_url: string
  api_key?: string | null
}) {
  return requestJson<LaspClientSettings>("/api/lasp-client/settings", {
    method: "PUT",
    body,
  })
}
