import { requestJson } from "@/shared/api/httpClient"

export type LocalRemoteAccessSettings = {
  cloud_service_host: string | null
  cloud_service_port: number | null
  configured: boolean
  remote_access_enabled: boolean
  authority: string | null
  updated_at: string | null
  db_path: string
  warning_message: string | null
}

export type LocalRemoteAccessStatus = LocalRemoteAccessSettings & {
  tunnel_state: string
  tunnel_state_message: string
  controller: string
  owner_id: string | null
  managed_tunnel_id: string | null
  managed_config_path: string | null
  managed_task_name: string | null
  managed_pid: number | null
  controller_owner_marker: string | null
  applied_config_version: string | null
  current_config_version: string | null
  last_started_at: string | null
  last_stopped_at: string | null
  last_error_message: string | null
}

export type LocalRemoteAccessSettingsBody = {
  cloud_service_host?: string | null
  cloud_service_port?: string | number | null
}

export function getLocalRemoteAccessSettings() {
  return requestJson<LocalRemoteAccessSettings>("/api/local-remote-access/settings")
}

export function updateLocalRemoteAccessSettings(body: LocalRemoteAccessSettingsBody) {
  return requestJson<LocalRemoteAccessSettings>("/api/local-remote-access/settings", {
    method: "PUT",
    body,
  })
}

export function getLocalRemoteAccessStatus() {
  return requestJson<LocalRemoteAccessStatus>("/api/local-remote-access/status")
}

export function enableLocalRemoteAccess() {
  return requestJson<LocalRemoteAccessStatus>("/api/local-remote-access/actions/enable", {
    method: "POST",
  })
}

export function disableLocalRemoteAccess() {
  return requestJson<LocalRemoteAccessStatus>("/api/local-remote-access/actions/disable", {
    method: "POST",
  })
}

export function getLocalRemoteAccessEffectiveEndpoint() {
  return requestJson<LocalRemoteAccessSettings>("/api/local-remote-access/effective-endpoint")
}
