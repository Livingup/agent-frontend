import { requestJson } from "@/shared/api/httpClient"

export type LlmModelMetadata = {
  model_id: string
  group: string
  source: string
  context_window: number
  max_output_tokens: number
  compression_threshold: number | null
  supports_tool_calling: boolean
  supports_structured_output: boolean
  supported_input_modalities: string[]
  input_price_per_million?: number | null
  output_price_per_million?: number | null
  cache_creation_price_per_million?: number | null
  cache_read_price_per_million?: number | null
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
  support_openai_responses_compact?: boolean
  price_multiplier?: number | null
}

export type LlmProviderDefinition = {
  provider_id: string
  group: string
  provider_type: "custom" | "builtin" | string
  auth_type: "api_key" | "oauth" | string
  builtin: boolean
  managed: boolean
  api_base_url: string
  custom_headers: Record<string, string>
  api_keys: LlmApiKey[]
  retry: LlmRetryPolicy
  models: LlmProviderModelBinding[]
}

export type LlmExecutionPolicyCandidate = {
  id: string
  provider_id: string
  model_binding_id: string
  enabled: boolean
}

export type LlmExecutionPolicy = {
  policy_group_id: string
  name: string | null
  description: string | null
  group: string
  enabled: boolean
  unsupported_input_modality_strategy: string
  candidates: LlmExecutionPolicyCandidate[]
  enable_openai_responses_compact?: boolean
}

export type LlmModelMetadataBody = Omit<LlmModelMetadata, "model_id" | "source">
export type LlmProviderDefinitionBody = Omit<LlmProviderDefinition, "provider_id" | "provider_type" | "auth_type" | "builtin" | "managed">
export type LlmExecutionPolicyBody = Omit<LlmExecutionPolicy, "policy_group_id">

export type LlmRegistryMetadata = {
  api_formats: string[]
  input_modalities: string[]
  unsupported_input_modality_strategies: string[]
}

export type PersistenceInventoryItem = {
  item_id: string
  title: string
  scope: "user_global_reusable_config" | "machine_local_config" | "project_workspace_data" | "runtime_history_diagnostic_state" | string
  storage_medium: string
  storage_location: string
  persisted_data: string[]
  config_sections: string[]
  server_sync_candidate: boolean
  sync_recommendation: string
  rationale: string
  secret_handling: string | null
  migration_notes: string | null
}

export type SystemSettingsSnapshot = {
  config_path: string
  env_file_path: string | null
  raw_yaml: string
  raw_config: Record<string, unknown>
  section_names: string[]
  loaded_section_names: string[]
  watch_enabled: boolean
  persistence_inventory: PersistenceInventoryItem[]
}

export type ObjectStorageSettings = {
  gateway_provider: string
  object_storage_endpoint: string
  object_storage_region: string
  object_storage_bucket_name: string
  object_storage_public_base_url: string
  object_storage_object_key_prefix: string
  object_storage_access_key_id: string | null
  object_storage_access_key_secret: string | null
  object_storage_access_key_id_configured: boolean
  object_storage_access_key_secret_configured: boolean
  connect_timeout_seconds: number
  replace_base64_with_url: boolean
  db_path: string
  updated_at: string | null
}

export type ObjectStorageSettingsBody = {
  gateway_provider: string
  object_storage_endpoint: string
  object_storage_region: string
  object_storage_bucket_name: string
  object_storage_public_base_url: string
  object_storage_object_key_prefix: string
  object_storage_access_key_id?: string | null
  object_storage_access_key_secret?: string | null
  connect_timeout_seconds: number
  replace_base64_with_url: boolean
}

export type CloudUserConfigDatabaseSettings = {
  configured: boolean
  enabled: boolean
  backend: string
  host: string
  port: number
  database: string
  username: string
  sslmode: string
  connect_timeout_seconds: number
  password_configured: boolean
  updated_at: string | null
  bootstrap_db_path: string
  shared_config_snapshot_ready: boolean
  snapshot_updated_at: string | null
  snapshot_revision: number | null
  active_at_start: boolean
  effective_target_matches_saved: boolean
  restart_required: boolean
  warnings: string[]
}

export type CloudUserConfigDatabaseSettingsBody = {
  enabled: boolean
  backend: string
  host: string
  port: number
  database: string
  username: string
  password?: string | null
  sslmode: string
  connect_timeout_seconds: number
}

