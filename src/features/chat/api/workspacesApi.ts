import { requestJson } from "@/shared/api/httpClient"
import type { WorkspaceNode } from "@/features/chat/components/WorkspaceTree"

export type WorkspaceTreeRequest = {
  directory_path: string
  max_depth?: number
  max_entries_per_directory?: number
}

export type WorkspaceTreeResponse = {
  name: string
  path: string
  children: WorkspaceNode[]
}

export function loadWorkspaceTree(body: WorkspaceTreeRequest) {
  return requestJson<WorkspaceTreeResponse>("/api/workspaces/tree", {
    method: "POST",
    body,
  })
}
