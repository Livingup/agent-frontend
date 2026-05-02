import { requestJson } from "@/shared/api/httpClient"

export type LlmModelMetadata = {
  model_id: string
  name: string
  context_window: number
  max_output_tokens: number
  compression_threshold: number | null
  supports_tool_calling: boolean
  supports_structured_output: boolean
  supported_input_modalities: string[]
}

export type LlmProviderDefinition = {
  provider_id: string
  name: string | null
  api_base_url: string
  custom_headers: Record<string, string>
  api_keys: Array<Record<string, unknown>>
  retry: Record<string, unknown>
  models: Array<Record<string, unknown>>
}

export function listLlmModels() {
  return requestJson<LlmModelMetadata[]>("/api/llm-registry/models")
}

export function listLlmProviders() {
  return requestJson<LlmProviderDefinition[]>("/api/llm-registry/providers")
}
