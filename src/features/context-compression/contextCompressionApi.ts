import { requestJson } from "@/shared/api/httpClient"

/** 上下文压缩仅保留 native_multimodal_history；不再有模式切换。 */
export type ContextCompressionInputMode = "native_multimodal_history"

export const CONTEXT_COMPRESSION_INPUT_MODE: ContextCompressionInputMode =
  "native_multimodal_history"

export type ContextCompressionPromptStatus = {
  use_default: boolean
  updated_at: string | null
}

export type ContextCompressionWorkerGroup = "section" | "final_assembly" | "final_verification"

export type ContextCompressionWorker = {
  name: string
  title: string
  description: string
  group: ContextCompressionWorkerGroup
  group_label: string
  prompt_status: Partial<Record<ContextCompressionInputMode, ContextCompressionPromptStatus>>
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
  llm_policy_group_id: string | null
  llm_policy_group_status: ContextCompressionPolicyStatus
  llm_policy_group_status_message: string | null
}

export type ContextCompressionSettingsUpdateBody = {
  llm_policy_group_id: string | null
}

export type ContextCompressionWorkerPromptDetail = {
  worker_name: string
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

export function listContextCompressionWorkers() {
  return requestJson<ContextCompressionWorker[]>("/api/context-compression/workers")
}

export function getContextCompressionWorkerPrompt(workerName: string) {
  return requestJson<ContextCompressionWorkerPromptDetail>(
    `/api/context-compression/workers/${encodeURIComponent(workerName)}/prompts/${encodeURIComponent(CONTEXT_COMPRESSION_INPUT_MODE)}`,
  )
}

export function updateContextCompressionWorkerPrompt(
  workerName: string,
  body: ContextCompressionWorkerPromptUpdateBody,
) {
  return requestJson<ContextCompressionWorkerPromptDetail>(
    `/api/context-compression/workers/${encodeURIComponent(workerName)}/prompts/${encodeURIComponent(CONTEXT_COMPRESSION_INPUT_MODE)}`,
    {
      method: "PUT",
      body,
    },
  )
}

export function resetContextCompressionWorkerPrompt(workerName: string) {
  return requestJson<ContextCompressionWorkerPromptDetail>(
    `/api/context-compression/workers/${encodeURIComponent(workerName)}/prompts/${encodeURIComponent(CONTEXT_COMPRESSION_INPUT_MODE)}/reset`,
    {
      method: "POST",
    },
  )
}
