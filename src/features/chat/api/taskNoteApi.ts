import { requestJson } from "@/shared/api/httpClient"

export type LineRange = {
  start_line: number
  end_line: number
}

export type RawPromptEntry = string | { prompt: string; timestamp?: string }

export type MissionItem = {
  mission_id: string
  task_id: string
  scene_id?: string | null
  agent_instance_id: string
  title: string
  raw_prompts?: RawPromptEntry[] | null
  refined_requirement?: string | null
  status: "pending" | "in_progress" | "completed" | "abandoned"
  sort_order?: number
  created_at?: string
}

export type WorkspaceContextItem = {
  context_id: string
  task_id: string
  mission_id: string
  agent_instance_id: string
  source_type: "file" | "directory" | "web_search" | "url_context" | "terminal" | "other"
  description?: string | null
  path?: string | null
  line_ranges?: LineRange[] | null
  directory_structure?: string | null
  search_content?: string | null
  core_result_content?: string | null
  reference_links?: string[] | null
  url_list?: string[] | null
  core_content?: string | null
  command_id?: string | null
  important_content?: string | null
  content?: string | null
  created_at?: string
}

export type SolutionItem = {
  solution_id?: string
  task_id: string
  mission_id: string
  agent_instance_id: string
  solution_content: string
  solution_status: "active" | "superseded"
  created_at?: string
}

export type DecisionItem = {
  decision_id: string
  task_id: string
  mission_id: string
  agent_instance_id: string
  decision_content: string
  rationale: string
  alternatives?: string | null
  impact?: string | null
  decision_status: "active" | "superseded"
  created_at?: string
}

export type TodoItem = {
  todo_id: string
  task_id: string
  mission_id: string
  agent_instance_id: string
  priority: number
  todo_content: string
  status: "未开始" | "执行中" | "已完成"
  created_at?: string
}

export type ProgressItem = {
  progress_id?: string
  task_id: string
  mission_id: string
  agent_instance_id: string
  completed_summary: string
  current_work: string
  current_blockers?: string | null
  recent_validation?: string | null
  next_step: string
  handoff_notes?: string | null
  created_at?: string
}

export type DiscoveryItem = {
  discovery_id: string
  task_id: string
  mission_id: string
  agent_instance_id: string
  discovery_content: string
  impact: string
  source_type?: string | null
  source_path?: string | null
  line_ranges?: LineRange[] | null
  command_id?: string | null
  reference_url?: string | null
  created_at?: string
}

export type IssueItem = {
  issue_id: string
  task_id: string
  mission_id: string
  agent_instance_id: string
  issue_content: string
  impact: string
  status: "open" | "in_progress" | "blocked" | "resolved" | "wont_fix"
  next_action?: string | null
  closure_condition?: string | null
  resolution?: string | null
  source_type?: string | null
  command_id?: string | null
  created_at?: string
}

export type ArtifactItem = {
  artifact_id: string
  task_id: string
  mission_id?: string | null
  agent_instance_id: string
  type: "file_create" | "file_modify" | "file_delete" | "file_move" | "other"
  file_path?: string | null
  edits?: Array<Record<string, unknown>> | null
  content_lines?: string[] | null
  source_path?: string | null
  target_path?: string | null
  content?: string | null
  created_at?: string
}

export type ValidationItem = {
  validation_id: string
  task_id: string
  mission_id: string
  agent_instance_id: string
  target_type: "requirement" | "todo" | "artifact" | "external_state" | "other"
  target_record_id?: string | null
  validation_method: "automated_test" | "build" | "static_check" | "manual_check" | "user_acceptance"
  validation_scope: string
  conclusion: "passed" | "failed" | "partial" | "not_completed"
  uncovered_scope?: string | null
  validation_content: string
  source_type: string
  command_id?: string | null
  source_path?: string | null
  line_ranges?: LineRange[] | null
  created_at?: string
}

export type ExternalStateItem = {
  external_state_id: string
  task_id: string
  mission_id: string
  agent_instance_id: string
  target_type: "environment" | "service" | "database" | "external_api" | "process" | "other"
  target_identifier: string
  change_content: string
  current_state: string
  reversibility: "reversible" | "irreversible" | "unknown"
  rollback_info?: string | null
  command_id?: string | null
  created_at?: string
}

