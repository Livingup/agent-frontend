import { TerminalPanel } from "@/features/chat/components/TerminalPanel"
import { useAgentTerminalProjection } from "@/features/chat/hooks/useAgentUiProjection"
import { useTerminalPanelActions } from "@/features/chat/hooks/useTerminalPanelActions"
import { useChatStore } from "@/features/chat/model/chatStore"
import { PerformanceProfiler } from "@/shared/performance/PerformanceProfiler"

/** 把 chatStore 当前 scene 的 terminalSessions 与 terminal actions 接到 TerminalPanel 上。 */
export function TerminalPanelContainer({
  sceneId,
  workspacePath,
  agentInstanceId,
}: {
  sceneId: string
  workspacePath: string | null
  agentInstanceId?: string | null
}) {
  const { scopeId: terminalScopeId, terminalSessions } = useAgentTerminalProjection(sceneId, agentInstanceId)
  const removeTerminalSessions = useChatStore((state) => state.removeTerminalSessions)
  const { closeTerminal, resizeTerminal } = useTerminalPanelActions({
    sceneId,
    workspacePath,
    agentInstanceId,
    removeTerminalSessions,
  })
  return (
    <PerformanceProfiler id="chat.terminal" context={{ scene_id: sceneId, agent_instance_id: agentInstanceId }}>
      <TerminalPanel
        key={terminalScopeId}
        terminalScopeId={terminalScopeId}
        sessions={terminalSessions}
        onCloseTerminal={workspacePath ? closeTerminal : undefined}
        onResizeTerminal={workspacePath && agentInstanceId ? resizeTerminal : undefined}
      />
    </PerformanceProfiler>
  )
}

