import { CheckSquare, GitCommit, Layers, Lightbulb } from "lucide-react"
import { memo } from "react"
import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import type { DecisionItem, SolutionItem, TodoItem } from "@/features/chat/api/taskNoteApi"
import { TaskNoteSectionCard } from "./TaskNoteSectionCard"

export type TaskNotePlanSectionProps = {
  solution: SolutionItem | null
  decisions: DecisionItem[]
  todos: TodoItem[]
  isCollapsed: boolean
  onToggleCollapse: () => void
  densityMode: "compact" | "expanded"
}

export const TaskNotePlanSection = memo(function TaskNotePlanSection({
  solution,
  decisions,
  todos,
  isCollapsed,
  onToggleCollapse,
  densityMode,
}: TaskNotePlanSectionProps) {
  const totalCount = (solution ? 1 : 0) + decisions.length + todos.length
  const sortedTodos = [...todos].sort((a, b) => (a.priority ?? 99) - (b.priority ?? 99))

  return (
    <TaskNoteSectionCard
      title="计划、方案与决策 (Plan & Roadmap)"
      icon={<Layers size={14} className="text-indigo-500" />}
      count={totalCount}
      origin="agent"
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      isEmpty={totalCount === 0}
      emptyText="暂无方案设计、决策与待办（按需发生）"
    >
      <div className="flex flex-col gap-3 text-xs text-slate-700 dark:text-slate-300">
        {/* 1. 宏观技术方案 (Solution) */}
        {solution ? (
          <div className="rounded-lg border border-slate-100 bg-slate-50/50 p-2.5 dark:border-slate-800 dark:bg-slate-800/40">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-slate-800 dark:text-slate-200">
                <Lightbulb size={13} className="text-amber-500" />
                <span>当前宏观方案 (Solution Architecture)</span>
              </div>
              <span
                className={[
                  "rounded px-1.5 py-0.5 text-[9px] font-medium",
                  solution.solution_status === "active"
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400"
                    : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400",
                ].join(" ")}
              >
                {solution.solution_status === "active" ? "活跃方案" : "已废弃"}
              </span>
            </div>
            <div className="prose prose-xs max-w-none text-slate-700 dark:prose-invert dark:text-slate-300">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>
                {densityMode === "compact" && solution.solution_content.length > 300
                  ? `${solution.solution_content.slice(0, 300)}...`
                  : solution.solution_content}
              </ReactMarkdown>
            </div>
          </div>
        ) : null}

        {/* 2. 计划工作项列表 (Todos) */}
        {sortedTodos.length > 0 ? (
          <div>
            <div className="flex items-center justify-between mb-1.5 font-medium text-slate-600 dark:text-slate-400">
              <div className="flex items-center gap-1.5">
                <CheckSquare size={13} className="text-blue-500" />
                <span>计划待办项清单 (Todos)</span>
              </div>
              <span className="text-[10px] text-slate-400">
                {sortedTodos.filter((t) => t.status === "已完成").length} / {sortedTodos.length} 已完成
              </span>
            </div>

            <div className="flex flex-col gap-1">
              {sortedTodos.map((todo) => {
                const isDone = todo.status === "已完成"
                const isDoing = todo.status === "执行中"
                return (
                  <div
                    key={todo.todo_id}
                    className={[
                      "flex items-start gap-2 rounded-md px-2 py-1.5 transition-colors",
                      isDone
                        ? "bg-emerald-50/50 text-slate-500 dark:bg-emerald-950/20 dark:text-slate-400"
                        : isDoing
                        ? "border border-blue-200/80 bg-blue-50/60 text-slate-800 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-slate-200"
                        : "bg-slate-50/60 text-slate-700 dark:bg-slate-800/30 dark:text-slate-300",
                    ].join(" ")}
                  >
                    <span
                      className={[
                        "mt-0.5 inline-flex size-3.5 shrink-0 items-center justify-center rounded text-[9px] font-semibold",
                        isDone
                          ? "bg-emerald-500 text-white"
                          : isDoing
                          ? "animate-pulse bg-blue-500 text-white"
                          : "border border-slate-300 dark:border-slate-600",
                      ].join(" ")}
                    >
                      {isDone ? "✓" : isDoing ? "⏳" : ""}
                    </span>

                    <span className="shrink-0 font-mono text-[10px] text-slate-400">
                      P{todo.priority}
                    </span>

                    <span
                      className={[
                        "min-w-0 flex-1 leading-tight",
                        isDone ? "line-through text-slate-400 dark:text-slate-500" : "",
                      ].join(" ")}
                    >
                      {todo.todo_content}
                    </span>

                    <span
                      className={[
                        "shrink-0 rounded px-1 text-[9px]",
                        isDone
                          ? "text-emerald-600 dark:text-emerald-400"
                          : isDoing
                          ? "text-blue-600 font-semibold dark:text-blue-400"
                          : "text-slate-400",
                      ].join(" ")}
                    >
                      {todo.status}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        ) : null}

        {/* 3. 关键架构与技术决策 (Decisions) */}
        {decisions.length > 0 ? (
          <div>
            <div className="flex items-center gap-1.5 mb-1.5 font-medium text-slate-600 dark:text-slate-400">
              <GitCommit size={13} className="text-purple-500" />
              <span>技术决策与取舍 (Decisions)</span>
            </div>

            <div className="flex flex-col gap-2">
              {decisions.map((dec) => (
                <div
                  key={dec.decision_id}
                  className="rounded-lg border border-slate-100 bg-slate-50/50 p-2 dark:border-slate-800 dark:bg-slate-800/30"
                >
                  <div className="font-semibold text-slate-800 dark:text-slate-200">
                    {dec.decision_content}
                  </div>
                  <div className="mt-1 text-slate-600 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">采纳理由：</span>
                    {dec.rationale}
                  </div>
                  {dec.alternatives ? (
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-medium">被放弃备选：</span>
                      {dec.alternatives}
                    </div>
                  ) : null}
                  {dec.impact ? (
                    <div className="mt-0.5 text-[11px] text-purple-700 dark:text-purple-300">
                      <span className="font-medium">硬性约束影响：</span>
                      {dec.impact}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </TaskNoteSectionCard>
  )
})
