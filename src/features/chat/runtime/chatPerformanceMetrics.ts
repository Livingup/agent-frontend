import { useChatStore } from "@/features/chat/model/chatStore"
import { useConversationUiStore } from "@/features/chat/model/conversationUiStore"
import { useTimelineUiStore } from "@/features/chat/model/timelineUiStore"
import type { PerformanceGauge } from "@/shared/performance/performanceMonitor"

export function collectChatPerformanceGauges(): PerformanceGauge[] {
  const chatState = useChatStore.getState()
  const conversationScopes = Object.values(useConversationUiStore.getState().scopes)
  const timelineScopes = Object.values(useTimelineUiStore.getState().scopes)
  const gauges: PerformanceGauge[] = [{
    name: "chat.global.scenes", value: Object.keys(chatState.scenes).length,
  }]

  for (const [sceneId, scene] of Object.entries(chatState.scenes)) {
    const agentStates = Object.values(scene.agentRuntimeStates ?? {})
    const terminalSessions = agentStates.flatMap((state) => state.terminalSessions ?? [])
    const terminalChunks = terminalSessions.reduce((total, session) => total + session.output.length, 0)
    const canonicalMessages = agentStates.reduce((total, state) => total + state.messages.length, 0)
    const conversationMessages = conversationScopes
      .filter((scope) => scope.sceneId === sceneId)
      .reduce((total, scope) => total + scope.messages.length, 0)
    const timelineBlocks = timelineScopes
      .filter((scope) => scope.sceneId === sceneId)
      .reduce((total, scope) => total + scope.allBlocks.length, 0)
    const context = { scene_id: sceneId, cache_tier: scene.cacheTier }
    gauges.push(
      { name: "chat.scene.canonical_messages", value: canonicalMessages, context },
      { name: "chat.scene.raw_events", value: scene.rawEvents.length, context },
      { name: "chat.scene.agents", value: agentStates.length, context },
      { name: "chat.scene.conversation_messages", value: conversationMessages, context },
      { name: "chat.scene.timeline_blocks", value: timelineBlocks, context },
      { name: "chat.scene.terminal_sessions", value: terminalSessions.length, context },
      { name: "chat.scene.terminal_output_chunks", value: terminalChunks, context },
      { name: "chat.scene.last_seq", value: scene.lastSeq, context },
    )
  }
  return gauges
}
