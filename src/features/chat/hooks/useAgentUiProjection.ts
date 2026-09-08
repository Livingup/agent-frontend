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
  type AgentConversationProjection,
} from "@/features/chat/model/agentUiProjection"
import { useConversationUiStore } from "@/features/chat/model/conversationUiStore"
import {
  useTimelineUiStore,
  type ExecutionMonitorBlock,
} from "@/features/chat/model/timelineUiStore"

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

const EMPTY_RECORD = Object.freeze({}) as Record<string, never>

export function useAgentConversationProjection(
  sceneId: string,
  agentInstanceId: string | null | undefined,
): AgentConversationProjection {
  const rootAgentInstanceId = useChatStore((state) => state.scenes[sceneId]?.rootAgentInstanceId ?? null)
  const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)

  // 1. 优先订阅独立的 conversationUiStore（实现与右侧时间线完全解耦）
  const uiScope = useConversationUiStore((state) => state.scopes[scopeId])

  // 2. 备选：如果 UI Store 尚未包含该 scope，回退到 canonical chatStore（兼容历史测试）
  const canonicalSnapshot = useChatStore(
    useShallow((state) => (uiScope ? null : selectAgentScopeSnapshot(state, sceneId, agentInstanceId))),
  )

  return useMemo(() => {
    if (uiScope) {
      return {
        scopeId,
        rootAgentInstanceId,
        messages: uiScope.messages,
        allVisibleMessages: uiScope.allVisibleMessages,
        visibleMessages: uiScope.visibleMessages,
        hiddenConversationMessageCount: uiScope.hiddenConversationMessageCount,
        queuedUserMessages: uiScope.queuedUserMessages,
        pendingInteraction: uiScope.pendingInteraction,
        interactionResolutionByIdentity: uiScope.interactionResolutionByIdentity,
        interactionSelectedOptionIdByIdentity: uiScope.interactionSelectedOptionIdByIdentity,
        visibleIdentityKey: uiScope.visibleIdentityKey,
      }
    }
    return buildAgentConversationProjection(toProjectionSource(canonicalSnapshot), sceneId, agentInstanceId)
  }, [canonicalSnapshot, rootAgentInstanceId, sceneId, agentInstanceId, scopeId, uiScope])
}

export type AgentTimelineProjectionResult = {
  scopeId: string
  rootAgentInstanceId: string | null
  blocks: ExecutionMonitorBlock[]
  allBlocks: ExecutionMonitorBlock[]
  hiddenBlockCount: number
  totalToolCallCount: number
  visibleToolCallCount: number
  latestFingerprint: string
  // 保持向后兼容
  messages?: unknown[]
  timelineIdentityKey: string
}

export function useAgentTimelineProjection(
  sceneId: string,
  agentInstanceId: string | null | undefined,
): AgentTimelineProjectionResult {
  const rootAgentInstanceId = useChatStore((state) => state.scenes[sceneId]?.rootAgentInstanceId ?? null)
  const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)

  // 1. 优先订阅独立的 timelineUiStore（实现与左侧会话完全解耦）
  const timelineScope = useTimelineUiStore((state) => state.scopes[scopeId])

  // 2. 备选：如果 timelineUiStore 尚未包含该 scope，回退到 canonical chatStore
  const canonicalSnapshot = useChatStore(
    useShallow((state) => (timelineScope ? null : selectAgentScopeSnapshot(state, sceneId, agentInstanceId))),
  )

  return useMemo(() => {
    if (timelineScope) {
      return {
        scopeId,
        rootAgentInstanceId,
        blocks: timelineScope.blocks,
        allBlocks: timelineScope.allBlocks,
        hiddenBlockCount: timelineScope.hiddenBlockCount,
        totalToolCallCount: timelineScope.totalToolCallCount,
        visibleToolCallCount: timelineScope.visibleToolCallCount,
        latestFingerprint: timelineScope.latestFingerprint,
        timelineIdentityKey: timelineScope.latestFingerprint,
      }
    }
    const legacyProjection = buildAgentTimelineProjection(toProjectionSource(canonicalSnapshot), sceneId, agentInstanceId)
    return {
      scopeId,
      rootAgentInstanceId,
      blocks: [],
      allBlocks: [],
      hiddenBlockCount: 0,
      totalToolCallCount: 0,
      visibleToolCallCount: 0,
      latestFingerprint: legacyProjection.timelineIdentityKey,
      timelineIdentityKey: legacyProjection.timelineIdentityKey,
      messages: legacyProjection.messages,
    }
  }, [canonicalSnapshot, rootAgentInstanceId, scopeId, timelineScope, sceneId, agentInstanceId])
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
  const rootAgentInstanceId = useChatStore((state) => state.scenes[sceneId]?.rootAgentInstanceId ?? null)
  const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
  const identityFromUi = useConversationUiStore((state) => state.scopes[scopeId]?.visibleIdentityKey)
  const canonicalSnapshot = useChatStore(
    useShallow((state) => (identityFromUi ? null : selectAgentScopeSnapshot(state, sceneId, agentInstanceId))),
  )

  return useMemo(() => {
    if (identityFromUi) return identityFromUi
    const projection = buildAgentConversationProjection(toProjectionSource(canonicalSnapshot), sceneId, agentInstanceId)
    return projection.visibleIdentityKey
  }, [canonicalSnapshot, identityFromUi, sceneId, agentInstanceId])
}
