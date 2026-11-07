import { memo, type CSSProperties } from "react"

import { ExecutionMonitorPanel } from "@/features/chat/components/ExecutionMonitorPanel"
import { FocusProblemPanel } from "@/features/chat/components/FocusContext/FocusProblemPanel"
import { useInspectorUiStore } from "@/features/chat/model/inspectorUiStore"
import { PerformanceProfiler } from "@/shared/performance/PerformanceProfiler"

export type TimelinePaneProps = {
  sceneId: string
  taskId?: string | null
  agentInstanceId?: string | null
  agentDefinitionId?: string | null
  hasTerminalPanel?: boolean
  presentation?: "sidebar" | "full"
}

const SIDEBAR_MONITOR_WIDTH = "clamp(28ch, 32ch, min(42ch, 36vw))"

/**
 * Agent 独立巡检容器 (Inspector)。
 *
 * 封装侧边栏 aside 结构，承载双 Tab 切换：
 * 1. LLM / Tool timeline：工具与大模型流水（宽度 W）
 * 2. 问题列表：与 timeline 使用相同宽度。
 *
 * 宽度离散切换，无 CSS transition 动画，避免连续重排抖动；
 * 仅接收 primitive IDs，与左侧会话面板彻底解耦。
 */
export const TimelinePane = memo(function TimelinePane({
  sceneId,
  taskId,
  agentInstanceId,
  hasTerminalPanel = false,
  presentation = "sidebar",
}: TimelinePaneProps) {
  const activeTabByAgent = useInspectorUiStore((s) => s.activeTabByAgent)
  const defaultActiveTab = useInspectorUiStore((s) => s.activeTab)
  const activeTab = (agentInstanceId ? activeTabByAgent[agentInstanceId] : null) ?? defaultActiveTab ?? "timeline"
  const setActiveTab = useInspectorUiStore((s) => s.setActiveTab)

  const panelStyle: CSSProperties | undefined =
    hasTerminalPanel || presentation === "full"
      ? undefined
      : {
          inlineSize: SIDEBAR_MONITOR_WIDTH,
          maxInlineSize: SIDEBAR_MONITOR_WIDTH,
        }

  const tabSwitcher = (
    <div className="flex shrink-0 items-center gap-3.5 whitespace-nowrap">
      <button
        type="button"
        onClick={() => setActiveTab("timeline", agentInstanceId)}
        className={[
          "shrink-0 whitespace-nowrap text-xs transition-colors focus:outline-none",
          activeTab === "timeline"
            ? "font-bold text-slate-950 dark:text-white"
            : "font-medium text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-300",
        ].join(" ")}
      >
        LLM TimeLine
      </button>
      <button
        type="button"
        onClick={() => setActiveTab("focus", agentInstanceId)}
        className={[
          "shrink-0 whitespace-nowrap text-xs transition-colors focus:outline-none",
          activeTab === "focus"
            ? "font-bold text-slate-950 dark:text-white"
            : "font-medium text-slate-400 hover:text-slate-700 dark:text-slate-500 dark:hover:text-slate-300",
        ].join(" ")}
      >
        问题列表
      </button>
    </div>
  )

  return (
    <aside
      className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden rounded-2xl border border-app-border/80 bg-app-bg shadow-[0_12px_34px_rgba(15,23,42,0.08)]"
      style={panelStyle}
      aria-label="Agent 巡检监控面板"
    >
      <PerformanceProfiler
        id="chat.inspector"
        context={{ scene_id: sceneId, agent_instance_id: agentInstanceId, active_tab: activeTab }}
      >
        {activeTab === "focus" && agentInstanceId ? (
          <FocusProblemPanel
            taskId={taskId}
            agentInstanceId={agentInstanceId}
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
      </PerformanceProfiler>
    </aside>
  )
})
