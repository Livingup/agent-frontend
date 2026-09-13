import { ChevronDown, ChevronRight } from "lucide-react"
import { type ReactNode } from "react"

export type SectionSourceOrigin = "agent" | "runtime" | "mixed"

export type TaskNoteSectionCardProps = {
  title: string
  icon?: ReactNode
  count?: number
  origin?: SectionSourceOrigin
  isCollapsed: boolean
  onToggleCollapse: () => void
  isEmpty?: boolean
  emptyText?: string
  children: ReactNode
  className?: string
  action?: ReactNode
}

export function TaskNoteSectionCard({
  title,
  icon,
  count,
  origin,
  isCollapsed,
  onToggleCollapse,
  isEmpty = false,
  emptyText = "暂无记录（按需发生）",
  children,
  className = "",
  action,
}: TaskNoteSectionCardProps) {
  return (
    <div
      className={[
        "rounded-xl border border-slate-200/80 bg-white/80 shadow-sm transition-colors dark:border-slate-800 dark:bg-slate-900/80",
        className,
      ].join(" ")}
    >
      <header
        onClick={onToggleCollapse}
        className="flex cursor-pointer select-none items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50/70 dark:hover:bg-slate-800/50"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-slate-400 dark:text-slate-500">
            {isCollapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
          </span>
          {icon ? <span className="text-slate-600 dark:text-slate-400">{icon}</span> : null}
          <span className="truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
            {title}
          </span>
          {typeof count === "number" ? (
            <span
              className={[
                "rounded-full px-1.5 py-0.2 text-[10px] font-medium",
                count > 0
                  ? "bg-blue-50 text-blue-600 dark:bg-blue-950/60 dark:text-blue-400"
                  : "bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500",
              ].join(" ")}
            >
              {count}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {origin ? (
            <span
              className={[
                "rounded px-1 py-0.5 text-[9px] font-medium uppercase tracking-wider",
                origin === "agent"
                  ? "bg-purple-50 text-purple-600 dark:bg-purple-950/60 dark:text-purple-300"
                  : origin === "runtime"
                  ? "bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                  : "bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-300",
              ].join(" ")}
              title={
                origin === "agent"
                  ? "Agent 语义提炼维护"
                  : origin === "runtime"
                  ? "底层程序自动记录"
                  : "混合模式"
              }
            >
              {origin === "agent"
                ? "Agent"
                : origin === "runtime"
                ? "Runtime"
                : "Mixed"}
            </span>
          ) : null}
          {action ? <div onClick={(e) => e.stopPropagation()}>{action}</div> : null}
        </div>
      </header>

      {!isCollapsed ? (
        <div className="border-t border-slate-100 px-3 py-2.5 dark:border-slate-800/80">
          {isEmpty ? (
            <div className="py-2 text-center text-xs text-slate-400 dark:text-slate-500">
              {emptyText}
            </div>
          ) : (
            children
          )}
        </div>
      ) : null}
    </div>
  )
}
