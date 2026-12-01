export type LaspInstanceState =
  | "idle_empty"
  | "executing"
  | "waiting_input"
  | "waiting_interaction"
  | "disconnected"

export type LaspAgentDescriptor = {
  agent_id: string
  name: string
  description?: string | null
}

export type RegisteredLaspClient = {
  client_id: string
  client_type: string
  capabilities: {
    can_create?: boolean
    can_reset?: boolean
    can_delete?: boolean
    can_interrupt?: boolean
    can_respond_interaction?: boolean
    attachments?: {
      kinds?: string[]
      max_count?: number
      max_total_bytes?: number
    }
    [key: string]: unknown
  }
  agents: LaspAgentDescriptor[]
  online: boolean
  connected_at?: string | null
  updated_at?: string | null
  last_error?: string | null
}

export type ManagedLaspInstance = {
  instance_id: string
  client_id: string
  client_type: string
  agent_id: string
  agent_name: string
  workspace_path: string
  nickname?: string | null
  task_summary?: string | null
  active_epoch: number
  acked_seq: number
  state: LaspInstanceState
  deleted: boolean
  created_at?: string | null
  updated_at?: string | null
}

export type HubAttachmentRef = {
  kind: "image" | "pdf"
  url: string
  name?: string | null
  mime_type?: string | null
  attachment_id?: string | null
  size_bytes?: number | null
}

export type HubTextFormat = "plain_text" | "markdown" | "html"

export type HubInteractionOption = {
  option_id: string
  label: string
  description?: string | null
}

export type HubInteractionQuestion = {
  question_id: string
  prompt: string
  text_format?: HubTextFormat
  is_multi_select: boolean
  allow_write_in: boolean
  allow_skip?: boolean | null
  write_in_placeholder?: string | null
  options: HubInteractionOption[]
}

export type HubInteractionResolution = "submitted" | "skipped" | "external" | "expired"

export type HubInteractionAnswerPayload = {
  question_id: string
  selected_option_ids: string[]
  write_in_text: string | null
  skipped?: boolean
}

export type InteractionSubmissionPhase = "idle" | "submitting" | "unknown" | "error"

export type InteractionSubmissionState = {
  phase: InteractionSubmissionPhase
  requestId: string
  lastAction: "submit" | "skip"
  draftAnswers: HubInteractionAnswerPayload[]
  errorCode?: string | null
  errorMessage?: string | null
}

export type HubGroupMessage = {
  entry_id: string
  role: "user" | "assistant" | "router" | "interaction" | "system"
  kind: string
  source: string
  content: string
  created_at: string
  instance_id?: string | null
  client_id?: string | null
  client_type?: string | null
  workspace_path?: string | null
  agent_name?: string | null
  nickname?: string | null
  epoch?: number | null
  seq?: number | null
  order_ns?: number | null
  attachments: HubAttachmentRef[]
  interaction_id?: string | null
  interaction_subtype?: string | null
  interaction_options: string[]
  interaction_questions?: HubInteractionQuestion[]
  interaction_allow_skip?: boolean
  interaction_timeout_seconds?: number | null
  interaction_expires_at?: string | null
  interaction_resolved: boolean
  interaction_resolution?: HubInteractionResolution | null
  interaction_resolved_summary?: string | null
  interaction_answers?: HubInteractionAnswerPayload[]
  target_instance_id?: string | null
  routed_by_steward: boolean
  routing_summary?: string | null
  text_format?: HubTextFormat
}

export type HubDispatchMode = "router" | "direct"

export type HubDispatchState =
  | "queued"
  | "routing"
  | "waiting_clarification"
  | "queued_send"
  | "sending"
  | "send_failed"
  | "routing_failed"

export type HubDispatchBindType = "verbatim" | "adjusted"

export type HubRoutingClarificationField =
  | "target_instance"
  | "client_id"
  | "agent_id"
  | "workspace_path"

export type HubRoutingClarificationCandidateInstance = {
  instance_id: string
  title: string
  client_id: string
  client_type: string
  agent_id: string
  agent_name: string
  workspace_path: string
  task_summary?: string | null
}

export type HubRoutingClarificationCandidateClient = {
  client_id: string
  client_type: string
  online?: boolean
  agents: LaspAgentDescriptor[]
  known_workspaces?: string[]
}

