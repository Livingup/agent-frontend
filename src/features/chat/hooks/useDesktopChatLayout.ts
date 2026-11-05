import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"

import {
  DEFAULT_TERMINAL_PANEL_WIDTH_PX,
  DEFAULT_WORKSPACE_PANEL_WIDTH_PX,
  MAX_TERMINAL_PANEL_WIDTH_PX,
  MAX_WORKSPACE_PANEL_WIDTH_PX,
  MIN_CHAT_PANEL_WIDTH_PX,
  MIN_TERMINAL_PANEL_WIDTH_PX,
  MIN_WORKSPACE_PANEL_WIDTH_PX,
  SPLIT_SEPARATOR_WIDTH_PX,
} from "@/features/chat/runtime/runtimeConfig"
import { usePanelVisibilityStore } from "@/shared/layout/panelVisibilityStore"

type DesktopChatLayoutOptions = {
  activeAgentTerminalCount: number
  activeSceneId: string | null
  isMobileLayout: boolean
}

type ChatGridTemplateOptions = {
  isMobileLayout: boolean
  showTerminalPanel: boolean
  showWorkspacePanel: boolean
  terminalPanelWidth: number
  workspacePanelWidth: number
}

export function buildChatGridTemplateColumns({
  isMobileLayout,
  showTerminalPanel,
  showWorkspacePanel,
  terminalPanelWidth,
  workspacePanelWidth,
}: ChatGridTemplateOptions): string {
  if (isMobileLayout) return "minmax(0,1fr)"
  const segments: string[] = []
  if (showWorkspacePanel) segments.push(`${workspacePanelWidth}px`, `${SPLIT_SEPARATOR_WIDTH_PX}px`)
  segments.push(`minmax(${MIN_CHAT_PANEL_WIDTH_PX}px,1fr)`)
  if (showTerminalPanel) segments.push(`${SPLIT_SEPARATOR_WIDTH_PX}px`, `${terminalPanelWidth}px`)
  return segments.join(" ")
}