export type SkillSettings = {
  skills_dir: string
  db_path: string
  updated_at: string | null
}

export type ImageGenerationSettings = {
  llm_policy_group_id: string | null
  llm_policy_group_status: string
  llm_policy_group_status_message: string | null
  updated_at: string | null
}

export type ImageGenerationSettingsBody = {
  llm_policy_group_id?: string | null
}

export type WebToolPolicyCandidate = {
  id: string
  provider_id: string
  model_binding_id: string
  enabled: boolean
  protocol_id?: string | null
}

export type WebOfficialProtocol = {
  id: string
  name: string
  mode: string
  allowed_api_formats: string[]
  description: string
}

export type WebToolsSettings = {
  candidates: WebToolPolicyCandidate[]
  status: string
  status_message: string | null
  supported_api_formats: string[]
  supported_protocols?: WebOfficialProtocol[]
  updated_at: string | null
}

export type WebToolsTestResult = {
  success: boolean
  candidate_count: number
  protocol_id?: string | null
  provider_id?: string | null
  binding_id?: string | null
  model_id?: string | null
  model_alias?: string | null
  api_format?: string | null
  latency_ms: number
  result_preview?: string | null
  error_type?: string | null
  error_message?: string | null
}

export type WebToolsSettingsBody = {
  candidates: WebToolPolicyCandidate[]
}

export function getSystemSettings() {
  return requestJson<SystemSettingsSnapshot>("/api/system-settings")
}

export function getObjectStorageSettings() {
  return requestJson<ObjectStorageSettings>("/api/file-resources/object-storage-settings")
}

export function updateObjectStorageSettings(body: ObjectStorageSettingsBody) {
  return requestJson<ObjectStorageSettings>("/api/file-resources/object-storage-settings", {
    method: "PUT",
    body,
  })
}

export function getCloudUserConfigDatabaseSettings() {
  return requestJson<CloudUserConfigDatabaseSettings>("/api/runtime-bootstrap/database-settings")
}

export function updateCloudUserConfigDatabaseSettings(body: CloudUserConfigDatabaseSettingsBody) {
  return requestJson<CloudUserConfigDatabaseSettings>("/api/runtime-bootstrap/database-settings", {
    method: "PUT",
    body,
  })
}

export function getSkillSettings() {
  return requestJson<SkillSettings>("/api/skills/settings")
}

export function updateSkillSettings(body: { skills_dir: string }) {
  return requestJson<SkillSettings>("/api/skills/settings", {
    method: "PUT",
    body,
  })
}

export type LanAccessSettings = {
  enabled: boolean
  configured_host: string
  configured_host_token: string
  active_host: string
  service_port: number
  config_path: string
  restart_required: boolean
  updated_at: string | null
}

export type LanAccessSettingsBody = {
  enabled: boolean
}

export function getLanAccessSettings() {
  return requestJson<LanAccessSettings>("/api/machine-network/lan-access")
}

export function updateLanAccessSettings(body: LanAccessSettingsBody) {
  return requestJson<LanAccessSettings>("/api/machine-network/lan-access", {
    method: "PUT",
    body,
  })
}

export function getLlmRegistryMetadata() {
  return requestJson<LlmRegistryMetadata>("/api/llm-registry/metadata")
}

export function getImageGenerationLlmRegistryMetadata() {
  return requestJson<LlmRegistryMetadata>("/api/image-generation/llm-registry/metadata")
}

export function listLlmModels() {
  return requestJson<LlmModelMetadata[]>("/api/llm-registry/models")
}

export function listImageGenerationLlmModels() {
  return requestJson<LlmModelMetadata[]>("/api/image-generation/llm-registry/models")
}

export function listImageGenerationResponsesModelOptions() {
  return requestJson<LlmModelMetadata[]>("/api/image-generation/responses-model-options")
}

export function listLlmProviders() {
  return requestJson<LlmProviderDefinition[]>("/api/llm-registry/providers")
}

export function listImageGenerationLlmProviders() {
  return requestJson<LlmProviderDefinition[]>("/api/image-generation/llm-registry/providers")
}

export function listLlmExecutionPolicies() {
  return requestJson<LlmExecutionPolicy[]>("/api/llm-registry/execution-policies")
}

