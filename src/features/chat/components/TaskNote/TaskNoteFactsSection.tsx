import { AlertOctagon, CheckCircle, FileCode, HelpCircle, Link as LinkIcon, Search, ShieldAlert } from "lucide-react"
import { memo } from "react"

import type { DiscoveryItem, IssueItem, WorkspaceContextItem } from "@/features/chat/api/taskNoteApi"
import { TaskNoteSectionCard } from "./TaskNoteSectionCard"

export type TaskNoteFactsSectionProps = {
  workspaceContexts: WorkspaceContextItem[]
  discoveries: DiscoveryItem[]
  issues: IssueItem[]
  isCollapsed: boolean
  onToggleCollapse: () => void
  densityMode: "compact" | "expanded"
}

export const TaskNoteFactsSection = memo(function TaskNoteFactsSection({
  workspaceContexts,
  discoveries,
  issues,
  isCollapsed,
  onToggleCollapse,
  densityMode,
}: TaskNoteFactsSectionProps) {
  const totalCount = workspaceContexts.length + discoveries.length + issues.length
  const unresolvedIssues = issues.filter((i) => i.status !== "resolved" && i.status !== "wont_fix")
  const resolvedIssues = issues.filter((i) => i.status === "resolved" || i.status === "wont_fix")

  return (
    <TaskNoteSectionCard
      title="背景事实与避坑认知 (Facts & Issues)"
      icon={<ShieldAlert size={14} className="text-amber-500" />}
      count={totalCount}
      origin="agent"
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      isEmpty={totalCount === 0}
      emptyText="暂无背景素材、新发现与问题记录（按需发生）"
    >
      <div className="flex flex-col gap-3 text-xs text-slate-700 dark:text-slate-300">
        {/* 1. 问题与阻塞跟踪 (Issues) - 优先展示未闭环项 */}
        {issues.length > 0 ? (
          <div>
            <div className="flex items-center justify-between mb-1.5 font-medium text-slate-600 dark:text-slate-400">
              <div className="flex items-center gap-1.5">
                <AlertOctagon size={13} className="text-rose-500" />
                <span>问题与阻塞跟踪 (Issues)</span>
              </div>
              <span className="text-[10px] text-slate-400">
                {unresolvedIssues.length} 个进行中 · {resolvedIssues.length} 个已闭环
              </span>
            </div>

            <div className="flex flex-col gap-2">
              {/* 未解决问题 */}
              {unresolvedIssues.map((issue) => (
                <div
                  key={issue.issue_id}
                  className="rounded-lg border border-rose-200 bg-rose-50/60 p-2 text-rose-950 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold">{issue.issue_content}</span>
                    <span className="shrink-0 rounded bg-rose-200/80 px-1 py-0.5 text-[9px] font-semibold text-rose-800 dark:bg-rose-900 dark:text-rose-200">
                      {issue.status}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] leading-relaxed text-rose-800/90 dark:text-rose-300">
                    <span className="font-medium">影响：</span>
                    {issue.impact}
                  </div>
                  {issue.next_action ? (
                    <div className="mt-0.5 text-[11px] text-rose-700 dark:text-rose-300">
                      <span className="font-medium">下一步排查：</span>
                      {issue.next_action}
                    </div>
                  ) : null}
                </div>
              ))}

              {/* 已解决问题与复盘 resolution */}
              {resolvedIssues.map((issue) => (
                <div
                  key={issue.issue_id}
                  className="rounded-lg border border-emerald-100 bg-emerald-50/40 p-2 text-slate-700 dark:border-emerald-950/60 dark:bg-emerald-950/20 dark:text-slate-300"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 font-medium text-slate-800 dark:text-slate-200">
                      <CheckCircle size={13} className="text-emerald-600" />
                      <span>{issue.issue_content}</span>
                    </div>
                    <span className="shrink-0 rounded bg-emerald-100 px-1 py-0.5 text-[9px] font-medium text-emerald-800 dark:bg-emerald-900/60 dark:text-emerald-300">
                      已解决
                    </span>
                  </div>
                  {issue.resolution ? (
                    <div className="mt-1 rounded bg-white/70 p-1.5 text-[11px] text-emerald-900 dark:bg-slate-900/60 dark:text-emerald-300">
                      <span className="font-semibold">根因与避坑复盘：</span>
                      {issue.resolution}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* 2. 客观认知发现 (Discoveries) */}
        {discoveries.length > 0 ? (
          <div>
            <div className="flex items-center gap-1.5 mb-1.5 font-medium text-slate-600 dark:text-slate-400">
              <HelpCircle size={13} className="text-sky-500" />
              <span>新认知事实与避坑反模式 (Discoveries)</span>
            </div>

            <div className="flex flex-col gap-1.5">
              {discoveries.map((disc) => (
                <div
                  key={disc.discovery_id}
                  className="rounded-lg border border-slate-100 bg-slate-50/50 p-2 dark:border-slate-800 dark:bg-slate-800/30"
                >
                  <div className="font-medium text-slate-800 dark:text-slate-200">
                    {disc.discovery_content}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400">
                    <span className="font-medium text-slate-700 dark:text-slate-300">影响：</span>
                    {disc.impact}
                  </div>
                  {disc.source_path ? (
                    <div className="mt-0.5 font-mono text-[10px] text-slate-400">
                      凭据: {disc.source_path}
                      {disc.line_ranges?.length
                        ? ` (L${disc.line_ranges.map((r) => `${r.start_line}-${r.end_line}`).join(", ")})`
                        : ""}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* 3. 背景材料素材 (Workspace Context) */}
        {workspaceContexts.length > 0 ? (
          <div>
            <div className="flex items-center gap-1.5 mb-1.5 font-medium text-slate-600 dark:text-slate-400">
              <FileCode size={13} className="text-slate-500" />
              <span>背景定位材料 (Workspace Context)</span>
            </div>

            <div className="flex flex-col gap-1">
              {workspaceContexts.map((ctx) => (
                <div
                  key={ctx.context_id}
                  className="rounded border border-slate-100 bg-slate-50/40 p-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-800/20"
                >
                  <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                    {ctx.source_type === "file" || ctx.source_type === "directory" ? (
                      <FileCode size={12} className="shrink-0 text-slate-400" />
                    ) : ctx.source_type === "web_search" ? (
                      <Search size={12} className="shrink-0 text-slate-400" />
                    ) : (
                      <LinkIcon size={12} className="shrink-0 text-slate-400" />
                    )}
                    <span className="font-medium uppercase text-[9px] text-slate-400">
                      {ctx.source_type}
                    </span>
                    {ctx.path ? (
                      <span className="truncate font-mono font-medium text-slate-800 dark:text-slate-200">
                        {ctx.path}
                      </span>
                    ) : ctx.search_content ? (
                      <span className="truncate font-medium">{ctx.search_content}</span>
                    ) : null}
                  </div>

                  {ctx.description ? (
                    <div className="mt-0.5 text-slate-500 dark:text-slate-400">
                      {ctx.description}
                    </div>
                  ) : null}

                  {ctx.line_ranges?.length ? (
                    <div className="mt-0.5 font-mono text-[10px] text-blue-600 dark:text-blue-400">
                      行号: {ctx.line_ranges.map((r) => `${r.start_line}-${r.end_line}`).join(", ")}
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