export type HubRoutingClarificationRequest = {
  clarification_id: string
  kind?: "route_clarification" | "tool_authorization"
  tool_name?: "reset_instance" | "delete_instance"
  operation_type?: "reset" | "delete"
  force_abort?: boolean
  target_instance?: {
    instance_id: string
    title: string
    task_summary?: string | null
    client_id: string
    client_type: string
    workspace_path: string
  } | null
  reason: string
  missing_fields: HubRoutingClarificationField[]
  allow_new_instance: boolean
  allow_custom_workspace: boolean
  fixed_client_id?: string | null
  fixed_agent_id?: string | null
  fixed_workspace_path?: string | null
  proposed_nickname?: string | null
  proposed_task_summary?: string | null
  candidate_instances: HubRoutingClarificationCandidateInstance[]
  candidate_clients: HubRoutingClarificationCandidateClient[]
  workspace_suggestions: string[]
  created_at?: string
}

export type HubRoutingClarificationResponse = {
  clarification_id?: string | null
  action: "select_instance" | "create_instance" | "approve_tool" | "reject_tool"
  target_instance_id?: string | null
  client_id?: string | null
  agent_id?: string | null
  workspace_path?: string | null
  nickname?: string | null
  rejection_reason?: string | null
  operation_type?: "reset" | "delete"
  approved?: boolean
  rejected_by_user?: boolean
  executed?: boolean
  submitted_at?: string
}

export type HubPendingDispatch = {
  dispatch_id: string
  seq_no: number
  sub_index: number
  mode: HubDispatchMode
  state: HubDispatchState
  client_msg_id: string
  raw_content: string
  router_instruction?: string | null
  attachments: HubAttachmentRef[]
  target_instance_id?: string | null
  target_client_id?: string | null
  target_client_type?: string | null
  target_workspace_path?: string | null
  target_agent_name?: string | null
  target_nickname?: string | null
  bind_type?: HubDispatchBindType | null
  resolved_content?: string | null
  pending_task_summary?: string | null
  pending_nickname?: string | null
  include_attachments: boolean
  clarification_request?: HubRoutingClarificationRequest | null
  clarification_response?: HubRoutingClarificationResponse | null
  error_code?: string | null
  error_message?: string | null
  created_at: string
  updated_at: string
}

export type HubSystemErrorNotice = {
  error_id: string
  dispatch_id: string
  stage: "routing" | "send"
  error_code: string
  message: string
  target_instance_id?: string | null
  target_label?: string | null
  created_at: string
}

export type HubComposerDraftRestore = {
  raw_content: string
  router_instruction?: string | null
  attachments: HubAttachmentRef[]
  mode: HubDispatchMode
  target_instance_id?: string | null
}

export type LaspHubSettings = {
  router_llm_policy_group_id: string | null
  api_key_configured: boolean
  api_key_preview: string
  api_key?: string | null
  require_api_key_on_loopback: boolean
  updated_at?: string | null
}

export type HubGroupMessagePageMeta = {
  has_more: boolean
  next_before_order_ns: number | null
  next_before_entry_id: string | null
}

export type HubGroupMessagePage = HubGroupMessagePageMeta & {
  messages: HubGroupMessage[]
}

export type LaspHubSnapshot = {
  stream_id: string
  event_stream_url: string
  settings: LaspHubSettings
  clients: RegisteredLaspClient[]
  instances: ManagedLaspInstance[]
  messages: HubGroupMessage[]
  message_page?: HubGroupMessagePageMeta
  dispatches?: HubPendingDispatch[]
  limits: {
    max_attachments_per_message: number
    max_attachment_total_bytes: number
  }
}

export type LaspClientSettings = {
  enabled: boolean
  use_local_hub: boolean
  registry_url: string
  api_key_configured: boolean
  api_key?: string | null
  client_id: string
  updated_at?: string | null
}

export type LaspClientStatus = {
  enabled: boolean
  use_local_hub: boolean
  running: boolean
  connected: boolean
  client_id: string
  registry_url: string
  ws_endpoint?: string | null
  last_error?: string | null
  last_connected_at?: string | null
  last_disconnected_at?: string | null
  reconnect_attempt: number
  managed_count: number
  exposed_agent_count: number
}

export type ClientProjectGroup = {
  workspace_path: string
  short_name: string
  instances: ManagedLaspInstance[]
}

export type ClientTreeNode = {
  client: RegisteredLaspClient
  projects: ClientProjectGroup[]
}
