import type { SceneSlice } from "@/features/chat/model/chatStore"
import type { ChatMessage, PendingInteraction, QueuedUserMessage, TerminalSession } from "@/features/chat/model/chatTypes"
import {
  chatAgentScopeId,
  isAgentOwnedMessage,
  isAgentOwnedQueuedMessage,
  isAgentOwnedTerminalSession,
} from "@/features/chat/model/chatAgentScope"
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

export function buildAgentConversationProjection(
  scene: Pick<SceneSlice, "messages" | "queuedUserMessages" | "pendingInteraction" | "rootAgentInstanceId"> | null | undefined,
  sceneId: string,
  agentInstanceId: string | null | undefined,
  isConversationVisibleMessage: (message: ChatMessage) => boolean,
 ): AgentConversationProjection {
  const rootAgentInstanceId = scene?.rootAgentInstanceId ?? null
  const scopeId = chatAgentScopeId(sceneId, agentInstanceId)
  const scopedMessages = (scene?.messages ?? []).filter((message) => isAgentOwnedMessage(message, agentInstanceId, rootAgentInstanceId))
  const allVisibleMessages = scopedMessages.filter(isConversationVisibleMessage)
  const hiddenConversationMessageCount = Math.max(0, allVisibleMessages.length - MAX_CONVERSATION_VISIBLE_MESSAGES)
  const visibleMessages = hiddenConversationMessageCount > 0
    ? allVisibleMessages.slice(-MAX_CONVERSATION_VISIBLE_MESSAGES)
    : allVisibleMessages
  const queuedUserMessages = (scene?.queuedUserMessages ?? []).filter((message) => isAgentOwnedQueuedMessage(message, agentInstanceId))
  const pendingInteraction = scene?.pendingInteraction && scopedMessages.some((message) => message.id === scene.pendingInteraction?.eventId)
    ? scene.pendingInteraction
    : null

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
  scene: Pick<SceneSlice, "messages" | "rootAgentInstanceId"> | null | undefined,
  sceneId: string,
  agentInstanceId: string | null | undefined,
 ): AgentTimelineProjection {
  const rootAgentInstanceId = scene?.rootAgentInstanceId ?? null
  const scopeId = chatAgentScopeId(sceneId, agentInstanceId)
  const messages = (scene?.messages ?? []).filter((message) => isAgentOwnedMessage(message, agentInstanceId, rootAgentInstanceId))
  return {
    scopeId,
    rootAgentInstanceId,
    messages,
    timelineIdentityKey: messages.map((message) => `${message.id}:${message.status}:${message.content.metadata?.bubble_kind ?? "message"}`).join("|"),
  }
}

export function buildAgentTerminalProjection(
  scene: Pick<SceneSlice, "terminalSessions" | "rootAgentInstanceId"> | null | undefined,
  sceneId: string,
  agentInstanceId: string | null | undefined,
 ): AgentTerminalProjection {
  const rootAgentInstanceId = scene?.rootAgentInstanceId ?? null
  const scopeId = chatAgentScopeId(sceneId, agentInstanceId)
  const terminalSessions = (scene?.terminalSessions ?? []).filter((session) => isAgentOwnedTerminalSession(session, agentInstanceId, rootAgentInstanceId))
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
