import { requestJson } from "@/shared/api/httpClient"

export type ConfigCenterChange = {
  namespace: string
  item_id: string
  revision: number
  deleted: boolean
  payload: Record<string, unknown> | null
  updated_at: string | null
}

export type ConfigCenterChangesResponse = {
  current_revision: number
  changes: ConfigCenterChange[]
  versioned_namespaces: string[]
  poll_interval_seconds: number
}

export function listConfigCenterChanges(sinceRevision: number): Promise<ConfigCenterChangesResponse> {
  const since = Number.isFinite(sinceRevision) && sinceRevision > 0 ? Math.floor(sinceRevision) : 0
  return requestJson<ConfigCenterChangesResponse>(`/api/config-center/changes?since=${since}`, {
    timeoutMs: 15_000,
  })
}
