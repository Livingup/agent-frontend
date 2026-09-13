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
      title="任务概览与即刻指针 (Overview & Pointer)"
      icon={<Compass size={14} className="text-blue-500" />}
      origin="agent"
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      isEmpty={!hasContent}
      emptyText="暂无任务概览与恢复快照"
    >
      <div className="flex flex-col gap-3 text-xs text-slate-700 dark:text-slate-300">
        {/* 即刻下一步 PC 指针 (最高优先级) */}
        {progress?.next_step ? (
          <div className="rounded-lg border border-blue-200/90 bg-blue-50/70 p-2.5 dark:border-blue-900/60 dark:bg-blue-950/40">
            <div className="flex items-center gap-1.5 font-semibold text-blue-800 dark:text-blue-300">
              <Compass size={14} className="animate-spin-slow shrink-0" />
              <span>唤醒后即刻下一步 (Next Action Pointer)</span>
            </div>
            <div className="mt-1 font-mono text-[11px] leading-relaxed text-blue-950 dark:text-blue-100">
              {progress.next_step}
            </div>
          </div>
        ) : null}

        {/* 当前正在进行的微观动作 */}
        {progress?.current_work ? (
          <div className="flex items-start gap-2">
            <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-400">
              当前正在进行
            </span>
            <span className="min-w-0 leading-relaxed">{progress.current_work}</span>
          </div>
        ) : null}

        {/* 已完成工作总结 */}
        {progress?.completed_summary ? (
          <div className="flex items-start gap-2">
            <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400">
              已完成摘要
            </span>
            <span className="min-w-0 leading-relaxed text-slate-600 dark:text-slate-300">
              {progress.completed_summary}
            </span>
          </div>
        ) : null}

        {/* 当前阻塞与风险 */}
        {progress?.current_blockers ? (
          <div className="flex items-start gap-2 rounded-md bg-amber-50/80 p-2 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
            <AlertTriangle size={13} className="mt-0.5 shrink-0 text-amber-600" />
            <div className="min-w-0">
              <span className="font-semibold">当前阻塞：</span>
              <span className="leading-relaxed">{progress.current_blockers}</span>
            </div>
          </div>
        ) : null}

        {/* 最近验证结论 */}
        {progress?.recent_validation ? (
          <div className="flex items-start gap-2 text-slate-600 dark:text-slate-400">
            <CheckCircle2 size={13} className="mt-0.5 shrink-0 text-emerald-600" />
            <div className="min-w-0">
              <span className="font-medium text-slate-700 dark:text-slate-300">最近验证：</span>
              <span>{progress.recent_validation}</span>
            </div>
          </div>
        ) : null}

        {/* 正式需求规格 (Expanded 模式下展开更多或展示) */}
        {mission?.refined_requirement ? (
          <div className="mt-1 rounded-lg border border-slate-100 bg-slate-50/60 p-2 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex items-center gap-1.5 font-medium text-slate-600 dark:text-slate-400">
              <FileText size={13} />
              <span>正式需求规格书 (Refined Requirement)</span>
            </div>
            <div className="prose prose-xs mt-1 max-w-none text-slate-700 dark:prose-invert dark:text-slate-300">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {densityMode === "compact" && mission.refined_requirement.length > 200
                  ? `${mission.refined_requirement.slice(0, 200)}...`
                  : mission.refined_requirement}
              </ReactMarkdown>
            </div>
          </div>
        ) : null}

        {/* 交接备忘 */}
        {progress?.handoff_notes ? (
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-medium">交接避坑：</span>
            <span>{progress.handoff_notes}</span>
          </div>
        ) : null}
      </div>
    </TaskNoteSectionCard>
  )
})
