import { requestJson } from "@/shared/api/httpClient"

export type LlmModelMetadata = {
  model_id: string
  group: string
  context_window: number
  max_output_tokens: number
  compression_threshold: number | null
  supports_tool_calling: boolean
  supports_structured_output: boolean
  supported_input_modalities: string[]
}

export type LlmApiKey = {
  key: string
  name: string | null
}

export type LlmRetryPolicy = {
  max_retries_per_key: number
  initial_delay_seconds: number
  max_delay_seconds: number
  retryable_status_codes: number[]
}

export type LlmProviderModelBinding = {
  id: string
  model_id: string
  model_alias: string
  api_format: string
  tool_choice: string | null
  thinking: string | null
  custom_request_params: string | null
  api_base_url: string | null
  custom_headers: Record<string, string>
  api_keys: LlmApiKey[]
}

export type LlmProviderDefinition = {
  provider_id: string
  group: string
  api_base_url: string
  custom_headers: Record<string, string>
  api_keys: LlmApiKey[]
  retry: LlmRetryPolicy
  models: LlmProviderModelBinding[]
}

export type LlmExecutionFailurePolicy = {
  failover_on_status_codes: number[]
  failover_on_error_types: string[]
  failover_on_auth_error: boolean
  failover_on_context_length_error: boolean
  max_candidates_per_request: number
}

export type LlmExecutionPolicyCandidate = {
  id: string
  provider_id: string
  model_binding_id: string
  enabled: boolean
  priority: number
}

export type LlmExecutionPolicy = {
  policy_group_id: string
  name: string | null
  description: string | null
  group: string
  enabled: boolean
  strategy: string
  failure_policy: LlmExecutionFailurePolicy
  candidates: LlmExecutionPolicyCandidate[]
}

export type LlmModelMetadataBody = Omit<LlmModelMetadata, "model_id">
export type LlmProviderDefinitionBody = Omit<LlmProviderDefinition, "provider_id">
export type LlmExecutionPolicyBody = Omit<LlmExecutionPolicy, "policy_group_id">

export type LlmRegistryMetadata = {
  api_formats: string[]
  input_modalities: string[]
}

export type SystemSettingsSnapshot = {
  config_path: string
  env_file_path: string | null
  raw_yaml: string
  raw_config: Record<string, unknown>
  section_names: string[]
  loaded_section_names: string[]
  watch_enabled: boolean
}

export function getSystemSettings() {
  return requestJson<SystemSettingsSnapshot>("/api/system-settings")
}

export function getLlmRegistryMetadata() {
  return requestJson<LlmRegistryMetadata>("/api/llm-registry/metadata")
}

export function listLlmModels() {
  return requestJson<LlmModelMetadata[]>("/api/llm-registry/models")
}

export function listLlmProviders() {
  return requestJson<LlmProviderDefinition[]>("/api/llm-registry/providers")
}

export function listLlmExecutionPolicies() {
  return requestJson<LlmExecutionPolicy[]>("/api/llm-registry/execution-policies")
}

export function saveLlmExecutionPolicy(policyGroupId: string, body: LlmExecutionPolicyBody) {
  return requestJson<LlmExecutionPolicy>(`/api/llm-registry/execution-policies/${encodeURIComponent(policyGroupId)}`, {
    method: "PUT",
    body,
  })
}

export function saveLlmModel(modelId: string, body: LlmModelMetadataBody) {
  return requestJson<LlmModelMetadata>(`/api/llm-registry/models/${encodeURIComponent(modelId)}`, {
    method: "PUT",
    body,
  })
}

export function deleteLlmModel(modelId: string) {
  return requestJson<null>(`/api/llm-registry/models/${encodeURIComponent(modelId)}`, { method: "DELETE" })
}

export function saveLlmProvider(providerId: string, body: LlmProviderDefinitionBody) {
  return requestJson<LlmProviderDefinition>(`/api/llm-registry/providers/${encodeURIComponent(providerId)}`, {
    method: "PUT",
    body,
  })
}

export function deleteLlmProvider(providerId: string) {
  return requestJson<null>(`/api/llm-registry/providers/${encodeURIComponent(providerId)}`, { method: "DELETE" })
}

export function deleteLlmExecutionPolicy(policyGroupId: string) {
  return requestJson<null>(`/api/llm-registry/execution-policies/${encodeURIComponent(policyGroupId)}`, { method: "DELETE" })
}