export type CommandItem = {
  command_id: string
  task_id: string
  agent_instance_id: string
  command_line: string
  created_at?: string
}

export type AgentRelationshipItem = {
  relationship_id: string
  task_id: string
  mission_id?: string | null
  agent_instance_id: string
  target_agent_type: "child" | "parent"
  target_agent_instance_id: string
  status: "unreleased" | "released"
  created_at?: string
}

export type AgentMessageItem = {
  message_id: string
  task_id: string
  mission_id?: string | null
  agent_instance_id: string
  target_agent_instance_id: string
  target_agent_type: "child" | "parent"
  message_type: "send" | "receive"
  message: string
  created_at?: string
}

export type RemoteAgentMessageItem = {
  remote_message_id: string
  task_id: string
  mission_id?: string | null
  agent_instance_id: string
  remote_agent_instance_id: string
  message_type: "send" | "receive"
  message: string
  created_at?: string
}

export type TaskNoteSnapshotData = {
  task_id: string
  agent_instance_id: string
  missions: MissionItem[]
  workspace_context: WorkspaceContextItem[]
  solution: SolutionItem | null
  decisions: DecisionItem[]
  todos: TodoItem[]
  progress: ProgressItem | null
  discoveries: DiscoveryItem[]
  issues: IssueItem[]
  artifacts: ArtifactItem[]
  validations: ValidationItem[]
  external_states: ExternalStateItem[]
  commands: CommandItem[]
  agent_relationships: AgentRelationshipItem[]
  agent_messages: AgentMessageItem[]
  remote_agent_messages: RemoteAgentMessageItem[]
}

export type TaskNoteResponse = {
  task_id: string
  agent_instance_id: string
  mission_id?: string | null
  snapshot: TaskNoteSnapshotData
  markdown: string
}

export async function fetchTaskNoteSnapshot(
  taskId: string,
  agentInstanceId: string,
  missionId?: string | null,
): Promise<TaskNoteResponse> {
  const query = missionId ? `?mission_id=${encodeURIComponent(missionId)}` : ""
  return requestJson<TaskNoteResponse>(
    `/api/agent-runtime/tasks/${encodeURIComponent(taskId)}/agents/${encodeURIComponent(agentInstanceId)}/note${query}`,
  )
}

/**
 * 判断当前 Task Note 快照中是否包含任何实质性的手记内容。
 * 用于驱动巡检面板宽度自适应：有内容时使用宽视图 (2W)，无内容时保持与 timeline 一致的紧凑宽度 (1W)。
 */
export function hasTaskNoteContent(snapshot?: TaskNoteSnapshotData | null): boolean {
  if (!snapshot) return false
  const missions = snapshot.missions ?? []
  const hasMission = missions.some(
    (m) =>
      Boolean(m.title) ||
      Boolean(m.refined_requirement) ||
      (Array.isArray(m.raw_prompts) && m.raw_prompts.length > 0),
  )
  const hasProgress = Boolean(
    snapshot.progress &&
      (snapshot.progress.current_work ||
        snapshot.progress.completed_summary ||
        snapshot.progress.current_blockers ||
        snapshot.progress.recent_validation ||
        snapshot.progress.handoff_notes),
  )
  const hasPlan = Boolean(
    snapshot.solution?.solution_content ||
      (snapshot.decisions && snapshot.decisions.length > 0) ||
      (snapshot.todos && snapshot.todos.length > 0),
  )
  const hasFacts = Boolean(
    (snapshot.workspace_context?.length ?? 0) +
      (snapshot.discoveries?.length ?? 0) +
      (snapshot.issues?.length ?? 0) >
      0,
  )
  const hasDelivery = Boolean(
    (snapshot.artifacts?.length ?? 0) +
      (snapshot.validations?.length ?? 0) +
      (snapshot.external_states?.length ?? 0) +
      (snapshot.commands?.length ?? 0) >
      0,
  )
  const hasCollaboration = Boolean(
    (snapshot.agent_relationships?.length ?? 0) +
      (snapshot.agent_messages?.length ?? 0) +
      (snapshot.remote_agent_messages?.length ?? 0) >
      0,
  )
  return (
    hasMission ||
    hasProgress ||
    hasPlan ||
    hasFacts ||
    hasDelivery ||
    hasCollaboration
  )
}
