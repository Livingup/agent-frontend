import { useCallback } from "react"

import { deleteSceneTerminal, resizeSceneTerminal } from "@/features/chat/api/agentRuntimeApi"
import type { TerminalViewportSize } from "@/features/chat/components/terminalXtermPresentation"

export function useTerminalPanelActions({
  sceneId,
  workspacePath,
  agentInstanceId,
  removeTerminalSessions,
}: {
  sceneId: string
  workspacePath: string | null
  agentInstanceId?: string | null
  removeTerminalSessions: (sceneId: string, agentInstanceId: string, terminalId: string) => void
}) {
  const closeTerminal = useCallback(async (terminalId: string) => {
    if (!workspacePath) throw new Error("缺少 workspacePath，无法关闭终端。")
    if (!agentInstanceId) throw new Error("缺少 Agent 实例，无法关闭终端。")
    await deleteSceneTerminal(sceneId, terminalId, workspacePath, agentInstanceId)
    removeTerminalSessions(sceneId, agentInstanceId, terminalId)
  }, [agentInstanceId, removeTerminalSessions, sceneId, workspacePath])

  const resizeTerminal = useCallback(async (terminalId: string, size: TerminalViewportSize) => {
    if (!workspacePath || !agentInstanceId) return
    try {
      await resizeSceneTerminal(sceneId, terminalId, {
        workspace_path: workspacePath,
        agent_instance_id: agentInstanceId,
        rows: size.rows,
        cols: size.cols,
      })
    } catch (error) {
      console.warn("[terminal] resize terminal failed:", error)
    }
  }, [agentInstanceId, sceneId, workspacePath])

  return { closeTerminal, resizeTerminal }
}
