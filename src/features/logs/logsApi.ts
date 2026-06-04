import { requestJson } from "@/shared/api/httpClient"

export type LlmHttpTrace = {
  llm_request_id: string
  llm_call_id: string
  conversation_id: string | null
  task_id: string | null
  instance_id: string | null
  trace_id: string | null
  provider_id: string | null
  binding_id: string | null
  model_id: string | null
  model_alias: string | null
  api_format: string | null
  candidate_index: number | null
  api_key_index: number | null
  retry_index: number | null
  attempt_count: number | null
  status: string
  method: string
  url: string
  request_headers: Record<string, string>
  request_body_text: string
  request_body_bytes: number
  request_body_truncated: boolean
  status_code: number | null
  response_headers: Record<string, string>
  response_body_text: string | null
  response_body_bytes: number
  response_body_truncated: boolean
  response_content_type: string | null
  is_stream: boolean
  sse_event_count: number | null
  error_type: string | null
  error_message: string | null
  started_at: string
  completed_at: string | null
  duration_ms: number | null
  raw_request_text: string | null
  raw_response_text: string | null
  truncated: boolean
  request_body_json: unknown | null
  response_body_json: unknown | null
}

export type LogsOverviewItem = {
  store_id: string
  title: string
  size_bytes: number
  record_count: number
  path: string
  available: boolean
}

export type LogsOverview = {
  items: LogsOverviewItem[]
  total_size_bytes: number
}

export type LogsCleanupCategory =
  | "communication_messages"
  | "chat_bubbles"
  | "llm_http_trace"
  | "context_compression_archive"
  | "terminal_history"

export type LogsLifecycleFilter = "ended_tasks" | "archived_scenes" | "closed_scenes"

export type LogsCleanupRequest = {
  lifecycle_filters: LogsLifecycleFilter[]
  categories: LogsCleanupCategory[]
}

export type LogsCleanupCategoryResult = {
  category: LogsCleanupCategory
  label: string
  matched_count: number
  deleted_count: number
}

export type LogsCleanupResponse = {
  mode: "preview" | "execute"
  lifecycle_filters: LogsLifecycleFilter[]
  categories: LogsCleanupCategory[]
  scope: {
    task_count: number
    scene_count: number
  }
  category_results: LogsCleanupCategoryResult[]
  total_matched_count: number
  total_deleted_count: number
}

export function getLlmHttpTrace(llmRequestId: string): Promise<LlmHttpTrace> {
  return requestJson<LlmHttpTrace>(`/api/llm-http-traces/${encodeURIComponent(llmRequestId)}`)
}

export function getLogsOverview(): Promise<LogsOverview> {
  return requestJson<LogsOverview>("/api/logs/overview")
}

export function previewLogsCleanup(request: LogsCleanupRequest): Promise<LogsCleanupResponse> {
  return requestJson<LogsCleanupResponse>("/api/logs/cleanup/preview", { method: "POST", body: request })
}

export function executeLogsCleanup(request: LogsCleanupRequest): Promise<LogsCleanupResponse> {
  return requestJson<LogsCleanupResponse>("/api/logs/cleanup/execute", { method: "POST", body: request })
}
