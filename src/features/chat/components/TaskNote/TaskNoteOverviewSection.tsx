import { AlertTriangle, CheckCircle2, Compass, FileText, Flag } from "lucide-react"
import { memo } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import type { MissionItem, ProgressItem } from "@/features/chat/api/taskNoteApi"
import { TaskNoteSectionCard } from "./TaskNoteSectionCard"

export type TaskNoteOverviewSectionProps = {
  mission: MissionItem | null
  progress: ProgressItem | null
  isCollapsed: boolean
  onToggleCollapse: () => void
  densityMode: "compact" | "expanded"
}

export const TaskNoteOverviewSection = memo(function TaskNoteOverviewSection({
  mission,
  progress,
  isCollapsed,
  onToggleCollapse,
  densityMode,
}: TaskNoteOverviewSectionProps) {
  const hasContent = Boolean(mission || progress)

  return (
    <TaskNoteSectionCard
      title="任务概述与当前进展 (Overview & Progress)"
      icon={<Compass size={14} className="text-blue-500" />}
      origin="agent"
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      isEmpty={!hasContent}
      emptyText="暂无任务需求与进展记录"
    >
      <div className="flex flex-col gap-2.5 text-xs text-app-secondary">
        {/* 正式需求规格 (Refined Requirement) */}
        {mission?.refined_requirement ? (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-app-primary">
              <FileText size={13} className="text-app-muted" />
              <span>正式需求规格 (Refined Requirement)</span>
            </div>
            <div className="prose prose-xs max-w-none text-app-secondary dark:prose-invert">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {densityMode === "compact" && mission.refined_requirement.length > 260
                  ? `${mission.refined_requirement.slice(0, 260)}...`
                  : mission.refined_requirement}
              </ReactMarkdown>
            </div>
          </div>
        ) : null}

        {/* 当前正在进行的微观动作 */}
        {progress?.current_work ? (
          <div className="leading-relaxed">
            <span className="font-semibold text-app-primary">当前正在进行：</span>
            <span>{progress.current_work}</span>
          </div>
        ) : null}

        {/* 已完成工作总结 */}
        {progress?.completed_summary ? (
          <div className="leading-relaxed">
            <span className="font-semibold text-emerald-600 dark:text-emerald-400">已完成摘要：</span>
            <span>{progress.completed_summary}</span>
          </div>
        ) : null}

        {/* 当前阻塞与风险 (Callout 风格左侧单边竖线，无背景卡片) */}
        {progress?.current_blockers ? (
          <div className="border-l-2 border-amber-500 pl-3 py-1 my-0.5">
            <div className="flex items-center gap-1.5 font-semibold text-amber-600 dark:text-amber-400">
              <AlertTriangle size={13} />
              <span>当前阻塞与风险</span>
            </div>
            <div className="mt-0.5 leading-relaxed text-amber-900 dark:text-amber-200">
              {progress.current_blockers}
            </div>
          </div>
        ) : null}

        {/* 最近验证结论 */}
        {progress?.recent_validation ? (
          <div className="flex items-start gap-1.5 leading-relaxed">
            <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" />
            <div>
              <span className="font-semibold text-app-primary">最近验证：</span>
              <span>{progress.recent_validation}</span>
            </div>
          </div>
        ) : null}

        {/* 交接备忘 */}
        {progress?.handoff_notes ? (
          <div className="text-[11px] text-app-muted leading-relaxed">
            <span className="font-medium text-app-secondary">交接避坑：</span>
            <span>{progress.handoff_notes}</span>
          </div>
        ) : null}
      </div>
    </TaskNoteSectionCard>
  )
})
