import { requestJson } from "@/shared/api/httpClient"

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
  llm_provider_id?: string | null
  llm_model_binding_id?: string | null
}

export type CreateRootAgentInstanceResponse = {
  task: AgentRuntimeTask
  root_agent_instance: AgentRuntimeInstance
}

export type SendAgentInstanceMessageRequest = {
  user_message: string
  render_options?: Record<string, unknown>
  request_overrides?: Record<string, unknown>
  communication_stream_id?: string | null
}

export type AgentExecutionResponse = {
  task_id: string
  agent_instance_id: string
  conversation_id: string
  trace_file_path: string
  communication_stream_id: string | null
  assistant_message_text: string | null
}

export function createRootAgentInstance(body: CreateRootAgentInstanceRequest) {
  return requestJson<CreateRootAgentInstanceResponse>("/api/agent-runtime/root-instances", {
    method: "POST",
    body,
  })
}

export function sendAgentInstanceMessage(instanceId: string, body: SendAgentInstanceMessageRequest) {
  return requestJson<AgentExecutionResponse>(`/api/agent-runtime/instances/${encodeURIComponent(instanceId)}/messages`, {
    method: "POST",
    body,
  })
}
