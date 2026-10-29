import { requestJson } from "@/shared/api/httpClient"

export type ContextCompressionSettings = {
  enabled: boolean
  llm_policy_group_id: string | null
  openai_responses_compaction_policy_group_id: string | null
  updated_at: string | null
}

export type ContextCompressionSettingsUpdateBody = {
  llm_policy_group_id?: string | null
  openai_responses_compaction_policy_group_id?: string | null
}

export type InnerBrainPromptDetail = {
  prompt_text: string
  prompt_version: string
}

/** 获取上下文内脑策略设置 */
export function getContextCompressionSettings() {
  return requestJson<ContextCompressionSettings>("/api/context-compression/settings")
}

/** 更新上下文内脑绑定的 LLM 执行策略组 */
export function updateContextCompressionSettings(body: ContextCompressionSettingsUpdateBody) {
  return requestJson<ContextCompressionSettings>("/api/context-compression/settings", {
    method: "PUT",
    body,
  })
}

/** 获取内脑系统提示词 */
export function getInnerBrainPrompt() {
  return requestJson<InnerBrainPromptDetail>("/api/context-compression/inner-brain-prompt")
}
