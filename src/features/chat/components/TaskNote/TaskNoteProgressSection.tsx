import { Activity, AlertTriangle, CheckCircle2 } from "lucide-react"
import { memo } from "react"

import type { ProgressItem } from "@/features/chat/api/taskNoteApi"
import { TaskNoteSectionCard } from "./TaskNoteSectionCard"

export type TaskNoteProgressSectionProps = {
  progress: ProgressItem | null
  isCollapsed: boolean
  onToggleCollapse: () => void
  densityMode: "compact" | "expanded"
}

export const TaskNoteProgressSection = memo(function TaskNoteProgressSection({
  progress,
  isCollapsed,
  onToggleCollapse,
  densityMode,
}: TaskNoteProgressSectionProps) {
  const hasContent = Boolean(
    progress &&
      (progress.current_work ||
        progress.completed_summary ||
        progress.current_blockers ||
        progress.recent_validation ||
        progress.handoff_notes)
  )

  return (
    <TaskNoteSectionCard
      title="执行进展与当前状态 (Progress & Current State)"
      icon={<Activity size={14} className="text-emerald-500" />}
      origin="agent"
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      isEmpty={!hasContent}
      emptyText="暂无执行进展快照记录"
    >
      <div className="flex flex-col gap-2.5 text-xs text-app-secondary">
        {/* 1. 当前微观焦点工作 (断点 PC 指针) */}
        {progress?.current_work ? (
          <div className="flex items-start gap-1.5 leading-relaxed">
            <span className="shrink-0 font-semibold text-app-primary">当前微观焦点：</span>
            <span className="font-medium text-app-primary">{progress.current_work}</span>
          </div>
        ) : null}

        {/* 2. 阶段已完成总结 */}
        {progress?.completed_summary ? (
          <div className="leading-relaxed">
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">已完成总结：</span>
            <span>{progress.completed_summary}</span>
          </div>
        ) : null}

        {/* 3. 当前阻塞与风险 (Callout 单边琥珀色竖线) */}
        {progress?.current_blockers ? (
          <div className="my-0.5 border-l-2 border-amber-500 pl-3 py-1">
            <div className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
              <AlertTriangle size={13} />
              <span>当前阻塞与风险</span>
            </div>
            <div className="mt-0.5 leading-relaxed text-amber-900 dark:text-amber-200">
              {progress.current_blockers}
            </div>
          </div>
        ) : null}

        {/* 4. 最近重要验证结论 */}
        {progress?.recent_validation ? (
          <div className="flex items-start gap-1.5 leading-relaxed">
            <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" />
            <div>
              <span className="font-semibold text-app-primary">最近验证：</span>
              <span>{progress.recent_validation}</span>
            </div>
          </div>
        ) : null}

        {/* 5. 交接风险与避坑备忘 */}
        {progress?.handoff_notes ? (
          <div className="text-[11px] leading-relaxed text-app-muted">
            <span className="font-medium text-app-secondary">交接避坑：</span>
            <span>{progress.handoff_notes}</span>
          </div>
        ) : null}
      </div>
    </TaskNoteSectionCard>
  )
})
