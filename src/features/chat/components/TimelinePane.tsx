import { memo, type CSSProperties } from "react"

import { ExecutionMonitorPanel } from "@/features/chat/components/ExecutionMonitorPanel"
import { TaskNotePanel } from "@/features/chat/components/TaskNote/TaskNotePanel"
import { useTaskNoteUiStore } from "@/features/chat/model/taskNoteUiStore"

export type TimelinePaneProps = {
  sceneId: string
  taskId?: string | null
  agentInstanceId?: string | null
  agentDefinitionId?: string | null
  hasTerminalPanel?: boolean
  presentation?: "sidebar" | "full"
}

const SIDEBAR_MONITOR_WIDTH = "clamp(28ch, 32ch, min(42ch, 36vw))"
const TASK_NOTE_PANE_WIDTH = "clamp(56ch, 64ch, min(84ch, 72vw))"

/**
 * Agent 独立巡检容器 (Inspector)。
 *
 * 封装侧边栏 aside 结构，承载双 Tab 切换：
 * 1. LLM / Tool timeline：工具与大模型流水（宽度 W）
 * 2. Task Note：任务现场工作手记（宽度 2W）
 *
 * 宽度离散切换，无 CSS transition 动画，避免连续重排抖动；
 * 仅接收 primitive IDs，与左侧会话面板彻底解耦。
 */
export const TimelinePane = memo(function TimelinePane({
  sceneId,
  taskId,
  agentInstanceId,
  agentDefinitionId,
  hasTerminalPanel = false,
  presentation = "sidebar",
}: TimelinePaneProps) {
  const activeTab = useTaskNoteUiStore((s) => s.activeTab)
  const setActiveTab = useTaskNoteUiStore((s) => s.setActiveTab)

  const currentWidth = activeTab === "task_note" ? TASK_NOTE_PANE_WIDTH : SIDEBAR_MONITOR_WIDTH

  const panelStyle: CSSProperties | undefined =
    hasTerminalPanel || presentation === "full"
      ? undefined
      : {
          inlineSize: currentWidth,
          maxInlineSize: currentWidth,
        }

  const tabSwitcher = (
    <div className="flex items-center gap-0.5 rounded-lg bg-app-surface/90 p-0.5 border border-app-border/60">
      <button
        type="button"
        onClick={() => setActiveTab("timeline")}
        className={[
          "rounded-md px-2 py-0.5 text-xs font-medium transition-colors focus:outline-none",
          activeTab === "timeline"
            ? "bg-app-bg text-app-primary shadow-xs"
            : "text-app-muted hover:text-app-primary",
        ].join(" ")}
      >
        LLM / Tool timeline
      </button>
      <button
        type="button"
        onClick={() => setActiveTab("task_note")}
        className={[
          "rounded-md px-2 py-0.5 text-xs font-medium transition-colors focus:outline-none",
          activeTab === "task_note"
            ? "bg-app-bg text-app-primary shadow-xs"
            : "text-app-muted hover:text-app-primary",
        ].join(" ")}
      >
        Task Note
      </button>
    </div>
  )

  return (
    <aside
      className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden rounded-2xl border border-app-border/80 bg-app-bg shadow-[0_12px_34px_rgba(15,23,42,0.08)]"
      style={panelStyle}
      aria-label="Agent 巡检监控面板"
    >
      {activeTab === "task_note" && agentInstanceId ? (
        <TaskNotePanel
          sceneId={sceneId}
          taskId={taskId}
          agentInstanceId={agentInstanceId}
          agentDefinitionId={agentDefinitionId}
          hasTerminalPanel={hasTerminalPanel}
          presentation={presentation}
          headerLeading={tabSwitcher}
        />
      ) : (
        <ExecutionMonitorPanel
          sceneId={sceneId}
          agentInstanceId={agentInstanceId}
          hasTerminalPanel={hasTerminalPanel}
          presentation="full"
          headerLeading={tabSwitcher}
        />
      )}
    </aside>
  )
})
