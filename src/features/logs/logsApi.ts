import { requestJson } from "@/shared/api/httpClient"

export type LlmHttpTraceLifecycleEvent = {
  sequence: number
  kind: string
  timestamp: string
  redacted: boolean
  byte_count: number | null
  data_byte_count: number | null
  status: string | null
  error_code: string | null
}

export type LlmHttpTraceCallbackEvent = {
  request_id: string
  attempt_id: string
  account_id: string | null
  scope: string
  origin: string | null
  kind: string
  sequence: number
  timestamp: string
  payload: Record<string, unknown>
}

export type LlmHttpTraceUpstreamAttempt = {
  sdk_request_id: string
  attempt_id: string
  attempt_index: number
  attempt_kind: string
  account_fingerprint: string | null
  status: string
  method: string
  url: string
  request_headers: Record<string, string>
  request_body_text: string
  request_body_bytes: number
  request_body_truncated: boolean
  request_body_redacted: boolean
  status_code: number | null
  response_headers: Record<string, string>
  response_body_text: string | null
  response_body_bytes: number
  response_body_truncated: boolean
  response_body_redacted: boolean
  response_content_type: string | null
  is_stream: boolean
  sse_event_count: number
  error_type: string | null
  error_message: string | null
  started_at: string
  completed_at: string | null
  duration_ms: number | null
  raw_request_text: string | null
  raw_response_text: string | null
  lifecycle_events: LlmHttpTraceLifecycleEvent[]
  lifecycle_event_count: number
  lifecycle_truncated: boolean
  account_id: string | null
  request_header_pairs: Array<[string, string]>
  request_body_base64: string | null
  response_header_pairs: Array<[string, string]>
  response_body_chunks_base64: string[]
  sse_frames_base64: string[]
  sse_data_base64: Array<string | null>
  sse_frame_bytes: number
  sse_data_bytes: number
  terminal_error: Record<string, unknown> | null
  callback_events: LlmHttpTraceCallbackEvent[]
  capture_complete: boolean
  capture_error: string | null
  capture_source: string
  socket_level_wire: boolean | null
}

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
  request_body_redacted: boolean
  response_body_redacted: boolean
  upstream_attempts: LlmHttpTraceUpstreamAttempt[]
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

export type LogsLifecycleFilter = "ended_tasks" | "archived_scenes"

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

export type LogsCleanupMode = "preview" | "execute"

export type LogsCleanupResponse = {
  mode: LogsCleanupMode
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

export type LogsCleanupJobStatus = "queued" | "running" | "succeeded" | "failed" | "cancelled"

export type LogsCleanupJob = {
  job_id: string
  mode: LogsCleanupMode
  status: LogsCleanupJobStatus
  lifecycle_filters: LogsLifecycleFilter[]
  categories: LogsCleanupCategory[]
  created_at: string
  updated_at: string
  started_at: string | null
  completed_at: string | null
  result: LogsCleanupResponse | null
  error_message: string | null
}

export type LogsCleanupJobsResponse = {
  items: LogsCleanupJob[]
  active_count: number
  volatile: boolean
  retention_note: string
}

export function getLlmHttpTrace(llmRequestId: string): Promise<LlmHttpTrace> {
  return requestJson<LlmHttpTrace>(`/api/llm-http-traces/${encodeURIComponent(llmRequestId)}`)
}

export function getLogsOverview(): Promise<LogsOverview> {
  return requestJson<LogsOverview>("/api/logs/overview")
}

export function createLogsCleanupJob(mode: LogsCleanupMode, request: LogsCleanupRequest): Promise<LogsCleanupJob> {
  return requestJson<LogsCleanupJob>("/api/logs/cleanup/jobs", {
    method: "POST",
    body: { mode, ...request },
  })
}

export function getLogsCleanupJobs(options: { limit?: number; activeOnly?: boolean } = {}): Promise<LogsCleanupJobsResponse> {
  const params = new URLSearchParams()
  if (options.limit !== undefined) params.set("limit", String(options.limit))
  if (options.activeOnly !== undefined) params.set("active_only", String(options.activeOnly))
  const query = params.toString()
  return requestJson<LogsCleanupJobsResponse>(`/api/logs/cleanup/jobs${query ? `?${query}` : ""}`)
}

export function getLogsCleanupJob(jobId: string): Promise<LogsCleanupJob> {
  return requestJson<LogsCleanupJob>(`/api/logs/cleanup/jobs/${encodeURIComponent(jobId)}`)
}
