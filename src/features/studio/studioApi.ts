import { requestJson } from "@/shared/api/httpClient"

export type AgentDefinition = {
  agent_id: string
  name: string | null
  description: string | null
  group: string
  system_prompt: Array<Record<string, string>>
  tool_ids: string[]
  mcp_tools: Array<Record<string, unknown>>
  skill_ids: string[]
  available_sub_agent_ids: string[]
  builtin_background_agent: boolean
  disabled: boolean
}

export type SkillInfo = {
  skill_id: string
  name: string
  description: string
  directory_path: string
  license: string | null
  compatibility: string | null
  metadata: Record<string, string>
  allowed_tools: string | null
}

export type McpServiceSummary = {
  service_id: string
  name: string
  description: string | null
  transport_type: string
  enabled: boolean
  connected: boolean
}

export type PromptSnippet = {
  name: string
  text: string
  category: string
}

export type ToolSummary = {
  tool_name: string
  description: string
  group: string
  wiki: string | null
  category: "business" | "lifecycle" | "system"
  always_enabled: boolean
  allowed_loop_decisions: string[]
}

export function listAgents() {
  return requestJson<AgentDefinition[]>("/api/agents")
}

export function listSkills() {
  return requestJson<SkillInfo[]>("/api/skills")
}

export function listMcpServices() {
  return requestJson<McpServiceSummary[]>("/api/mcp-config/")
}

export function listPromptSnippets() {
  return requestJson<PromptSnippet[]>("/api/prompt-snippets/")
}

export function createPromptSnippet(body: { name: string; text: string; category?: string }) {
  return requestJson<PromptSnippet>("/api/prompt-snippets/", { method: "POST", body })
}

export function updatePromptSnippet(
  currentName: string,
  body: { new_name?: string; new_text?: string; new_category?: string },
) {
  return requestJson<PromptSnippet>(`/api/prompt-snippets/${encodeURIComponent(currentName)}`, {
    method: "PUT",
    body,
  })
}

export function deletePromptSnippet(name: string) {
  return requestJson<null>(`/api/prompt-snippets/${encodeURIComponent(name)}`, { method: "DELETE" })
}

export function listTools() {
  return requestJson<ToolSummary[]>("/api/tools/")
}