export function useDesktopChatLayout({
  activeAgentTerminalCount,
  activeSceneId,
  isMobileLayout,
}: DesktopChatLayoutOptions) {
  const workspaceSplitContainerRef = useRef<HTMLDivElement | null>(null)
  const splitDragCleanupRef = useRef<(() => void) | null>(null)
  const [workspacePanelWidth, setWorkspacePanelWidth] = useState(DEFAULT_WORKSPACE_PANEL_WIDTH_PX)
  const [terminalPanelWidth, setTerminalPanelWidth] = useState(DEFAULT_TERMINAL_PANEL_WIDTH_PX)
  const workspacePanelVisible = usePanelVisibilityStore((state) => state.workspacePanelVisible)
  const terminalPanelVisible = usePanelVisibilityStore((state) => state.terminalPanelVisible)
  const showWorkspacePanel = !isMobileLayout && workspacePanelVisible
  const terminalPanelSceneId = activeSceneId && terminalPanelVisible && activeAgentTerminalCount > 0 ? activeSceneId : null
  const showTerminalPanel = !isMobileLayout && terminalPanelSceneId !== null

  const clampTerminalPanelWidth = useCallback((value: number) => {
    const container = workspaceSplitContainerRef.current
    // workspace 隐藏时，其列宽与 separator 不再占用容器，终端最大宽度应相应放宽。
    const workspaceReservedWidth = showWorkspacePanel
      ? workspacePanelWidth + SPLIT_SEPARATOR_WIDTH_PX
      : 0
    const maxByContainer = container
      ? container.getBoundingClientRect().width
        - workspaceReservedWidth
        - SPLIT_SEPARATOR_WIDTH_PX
        - MIN_CHAT_PANEL_WIDTH_PX
      : MAX_TERMINAL_PANEL_WIDTH_PX
    const maxWidth = Math.max(MIN_TERMINAL_PANEL_WIDTH_PX, Math.min(MAX_TERMINAL_PANEL_WIDTH_PX, maxByContainer))
    return clamp(value, MIN_TERMINAL_PANEL_WIDTH_PX, maxWidth)
  }, [showWorkspacePanel, workspacePanelWidth])

  const handleTerminalSplitDragStart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const container = workspaceSplitContainerRef.current
    if (!container) return
    event.preventDefault()
    splitDragCleanupRef.current?.()

    const previousCursor = document.body.style.cursor
    const previousUserSelect = document.body.style.userSelect
    const updateWidth = (clientX: number) => {
      const rect = container.getBoundingClientRect()
      if (rect.width <= 0) return
      setTerminalPanelWidth(clampTerminalPanelWidth(rect.right - clientX - SPLIT_SEPARATOR_WIDTH_PX / 2))
    }
    const handlePointerMove = (moveEvent: PointerEvent) => updateWidth(moveEvent.clientX)
    const cleanup = () => {
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousUserSelect
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("pointerup", cleanup)
      window.removeEventListener("pointercancel", cleanup)
      splitDragCleanupRef.current = null
    }
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
    updateWidth(event.clientX)
    window.addEventListener("pointermove", handlePointerMove)
    window.addEventListener("pointerup", cleanup)
    window.addEventListener("pointercancel", cleanup)
    splitDragCleanupRef.current = cleanup
  }, [clampTerminalPanelWidth])

  const clampWorkspacePanelWidth = useCallback((value: number) => {
    const container = workspaceSplitContainerRef.current
    const mainReservedWidth = showTerminalPanel
      ? MIN_CHAT_PANEL_WIDTH_PX + SPLIT_SEPARATOR_WIDTH_PX + terminalPanelWidth
      : MIN_CHAT_PANEL_WIDTH_PX
    const maxByContainer = container
      ? container.getBoundingClientRect().width - SPLIT_SEPARATOR_WIDTH_PX - mainReservedWidth
      : MAX_WORKSPACE_PANEL_WIDTH_PX
    const maxWidth = Math.max(MIN_WORKSPACE_PANEL_WIDTH_PX, Math.min(MAX_WORKSPACE_PANEL_WIDTH_PX, maxByContainer))
    return clamp(value, MIN_WORKSPACE_PANEL_WIDTH_PX, maxWidth)
  }, [showTerminalPanel, terminalPanelWidth])

  const handleWorkspaceSplitDragStart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const container = workspaceSplitContainerRef.current
    if (!container) return
    event.preventDefault()
    splitDragCleanupRef.current?.()

    const previousCursor = document.body.style.cursor
    const previousUserSelect = document.body.style.userSelect
    const updateWidth = (clientX: number) => {
      const rect = container.getBoundingClientRect()
      if (rect.width <= 0) return
      setWorkspacePanelWidth(clampWorkspacePanelWidth(clientX - rect.left))
    }
    const handlePointerMove = (moveEvent: PointerEvent) => updateWidth(moveEvent.clientX)
    const cleanup = () => {
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousUserSelect
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("pointerup", cleanup)
      window.removeEventListener("pointercancel", cleanup)
      splitDragCleanupRef.current = null
    }
    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
    updateWidth(event.clientX)
    window.addEventListener("pointermove", handlePointerMove)
    window.addEventListener("pointerup", cleanup)
    window.addEventListener("pointercancel", cleanup)
    splitDragCleanupRef.current = cleanup
  }, [clampWorkspacePanelWidth])

  const gridTemplateColumns = useMemo(() => buildChatGridTemplateColumns({
    isMobileLayout,
    showTerminalPanel,
    showWorkspacePanel,
    terminalPanelWidth,
    workspacePanelWidth,
  }), [isMobileLayout, showTerminalPanel, showWorkspacePanel, terminalPanelWidth, workspacePanelWidth])

  useEffect(() => () => {
    splitDragCleanupRef.current?.()
  }, [])

  return {
    clampTerminalPanelWidth,
    clampWorkspacePanelWidth,
    gridTemplateColumns,
    handleTerminalSplitDragStart,
    handleWorkspaceSplitDragStart,
    setTerminalPanelWidth,
    setWorkspacePanelWidth,
    showTerminalPanel,
    showWorkspacePanel,
    terminalPanelSceneId,
    terminalPanelWidth,
    workspacePanelWidth,
    workspaceSplitContainerRef,
  }
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}