export function listImageGenerationLlmExecutionPolicies() {
  return requestJson<LlmExecutionPolicy[]>("/api/image-generation/llm-registry/execution-policies")
}

export function saveLlmExecutionPolicy(policyGroupId: string, body: LlmExecutionPolicyBody) {
  return requestJson<LlmExecutionPolicy>(`/api/llm-registry/execution-policies/${encodeURIComponent(policyGroupId)}`, {
    method: "PUT",
    body,
  })
}

export function saveImageGenerationLlmExecutionPolicy(policyGroupId: string, body: LlmExecutionPolicyBody) {
  return requestJson<LlmExecutionPolicy>(`/api/image-generation/llm-registry/execution-policies/${encodeURIComponent(policyGroupId)}`, {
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

export function saveImageGenerationLlmModel(modelId: string, body: LlmModelMetadataBody) {
  return requestJson<LlmModelMetadata>(`/api/image-generation/llm-registry/models/${encodeURIComponent(modelId)}`, {
    method: "PUT",
    body,
  })
}

export function deleteLlmModel(modelId: string) {
  return requestJson<null>(`/api/llm-registry/models/${encodeURIComponent(modelId)}`, { method: "DELETE" })
}

export function deleteImageGenerationLlmModel(modelId: string) {
  return requestJson<null>(`/api/image-generation/llm-registry/models/${encodeURIComponent(modelId)}`, { method: "DELETE" })
}

export function saveLlmProvider(providerId: string, body: LlmProviderDefinitionBody) {
  return requestJson<LlmProviderDefinition>(`/api/llm-registry/providers/${encodeURIComponent(providerId)}`, {
    method: "PUT",
    body,
  })
}

export function saveImageGenerationLlmProvider(providerId: string, body: LlmProviderDefinitionBody) {
  return requestJson<LlmProviderDefinition>(`/api/image-generation/llm-registry/providers/${encodeURIComponent(providerId)}`, {
    method: "PUT",
    body,
  })
}

export function deleteLlmProvider(providerId: string) {
  return requestJson<null>(`/api/llm-registry/providers/${encodeURIComponent(providerId)}`, { method: "DELETE" })
}

export function deleteImageGenerationLlmProvider(providerId: string) {
  return requestJson<null>(`/api/image-generation/llm-registry/providers/${encodeURIComponent(providerId)}`, { method: "DELETE" })
}

export function deleteLlmExecutionPolicy(policyGroupId: string) {
  return requestJson<null>(`/api/llm-registry/execution-policies/${encodeURIComponent(policyGroupId)}`, { method: "DELETE" })
}

export function deleteImageGenerationLlmExecutionPolicy(policyGroupId: string) {
  return requestJson<null>(`/api/image-generation/llm-registry/execution-policies/${encodeURIComponent(policyGroupId)}`, { method: "DELETE" })
}

export function getImageGenerationSettings() {
  return requestJson<ImageGenerationSettings>("/api/image-generation/settings")
}

export function updateImageGenerationSettings(body: ImageGenerationSettingsBody) {
  return requestJson<ImageGenerationSettings>("/api/image-generation/settings", {
    method: "PUT",
    body,
  })
}

export function getWebToolsSettings() {
  return requestJson<WebToolsSettings>("/api/web-tools/settings")
}

export function updateWebToolsSettings(body: WebToolsSettingsBody) {
  return requestJson<WebToolsSettings>("/api/web-tools/settings", {
    method: "PUT",
    body,
  })
}

export function testWebToolsSettings() {
  return requestJson<WebToolsTestResult>("/api/web-tools/test", {
    method: "POST",
  })
}


export type LlmClientSettings = {
  response_header_timeout_minutes: number
  stream_idle_timeout_minutes: number
  updated_at?: string | null
}

export type LlmClientSettingsBody = {
  response_header_timeout_minutes: number
  stream_idle_timeout_minutes: number
}

export function getLlmClientSettings() {
  return requestJson<LlmClientSettings>("/api/llm-client/settings")
}

export function updateLlmClientSettings(body: LlmClientSettingsBody) {
  return requestJson<LlmClientSettings>("/api/llm-client/settings", {
    method: "PUT",
    body,
  })
}
