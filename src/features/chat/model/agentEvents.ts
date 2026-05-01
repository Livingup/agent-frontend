export type TextFormat = "plain_text" | "markdown" | "json" | "diff"

export type EventVisibility = "conversation" | "activity" | "debug" | "hidden"

export type RunStatus = "created" | "running" | "paused" | "completed" | "failed" | "cancelled"

export type LoopDecision = "continue" | "pause" | "complete" | "terminate" | "fail"

export type AgentEventType =
  | "run_started"
  | "run_status_changed"
  | "run_completed"
  | "run_failed"
  | "run_cancelled"
  | "agent_turn_started"
  | "agent_turn_completed"
  | "tool_call_started"
  | "tool_call_progress"
  | "tool_call_completed"
  | "lifecycle_frontend_message"
  | "ask_user_requested"
  | "terminal_session_started"
  | "terminal_session_completed"
  | "terminal_output_delta"
  | "artifact_created"
  | "error_reported"
  | "plain_text_fallback"

export type AgentEvent<TPayload = unknown> = {
  event_id: string
  sequence: number
  type: AgentEventType
  schema_version: string
  created_at: string
  task_id: string
  thread_id?: string
  conversation_id?: string
  agent_instance_id?: string
  agent_definition_id?: string
  run_status?: RunStatus
  visibility: EventVisibility
  payload: TPayload
}

export type ToolCategory = "business" | "lifecycle" | "system"

export type ToolCallStartedPayload = {
  tool_call_id: string
  tool_name: string
  tool_source: "local" | "mcp"
  category: ToolCategory
  title: string
  description?: string
  arguments_preview?: Record<string, unknown>
  arguments_artifact_id?: string | null
  terminal_session_id?: string
  started_at: string
}

export type ToolCallProgressPayload = {
  tool_call_id: string
  message: string
  text_format: TextFormat
  progress?: {
    current: number
    total?: number
    unit?: string
  }
}

export type ToolCallCompletedPayload = {
  tool_call_id: string
  tool_name: string
  success: boolean
  execution_status: string
  loop_decision: LoopDecision
  duration_ms?: number
  result_preview?: Record<string, unknown> | null
  result_artifact_id?: string | null
  error?: {
    code?: string
    message: string
    details_preview?: string
  } | null
}

export type FrontendMessage = {
  text: string
  text_format: TextFormat
  channel?: string | null
  metadata?: Record<string, unknown>
}

export type LifecycleFrontendMessagePayload = {
  tool_call_id?: string
  lifecycle_action: "notify" | "pause" | "complete" | "terminate" | "fail"
  frontend_message: FrontendMessage
  loop_control: {
    decision: LoopDecision
    reason?: string | null
  }
}

export type AskUserRequestedPayload = {
  interaction_id: string
  tool_call_id?: string
  question: {
    text: string
    text_format: TextFormat
  }
  options: Array<{
    id: string
    label: string
    description?: string
  }>
  allow_free_text: boolean
  loop_control: {
    decision: "pause"
    reason?: string | null
  }
}

export type TerminalSessionStartedPayload = {
  terminal_session_id: string
  tool_call_id: string
  command_line: string
  cwd: string
  shell: string
  started_at: string
}

export type TerminalOutputDeltaPayload = {
  terminal_session_id: string
  tool_call_id: string
  stream: "stdout" | "stderr"
  chunk: string
  chunk_index: number
  encoding: string
}

export type TerminalSessionCompletedPayload = {
  terminal_session_id: string
  tool_call_id: string
  exit_code: number | null
  duration_ms: number
  stdout_bytes: number
  stderr_bytes: number
  completed_at: string
}

export function isEvent<TPayload>(event: AgentEvent, type: AgentEventType): event is AgentEvent<TPayload> {
  return event.type === type
}
