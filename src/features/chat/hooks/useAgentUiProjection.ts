import { useMemo } from "react"
import { useShallow } from "zustand/react/shallow"

import { useChatStore, type SceneSlice } from "@/features/chat/model/chatStore"
import type { ChatMessage } from "@/features/chat/model/chatTypes"
import {
  buildAgentConversationProjection,
  buildAgentTerminalProjection,
  buildAgentTimelineProjection,
} from "@/features/chat/model/agentUiProjection"

const EMPTY_MESSAGES: ChatMessage[] = []

type ConversationSelectorSnapshot = Pick<SceneSlice, "messages" | "queuedUserMessages" | "pendingInteraction" | "rootAgentInstanceId"> | null
type TimelineSelectorSnapshot = Pick<SceneSlice, "messages" | "rootAgentInstanceId"> | null
type TerminalSelectorSnapshot = Pick<SceneSlice, "terminalSessions" | "rootAgentInstanceId"> | null

export function useAgentConversationProjection(
  sceneId: string,
  agentInstanceId: string | null | undefined,
  isConversationVisibleMessage: (message: ChatMessage) => boolean,
 ) {
  const snapshot = useChatStore(useShallow((state): ConversationSelectorSnapshot => {
    const slice = state.scenes[sceneId]
    if (!slice) return null
    return {
      messages: slice.messages,
      queuedUserMessages: slice.queuedUserMessages,
      pendingInteraction: slice.pendingInteraction,
      rootAgentInstanceId: slice.rootAgentInstanceId,
    }
  }))

  return useMemo(
    () => buildAgentConversationProjection(snapshot, sceneId, agentInstanceId, isConversationVisibleMessage),
    [agentInstanceId, isConversationVisibleMessage, sceneId, snapshot],
  )
}

export function useAgentTimelineProjection(
  sceneId: string,
  agentInstanceId: string | null | undefined,
 ) {
  const snapshot = useChatStore(useShallow((state): TimelineSelectorSnapshot => {
    const slice = state.scenes[sceneId]
    if (!slice) return null
    return {
      messages: slice.messages,
      rootAgentInstanceId: slice.rootAgentInstanceId,
    }
  }))

  return useMemo(
    () => buildAgentTimelineProjection(snapshot, sceneId, agentInstanceId),
    [agentInstanceId, sceneId, snapshot],
  )
}

export function useAgentTerminalProjection(
  sceneId: string,
  agentInstanceId: string | null | undefined,
 ) {
  const snapshot = useChatStore(useShallow((state): TerminalSelectorSnapshot => {
    const slice = state.scenes[sceneId]
    if (!slice) return null
    return {
      terminalSessions: slice.terminalSessions,
      rootAgentInstanceId: slice.rootAgentInstanceId,
    }
  }))

  return useMemo(
    () => buildAgentTerminalProjection(snapshot, sceneId, agentInstanceId),
    [agentInstanceId, sceneId, snapshot],
  )
}

export function useAgentConversationVisibleIdentity(
  sceneId: string,
  agentInstanceId: string | null | undefined,
  isConversationVisibleMessage: (message: ChatMessage) => boolean,
 ): string {
  const messages = useChatStore((state) => state.scenes[sceneId]?.messages ?? EMPTY_MESSAGES)
  const rootAgentInstanceId = useChatStore((state) => state.scenes[sceneId]?.rootAgentInstanceId ?? null)
  return useMemo(() => {
    const projection = buildAgentConversationProjection(
      { messages, queuedUserMessages: [], pendingInteraction: null, rootAgentInstanceId },
      sceneId,
      agentInstanceId,
      isConversationVisibleMessage,
    )
    return projection.visibleIdentityKey
  }, [agentInstanceId, isConversationVisibleMessage, messages, rootAgentInstanceId, sceneId])
}
