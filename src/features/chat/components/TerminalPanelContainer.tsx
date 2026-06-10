import { useCallback, useMemo } from "react"

import { deleteSceneTerminal } from "@/features/chat/api/agentRuntimeApi"
import { TerminalPanel } from "@/features/chat/components/TerminalPanel"
import { useChatStore } from "@/features/chat/model/chatStore"
import type { TerminalSession } from "@/features/chat/model/chatTypes"

/** 稳定空数组：避免 selector 每次返回新数组造成下游 rerender。 */
const EMPTY_TERMINAL_SESSIONS: TerminalSession[] = []

/**
 * 把 chatStore 当前 scene 的 terminalSessions 与 close-terminal mutation 接到
 * TerminalPanel 上。单独成文件保留 sceneId/workspacePath 入参，让 ChatPage 主体
 * 不再耦合 deleteSceneTerminal API。
 */
export function TerminalPanelContainer({
  sceneId,
  workspacePath,
  agentInstanceId,
}: {
  sceneId: string
  workspacePath: string | null
  agentInstanceId?: string | null
}) {
  const allTerminalSessions = useChatStore((state) => state.scenes[sceneId]?.terminalSessions ?? EMPTY_TERMINAL_SESSIONS)
  const rootAgentInstanceId = useChatStore((state) => state.scenes[sceneId]?.rootAgentInstanceId ?? null)
  const terminalSessions = useMemo(() => {
    if (!agentInstanceId) return allTerminalSessions
    return allTerminalSessions.filter((session) => session.agentInstanceId === agentInstanceId || (!session.agentInstanceId && agentInstanceId === rootAgentInstanceId))
  }, [agentInstanceId, allTerminalSessions, rootAgentInstanceId])
  const removeTerminalSessions = useChatStore((state) => state.removeTerminalSessions)
  const handleCloseTerminal = useCallback(async (terminalId: string) => {
    if (!workspacePath) throw new Error("缺少 workspacePath，无法关闭终端。")
    await deleteSceneTerminal(sceneId, terminalId, workspacePath)
    removeTerminalSessions(sceneId, terminalId)
  }, [removeTerminalSessions, sceneId, workspacePath])
  return <TerminalPanel sessions={terminalSessions} onCloseTerminal={workspacePath ? handleCloseTerminal : undefined} />
}
