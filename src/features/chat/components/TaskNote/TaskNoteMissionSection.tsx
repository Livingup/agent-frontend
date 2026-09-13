import { ChevronDown, ChevronRight, Compass, FileText } from "lucide-react"
import { memo, useState } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import type { MissionItem } from "@/features/chat/api/taskNoteApi"
import { TaskNoteSectionCard } from "./TaskNoteSectionCard"

export type TaskNoteMissionSectionProps = {
  mission: MissionItem | null
  isCollapsed: boolean
  onToggleCollapse: () => void
  densityMode: "compact" | "expanded"
}

export const TaskNoteMissionSection = memo(function TaskNoteMissionSection({
  mission,
  isCollapsed,
  onToggleCollapse,
  densityMode,
}: TaskNoteMissionSectionProps) {
  const [showAllPrompts, setShowAllPrompts] = useState(false)

  const hasContent = Boolean(
    mission &&
      (mission.title ||
        mission.refined_requirement ||
        (mission.raw_prompts && mission.raw_prompts.length > 0))
  )

  const rawPrompts = mission?.raw_prompts ?? []
  const visiblePrompts =
    densityMode === "expanded" || showAllPrompts
      ? rawPrompts
      : rawPrompts.slice(-1)

  return (
    <TaskNoteSectionCard
      title="任务意图与需求规格 (Mission & Requirements)"
      icon={<Compass size={14} className="text-blue-500" />}
      origin="agent"
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      isEmpty={!hasContent}
      emptyText="暂无任务意图与需求记录"
    >
      <div className="flex flex-col gap-3 text-xs text-app-secondary">
        {/* 1. 任务标题与生命周期状态 */}
        {mission?.title ? (
          <div className="flex items-center gap-2">
            <span
              className={[
                "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                mission.status === "in_progress"
                  ? "bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300"
                  : mission.status === "completed"
                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                  : mission.status === "abandoned"
                  ? "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                  : "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300",
              ].join(" ")}
            >
              {mission.status === "in_progress"
                ? "执行中"
                : mission.status === "completed"
                ? "已完成"
                : mission.status === "abandoned"
                ? "已废弃"
                : "待处理"}
            </span>
            <span className="font-bold text-sm text-app-primary">
              {mission.title}
            </span>
          </div>
        ) : null}

        {/* 2. 正式需求规格 (Refined Requirement) */}
        {mission?.refined_requirement ? (
          <div className="space-y-1">
            <div className="flex items-center gap-1.5 font-semibold text-app-primary">
              <FileText size={13} className="text-app-muted" />
              <span>正式需求规格与验收边界 (Refined Requirement)</span>
            </div>
            <div className="prose prose-xs max-w-none text-app-secondary dark:prose-invert">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {densityMode === "compact" && mission.refined_requirement.length > 360
                  ? `${mission.refined_requirement.slice(0, 360)}...`
                  : mission.refined_requirement}
              </ReactMarkdown>
            </div>
          </div>
        ) : null}

        {/* 3. 用户原始意图指令 (Raw Prompts 原汁原味保留) */}
        {rawPrompts.length > 0 ? (
          <div className="space-y-1 pt-1">
            <div className="flex items-center justify-between text-[11px] text-app-muted">
              <span className="font-semibold text-app-primary">
                用户原始指令 ({rawPrompts.length})
              </span>
              {rawPrompts.length > 1 && densityMode === "compact" ? (
                <button
                  type="button"
                  onClick={() => setShowAllPrompts(!showAllPrompts)}
                  className="text-[10px] text-blue-600 hover:underline dark:text-blue-400"
                >
                  {showAllPrompts ? "仅看最新" : `全部 (${rawPrompts.length})`}
                </button>
              ) : null}
            </div>

            <div className="flex flex-col gap-1 pl-1">
              {visiblePrompts.map((p, idx) => {
                const promptText =
                  typeof p === "string"
                    ? p
                    : typeof p === "object" && p !== null
                    ? (p as { prompt?: string }).prompt || JSON.stringify(p)
                    : String(p)

                const promptTime =
                  typeof p === "object" && p !== null
                    ? (p as { timestamp?: string }).timestamp
                    : null

                return (
                  <div
                    key={idx}
                    className="border-l-2 border-app-border/70 py-0.5 pl-2.5 text-[11px] leading-relaxed text-app-secondary"
                  >
                    <div className="italic text-app-primary">"{promptText}"</div>
                    {promptTime ? (
                      <div className="mt-0.5 font-mono text-[10px] text-app-muted">
                        {promptTime}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}
      </div>
    </TaskNoteSectionCard>
  )
})
