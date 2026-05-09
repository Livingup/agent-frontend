import { requestJson } from "@/shared/api/httpClient"

export type Project = {
  project_id: string
  name: string
  workspace_path: string
  created_at: string
  last_opened_at: string
  metadata: Record<string, unknown>
}

export type Scene = {
  scene_id: string
  project_id: string
  name: string
  description: string
  status: string
  bound_agent_definition_id: string
  created_at: string
  last_active_at: string
  bound_root_conversation_id: string | null
  metadata: Record<string, unknown>
}

export type OpenOrCreateProjectBody = {
  workspace_path: string
  name?: string | null
}

export type CreateSceneBody = {
  project_id: string
  name: string
  bound_agent_definition_id: string
  description?: string
  metadata?: Record<string, unknown> | null
}

export type UpdateSceneBody = Partial<{
  name: string
  description: string
  status: string
  metadata: Record<string, unknown> | null
}>

export function listProjects() {
  return requestJson<Project[]>("/api/scene/projects")
}

export function openOrCreateProject(body: OpenOrCreateProjectBody) {
  return requestJson<Project>("/api/scene/projects/open-or-create", { method: "POST", body })
}

export function listScenesByProject(projectId: string) {
  return requestJson<Scene[]>(`/api/scene/projects/${encodeURIComponent(projectId)}/scenes`)
}

export function createScene(body: CreateSceneBody) {
  return requestJson<Scene>("/api/scene/scenes", { method: "POST", body })
}

export function getScene(sceneId: string) {
  return requestJson<Scene>(`/api/scene/scenes/${encodeURIComponent(sceneId)}`)
}

export function updateScene(sceneId: string, body: UpdateSceneBody) {
  return requestJson<Scene>(`/api/scene/scenes/${encodeURIComponent(sceneId)}`, { method: "PATCH", body })
}

export function touchScene(sceneId: string) {
  return requestJson<Scene>(`/api/scene/scenes/${encodeURIComponent(sceneId)}/touch`, { method: "POST" })
}

export function deleteScene(sceneId: string) {
  return requestJson<void>(`/api/scene/scenes/${encodeURIComponent(sceneId)}`, { method: "DELETE" })
}
