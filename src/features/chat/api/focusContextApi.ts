import { HttpError, requestJson } from "@/shared/api/httpClient"
import { isRuntimeAuthInvalidError } from "@/shared/api/runtimeAuthInvalidation"

export type FocusConclusionHistoryDto = {
  segment_id: string
  outcome: "solved" | "unsolvable" | "obsolete" | "shelved"
  conclusion: string
}
export type FocusProblemDto = {
  problem_id: string
  title: string
  parent_id: string | null
  state: "open" | "shelved" | "closed"
  outcome: "solved" | "unsolvable" | "obsolete" | "shelved" | null
  conclusion?: string | null
  conclusion_history?: FocusConclusionHistoryDto[]
  compaction: "none" | "pending" | "running" | "applied" | "failed"
  tokens_before: number | null
  tokens_after: number | null
  error: string | null
}
export type FocusSnapshotDto = {
  task_id: string
  agent_instance_id: string
  conversation_id: string | null
  session_version: number
  total: number
  problems: FocusProblemDto[]
}
export const FOCUS_PAGE_LIMIT = 500
export const focusContextKeys = {
  all: ["focus-context"] as const,
  detail: (taskId?: string | null, agentInstanceId?: string | null) =>
    ["focus-context", taskId ?? null, agentInstanceId ?? null] as const,
}
export async function fetchFocusSnapshot(taskId: string, agentInstanceId: string): Promise<FocusSnapshotDto> {
  const data = await requestJson<FocusSnapshotDto>(
    `/api/agent-runtime/tasks/${encodeURIComponent(taskId)}/agents/${encodeURIComponent(agentInstanceId)}/focus?offset=0&limit=${FOCUS_PAGE_LIMIT}`,
  )
  const problems = Array.isArray(data.problems) ? data.problems : []
  return { ...data, problems, total: typeof data.total === "number" ? data.total : problems.length }
}
export type FocusContextErrorKind = "storage_unavailable" | "agent_not_found" | "other"
export function classifyFocusContextError(error: unknown): FocusContextErrorKind {
  if (error instanceof HttpError) {
    if (error.status === 503) return "storage_unavailable"
    if (error.status === 404) return "agent_not_found"
  }
  return "other"
}
export function shouldRetryFocusContextQuery(failureCount: number, error: unknown): boolean {
  if (isRuntimeAuthInvalidError(error) || classifyFocusContextError(error) === "agent_not_found") return false
  return failureCount < 1
}
