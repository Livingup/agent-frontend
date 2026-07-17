import { useMemo } from "react"
import { useShallow } from "zustand/react/shallow"

import {
  useChatStore,
  type AgentRuntimeState,
  type SceneSlice,
} from "@/features/chat/model/chatStore"
import { chatAgentRuntimeScopeId } from "@/features/chat/model/chatAgentScope"
import {
  buildAgentConversationProjection,
  buildAgentTerminalProjection,
  buildAgentTimelineProjection,
} from "@/features/chat/model/agentUiProjection"

type AgentScopeProjectionSnapshot = {
  sceneId: string
  rootAgentInstanceId: string | null
  scopeId: string
  runtimeState: AgentRuntimeState | null
} | null

function selectAgentScopeSnapshot(
  state: { scenes: Record<string, SceneSlice> },
  sceneId: string,
  agentInstanceId: string | null | undefined,
): AgentScopeProjectionSnapshot {
  const slice = state.scenes[sceneId]
  if (!slice) return null
  const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, slice.rootAgentInstanceId)
  return {
    sceneId: slice.sceneId,
    rootAgentInstanceId: slice.rootAgentInstanceId,
    scopeId,
    // Only subscribe current agent scope so other agents do not re-render this hook.
    runtimeState: slice.agentRuntimeStates[scopeId] ?? null,
  }
}

function toProjectionSource(snapshot: AgentScopeProjectionSnapshot) {
  if (!snapshot) return null
  return {
    sceneId: snapshot.sceneId,
    rootAgentInstanceId: snapshot.rootAgentInstanceId,
    agentRuntimeStates: snapshot.runtimeState
      ? { [snapshot.scopeId]: snapshot.runtimeState }
      : {},
  }
}

export function useAgentConversationProjection(
  sceneId: string,
  agentInstanceId: string | null | undefined,
) {
  const snapshot = useChatStore(useShallow((state) => selectAgentScopeSnapshot(state, sceneId, agentInstanceId)))

  return useMemo(
    () => buildAgentConversationProjection(toProjectionSource(snapshot), sceneId, agentInstanceId),
    [agentInstanceId, sceneId, snapshot],
  )
}

export function useAgentTimelineProjection(
  sceneId: string,
  agentInstanceId: string | null | undefined,
) {
  const snapshot = useChatStore(useShallow((state) => selectAgentScopeSnapshot(state, sceneId, agentInstanceId)))

  return useMemo(
    () => buildAgentTimelineProjection(toProjectionSource(snapshot), sceneId, agentInstanceId),
    [agentInstanceId, sceneId, snapshot],
  )
}

export function useAgentTerminalProjection(
  sceneId: string,
  agentInstanceId: string | null | undefined,
) {
  const snapshot = useChatStore(useShallow((state) => selectAgentScopeSnapshot(state, sceneId, agentInstanceId)))

  return useMemo(
    () => buildAgentTerminalProjection(toProjectionSource(snapshot), sceneId, agentInstanceId),
    [agentInstanceId, sceneId, snapshot],
  )
}

export function useAgentConversationVisibleIdentity(
  sceneId: string,
  agentInstanceId: string | null | undefined,
): string {
  const snapshot = useChatStore(useShallow((state) => selectAgentScopeSnapshot(state, sceneId, agentInstanceId)))
  return useMemo(() => {
    const projection = buildAgentConversationProjection(toProjectionSource(snapshot), sceneId, agentInstanceId)
    return projection.visibleIdentityKey
  }, [agentInstanceId, sceneId, snapshot])
}

