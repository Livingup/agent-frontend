import type { ChatMessage, QueuedUserMessage, TerminalSession } from "@/features/chat/model/chatTypes"

export const UNASSIGNED_AGENT_SCOPE_ID = "__all__"

export type ChatAgentScope = {
  sceneId: string
  agentInstanceId: string | null
  rootAgentInstanceId: string | null
  scopeId: string
}

export function chatAgentScopeId(sceneId: string, agentInstanceId: string | null | undefined): string {
  return `${sceneId}:${agentInstanceId ?? UNASSIGNED_AGENT_SCOPE_ID}`
}

export function resolveChatAgentScopeAgentInstanceId(
  agentInstanceId: string | null | undefined,
  rootAgentInstanceId: string | null | undefined,
 ): string | null {
  return agentInstanceId ?? rootAgentInstanceId ?? null
}

export function chatAgentRuntimeScopeId(
  sceneId: string,
  agentInstanceId: string | null | undefined,
  rootAgentInstanceId: string | null | undefined,
 ): string {
  return chatAgentScopeId(sceneId, resolveChatAgentScopeAgentInstanceId(agentInstanceId, rootAgentInstanceId))
}

export function createChatAgentScope(
  sceneId: string,
  agentInstanceId: string | null | undefined,
  rootAgentInstanceId: string | null | undefined,
 ): ChatAgentScope {
  const scopedAgentInstanceId = agentInstanceId ?? null
  return {
    sceneId,
    agentInstanceId: scopedAgentInstanceId,
    rootAgentInstanceId: rootAgentInstanceId ?? null,
    scopeId: chatAgentScopeId(sceneId, scopedAgentInstanceId),
  }
}

export function isAgentOwnedMessage(
  message: ChatMessage,
  agentInstanceId: string | null | undefined,
  rootAgentInstanceId: string | null | undefined,
 ): boolean {
  if (!agentInstanceId) return true
  return message.agentInstanceId === agentInstanceId
    || (!message.agentInstanceId && agentInstanceId === rootAgentInstanceId)
}

export function isAgentOwnedQueuedMessage(
  message: QueuedUserMessage,
  agentInstanceId: string | null | undefined,
 ): boolean {
  if (!agentInstanceId) return true
  return message.agentInstanceId === agentInstanceId
}

export function isAgentOwnedTerminalSession(
  session: TerminalSession,
  agentInstanceId: string | null | undefined,
  rootAgentInstanceId: string | null | undefined,
 ): boolean {
  if (!agentInstanceId) return true
  return session.agentInstanceId === agentInstanceId
    || (!session.agentInstanceId && agentInstanceId === rootAgentInstanceId)
}
