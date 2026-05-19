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

export function getLlmHttpTrace(llmRequestId: string): Promise<LlmHttpTrace> {
  return requestJson<LlmHttpTrace>(`/api/llm-http-traces/${encodeURIComponent(llmRequestId)}`)
}
