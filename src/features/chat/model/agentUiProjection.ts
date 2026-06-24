import type { AgentRuntimeState, SceneSlice } from "@/features/chat/model/chatStore"
import { resolveAgentRuntimeState } from "@/features/chat/model/chatStore"
import type { ChatMessage, PendingInteraction, QueuedUserMessage, TerminalSession } from "@/features/chat/model/chatTypes"
import { chatAgentRuntimeScopeId } from "@/features/chat/model/chatAgentScope"
import { MAX_CONVERSATION_VISIBLE_MESSAGES } from "@/features/chat/runtime/runtimeConfig"

export type AgentConversationProjection = {
  scopeId: string
  rootAgentInstanceId: string | null
  messages: ChatMessage[]
  allVisibleMessages: ChatMessage[]
  visibleMessages: ChatMessage[]
  hiddenConversationMessageCount: number
  queuedUserMessages: QueuedUserMessage[]
  pendingInteraction: PendingInteraction | null
  visibleIdentityKey: string
}

export type AgentTimelineProjection = {
  scopeId: string
  rootAgentInstanceId: string | null
  messages: ChatMessage[]
  timelineIdentityKey: string
}

export type AgentTerminalProjection = {
  scopeId: string
  rootAgentInstanceId: string | null
  terminalSessions: TerminalSession[]
  terminalIdentityKey: string
}

export type AgentRuntimeProjectionSource = Pick<SceneSlice, "sceneId" | "rootAgentInstanceId" | "agentRuntimeStates"> | Pick<AgentRuntimeState, "scopeId" | "agentInstanceId" | "messages" | "queuedUserMessages" | "terminalSessions" | "pendingInteraction">

export function buildAgentConversationProjection(
  scene: Pick<SceneSlice, "sceneId" | "rootAgentInstanceId" | "agentRuntimeStates"> | null | undefined,
  sceneId: string,
  agentInstanceId: string | null | undefined,
  isConversationVisibleMessage: (message: ChatMessage) => boolean,
 ): AgentConversationProjection {
  const rootAgentInstanceId = scene?.rootAgentInstanceId ?? null
  const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
  const runtimeState = resolveAgentRuntimeState(scene, agentInstanceId)
  // runtimeState.messages is the shared persisted bubble collection for this Agent scope.
  // The left conversation/user-visible-result list is a filtered projection, independent
  // from the right execution timeline projection that consumes the same underlying bubbles.
  const scopedMessages = runtimeState?.messages ?? []
  const allVisibleMessages = scopedMessages.filter(isConversationVisibleMessage)
  const hiddenConversationMessageCount = Math.max(0, allVisibleMessages.length - MAX_CONVERSATION_VISIBLE_MESSAGES)
  const visibleMessages = hiddenConversationMessageCount > 0
    ? allVisibleMessages.slice(-MAX_CONVERSATION_VISIBLE_MESSAGES)
    : allVisibleMessages
  const queuedUserMessages = runtimeState?.queuedUserMessages ?? []
  const pendingInteraction = runtimeState?.pendingInteraction ?? null

  return {
    scopeId,
    rootAgentInstanceId,
    messages: scopedMessages,
    allVisibleMessages,
    visibleMessages,
    hiddenConversationMessageCount,
    queuedUserMessages,
    pendingInteraction,
    visibleIdentityKey: conversationVisibleIdentityKey(visibleMessages),
  }
}

export function buildAgentTimelineProjection(
  scene: Pick<SceneSlice, "sceneId" | "rootAgentInstanceId" | "agentRuntimeStates"> | null | undefined,
  sceneId: string,
  agentInstanceId: string | null | undefined,
 ): AgentTimelineProjection {
  const rootAgentInstanceId = scene?.rootAgentInstanceId ?? null
  const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
  // The timeline intentionally reads the same persisted bubble collection as the left
  // projection, but applies its own rendering rules for LLM/tool execution process state.
  const messages = resolveAgentRuntimeState(scene, agentInstanceId)?.messages ?? []
  return {
    scopeId,
    rootAgentInstanceId,
    messages,
    timelineIdentityKey: messages.map((message) => `${message.id}:${message.status}:${message.content.metadata?.bubble_kind ?? "message"}`).join("|"),
  }
}

export function buildAgentTerminalProjection(
  scene: Pick<SceneSlice, "sceneId" | "rootAgentInstanceId" | "agentRuntimeStates"> | null | undefined,
  sceneId: string,
  agentInstanceId: string | null | undefined,
 ): AgentTerminalProjection {
  const rootAgentInstanceId = scene?.rootAgentInstanceId ?? null
  const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
  const terminalSessions = resolveAgentRuntimeState(scene, agentInstanceId)?.terminalSessions ?? []
  return {
    scopeId,
    rootAgentInstanceId,
    terminalSessions,
    terminalIdentityKey: terminalSessions.map(terminalSessionIdentityPart).join("|"),
  }
}

function conversationVisibleIdentityKey(messages: ChatMessage[]): string {
  if (messages.length === 0) return "empty"
  return messages.map((message) => message.id).join("|")
}

function terminalSessionIdentityPart(session: TerminalSession): string {
  const terminalId = session.terminalId ?? session.id
  const latestChunk = session.output[session.output.length - 1]
  return [
    session.id,
    terminalId,
    session.status,
    session.exitCode ?? "",
    latestChunk?.chunk_index ?? "",
    latestChunk?.chunk?.length ?? 0,
  ].join(":")
}
