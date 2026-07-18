import { requestJson } from "@/shared/api/httpClient"

/** 上下文压缩仅保留 native_multimodal_history；不再有模式切换。 */
export type ContextCompressionInputMode = "native_multimodal_history"

export const CONTEXT_COMPRESSION_INPUT_MODE: ContextCompressionInputMode =
  "native_multimodal_history"

export type ContextCompressionPromptStatus = {
  use_default: boolean
  updated_at: string | null
}

export type ContextCompressionWorkerGroup =
  | "upstream"
  | "section"
  | "final_assembly"
  | "final_verification"
  | string

export type ContextCompressionWorker = {
  name: string
  title: string
  description: string
  group: ContextCompressionWorkerGroup
  group_label: string
  stage_id?: string | null
  stage_mode?: "serial" | "parallel" | string | null
  input_builder?: string | null
  output_section?: string | null
  profile_id?: string | null
  prompt_status: Record<string, ContextCompressionPromptStatus>
 }

export type ContextCompressionPolicyStatus =
  | "ok"
  | "unset"
  | "missing"
  | "disabled"
  | "no_candidates"
  | "unknown"

export type ContextCompressionSettings = {
  enabled: boolean
  /** 兼容字段：后端固定返回 native_multimodal_history */
  input_mode: ContextCompressionInputMode
  active_profile_id: string
  llm_policy_group_id: string | null
  llm_policy_group_status: ContextCompressionPolicyStatus
  llm_policy_group_status_message: string | null
}

export type ContextCompressionSettingsUpdateBody = {
  llm_policy_group_id?: string | null
  active_profile_id?: string | null
}

export type ContextCompressionProfileSummary = {
  profile_id: string
  title: string
  description: string
  version: string
  stage_count: number
  worker_count: number
  is_active: boolean
  stage_summary: Array<{
    stage_id: string
    title: string
    mode: string
    worker_count: number
  }>
 }

export type ContextCompressionWorkerPromptDetail = {
  worker_name: string
  profile_id: string
  input_mode: ContextCompressionInputMode
  use_default: boolean
  default_text: string
  override_text: string | null
  effective_text: string
  updated_at: string | null
}

export type ContextCompressionWorkerPromptUpdateBody = {
  override_text: string
}

export function getContextCompressionSettings() {
  return requestJson<ContextCompressionSettings>("/api/context-compression/settings")
}

export function updateContextCompressionSettings(body: ContextCompressionSettingsUpdateBody) {
  return requestJson<ContextCompressionSettings>("/api/context-compression/settings", {
    method: "PUT",
    body,
  })
}

export function listContextCompressionProfiles() {
  return requestJson<ContextCompressionProfileSummary[]>("/api/context-compression/profiles")
}

export function listContextCompressionWorkers(profileId: string) {
  return requestJson<ContextCompressionWorker[]>(
    `/api/context-compression/profiles/${encodeURIComponent(profileId)}/workers`,
  )
}

export function getContextCompressionWorkerPrompt(profileId: string, workerName: string) {
  return requestJson<ContextCompressionWorkerPromptDetail>(
    `/api/context-compression/profiles/${encodeURIComponent(profileId)}/workers/${encodeURIComponent(workerName)}/prompt`,
  )
}

export function updateContextCompressionWorkerPrompt(
  profileId: string,
  workerName: string,
  body: ContextCompressionWorkerPromptUpdateBody,
) {
  return requestJson<ContextCompressionWorkerPromptDetail>(
    `/api/context-compression/profiles/${encodeURIComponent(profileId)}/workers/${encodeURIComponent(workerName)}/prompt`,
    {
      method: "PUT",
      body,
    },
  )
}

export function resetContextCompressionWorkerPrompt(profileId: string, workerName: string) {
  return requestJson<ContextCompressionWorkerPromptDetail>(
    `/api/context-compression/profiles/${encodeURIComponent(profileId)}/workers/${encodeURIComponent(workerName)}/prompt/reset`,
    {
      method: "POST",
    },
  )
}

export type ContextCompressionQualityAnalysisText = {
  job_id: string
  status: string
  text: string
  native_history_markdown: string
  final_markdown: string
}

export function getContextCompressionQualityAnalysisText(jobId: string) {
  return requestJson<ContextCompressionQualityAnalysisText>(
    `/api/context-compression/jobs/${encodeURIComponent(jobId)}/quality-analysis-text`,
  )
}
