import { useMemo } from "react"
import { useShallow } from "zustand/react/shallow"

import { useChatStore, type SceneSlice } from "@/features/chat/model/chatStore"
import type { ChatMessage } from "@/features/chat/model/chatTypes"
import {
  buildAgentConversationProjection,
  buildAgentTerminalProjection,
  buildAgentTimelineProjection,
} from "@/features/chat/model/agentUiProjection"

type AgentRuntimeSelectorSnapshot = Pick<SceneSlice, "sceneId" | "rootAgentInstanceId" | "agentRuntimeStates"> | null

export function useAgentConversationProjection(
  sceneId: string,
  agentInstanceId: string | null | undefined,
  isConversationVisibleMessage: (message: ChatMessage) => boolean,
 ) {
  const snapshot = useChatStore(useShallow((state): AgentRuntimeSelectorSnapshot => {
    const slice = state.scenes[sceneId]
    if (!slice) return null
    return {
      sceneId: slice.sceneId,
      rootAgentInstanceId: slice.rootAgentInstanceId,
      agentRuntimeStates: slice.agentRuntimeStates,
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
  const snapshot = useChatStore(useShallow((state): AgentRuntimeSelectorSnapshot => {
    const slice = state.scenes[sceneId]
    if (!slice) return null
    return {
      sceneId: slice.sceneId,
      rootAgentInstanceId: slice.rootAgentInstanceId,
      agentRuntimeStates: slice.agentRuntimeStates,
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
  const snapshot = useChatStore(useShallow((state): AgentRuntimeSelectorSnapshot => {
    const slice = state.scenes[sceneId]
    if (!slice) return null
    return {
      sceneId: slice.sceneId,
      rootAgentInstanceId: slice.rootAgentInstanceId,
      agentRuntimeStates: slice.agentRuntimeStates,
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
  const snapshot = useChatStore(useShallow((state): AgentRuntimeSelectorSnapshot => {
    const slice = state.scenes[sceneId]
    if (!slice) return null
    return {
      sceneId: slice.sceneId,
      rootAgentInstanceId: slice.rootAgentInstanceId,
      agentRuntimeStates: slice.agentRuntimeStates,
    }
  }))
  return useMemo(() => {
    const projection = buildAgentConversationProjection(
      snapshot,
      sceneId,
      agentInstanceId,
      isConversationVisibleMessage,
    )
    return projection.visibleIdentityKey
  }, [agentInstanceId, isConversationVisibleMessage, sceneId, snapshot])
}
