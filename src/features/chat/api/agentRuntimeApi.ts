import { requestJson } from "@/shared/api/httpClient"
import { SseClient } from "@/shared/api/sseClient"
import { AGENT_COMMUNICATION_EVENT_TYPES, type AgentEvent } from "@/features/chat/model/agentEvents"

export type AgentRuntimeTask = {
  task_id: string
  root_agent_instance_id: string
  agent_instance_ids: string[]
  status: string
  created_at: string
  updated_at: string
}

export type AgentRuntimeInstance = {
  instance_id: string
  task_id: string
  thread_id: string
  current_working_directory: string
  agent_definition_id: string
  llm_policy_group_id: string | null
  llm_policy_snapshot_json: Record<string, unknown>
  llm_provider_id: string
  llm_model_binding_id: string
  conversation_id: string | null
  trace_id: string
  status: string
  created_at: string
  updated_at: string
}

export type CreateRootAgentInstanceRequest = {
  thread_id: string
  current_working_directory: string
  agent_definition_id: string
  llm_policy_group_id?: string | null
  llm_provider_id?: string | null
  llm_model_binding_id?: string | null
  scene_id?: string | null
}

export type CreateRootAgentInstanceResponse = {
  task: AgentRuntimeTask
  root_agent_instance: AgentRuntimeInstance
}

export type SendAgentInstanceMessageRequest = {
  user_message: string
  client_message_id?: string | null
  render_options?: Record<string, unknown>
  request_overrides?: Record<string, unknown>
  communication_stream_id?: string | null
}

export type AgentMessageSubmissionResponse = {
  status: string
  task_id: string
  agent_instance_id: string
  conversation_id: string | null
  communication_stream_id: string
  event_stream_url: string
}

export type SwitchAgentInstanceLlmPolicyRequest = {
  llm_policy_group_id: string
}

export function createRootAgentInstance(body: CreateRootAgentInstanceRequest) {
  return requestJson<CreateRootAgentInstanceResponse>("/api/agent-runtime/root-instances", {
    method: "POST",
    body,
  })
}

export function sendAgentInstanceMessage(instanceId: string, body: SendAgentInstanceMessageRequest) {
  return requestJson<AgentMessageSubmissionResponse>(`/api/agent-runtime/instances/${encodeURIComponent(instanceId)}/messages`, {
    method: "POST",
    body,
  })
}

export function switchAgentInstanceLlmPolicy(instanceId: string, body: SwitchAgentInstanceLlmPolicyRequest) {
  return requestJson<AgentRuntimeInstance>(`/api/agent-runtime/instances/${encodeURIComponent(instanceId)}/llm-policy`, {
    method: "PATCH",
    body,
  })
}

export function createAgentCommunicationClient(
  eventStreamUrl: string,
  onEvent: (event: AgentEvent) => void,
  options: {
    getAfterSeq?: () => number
    onOpen?: () => void
    onError?: (error: Event) => void
  } = {},
) {
  return new SseClient<AgentEvent>({
    buildUrl: () => buildEventStreamUrl(eventStreamUrl, options.getAfterSeq?.() ?? 0),
    eventTypes: [...AGENT_COMMUNICATION_EVENT_TYPES],
    onEvent,
    onOpen: options.onOpen,
    onError: options.onError,
  })
}

function buildEventStreamUrl(baseUrl: string, afterSeq: number): string {
  if (!afterSeq || afterSeq <= 0) return baseUrl
  const separator = baseUrl.includes("?") ? "&" : "?"
  return `${baseUrl}${separator}after_seq=${afterSeq}`
}
