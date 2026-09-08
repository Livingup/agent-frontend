import { memo } from "react"

import { ExecutionMonitorPanel } from "@/features/chat/components/ExecutionMonitorPanel"

export type TimelinePaneProps = {
  sceneId: string
  agentInstanceId?: string | null
  hasTerminalPanel?: boolean
  presentation?: "sidebar" | "full"
}

/**
 * 独立的右侧时间线容器边界。
 *
 * 封装侧边栏 aside 结构与 ExecutionMonitorPanel，
 * 仅接收 primitive IDs，与左侧会话面板彻底断开 React 渲染依赖。
 */
export const TimelinePane = memo(function TimelinePane({
  sceneId,
  agentInstanceId,
  hasTerminalPanel = false,
  presentation = "sidebar",
}: TimelinePaneProps) {
  return (
    <aside
      className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden rounded-2xl border border-app-border/80 bg-app-bg shadow-[0_12px_34px_rgba(15,23,42,0.08)]"
      aria-label="工具流水"
    >
      <ExecutionMonitorPanel
        sceneId={sceneId}
        agentInstanceId={agentInstanceId}
        hasTerminalPanel={hasTerminalPanel}
        presentation={presentation}
      />
    </aside>
  )
})
