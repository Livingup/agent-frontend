import { requestJson } from "@/shared/api/httpClient"

export type ContextCompressionPolicyStatus =
  | "valid"
  | "not_configured"
  | "missing"
  | "disabled"
  | "error"
  | string

export type ContextCompressionActiveCandidate = {
  provider_id: string
  model_binding_id: string
  model_id: string
  model_alias: string
}

export type ContextCompressionSettings = {
  enabled: boolean
  llm_policy_group_id: string | null
  llm_policy_group_status: ContextCompressionPolicyStatus
  llm_policy_group_status_message: string | null
  active_candidate: ContextCompressionActiveCandidate | null
  updated_at: string | null
}

export type ContextCompressionSettingsUpdateBody = {
  llm_policy_group_id?: string | null
}

export type ObserverPromptDetail = {
  template_id: string
  name: string
  prompt_text: string
  tools: string[]
  tool_count: number
  updated_at: string | null
}

/** 获取上下文观察者策略与运行时设置 */
export function getContextCompressionSettings() {
  return requestJson<ContextCompressionSettings>("/api/context-compression/settings")
}

/** 更新上下文观察者绑定的 LLM 执行策略组 */
export function updateContextCompressionSettings(body: ContextCompressionSettingsUpdateBody) {
  return requestJson<ContextCompressionSettings>("/api/context-compression/settings", {
    method: "PUT",
    body,
  })
}

/** 获取当前生效的 Task Note 观察者通用系统提示词全文与工具元数据 */
export function getObserverPrompt() {
  return requestJson<ObserverPromptDetail>("/api/context-compression/observer-prompt")
}
