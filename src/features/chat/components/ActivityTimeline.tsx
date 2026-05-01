import { CheckCircle2, CircleDashed, Terminal, XCircle } from "lucide-react"

import type { ToolActivity } from "@/features/chat/model/chatTypes"
import { Badge } from "@/shared/components/Badge"

function ActivityIcon({ status, hasTerminal }: { status: ToolActivity["status"]; hasTerminal: boolean }) {
  if (hasTerminal) return <Terminal size={16} />
  if (status === "running") return <CircleDashed size={16} className="animate-spin" />
  if (status === "failed") return <XCircle size={16} />
  return <CheckCircle2 size={16} />
}

export function ActivityTimeline({ activities }: { activities: ToolActivity[] }) {
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-3xl border border-white/10 bg-slate-950/35">
      <div className="border-b border-white/10 px-4 py-3">
        <div className="text-sm font-semibold text-slate-100">工具活动</div>
        <div className="mt-1 text-xs text-slate-500">完整 tool_use 后才进入执行状态</div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-auto p-4">
        {activities.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-white/10 p-4 text-sm text-slate-500">暂无工具活动</div>
        ) : (
          activities.map((activity) => (
            <article key={activity.id} className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2 text-sm font-medium text-slate-100">
                  <span className="text-slate-400"><ActivityIcon status={activity.status} hasTerminal={Boolean(activity.terminalSessionId)} /></span>
                  <span className="truncate">{activity.title}</span>
                </div>
                <Badge tone={activity.status === "failed" ? "red" : activity.status === "running" ? "amber" : "green"}>{activity.status}</Badge>
              </div>
              <div className="mb-2 font-mono text-xs text-slate-500">{activity.toolName}</div>
              {activity.argumentsPreview ? (
                <pre className="max-h-36 overflow-auto whitespace-pre-wrap rounded-xl bg-slate-950/70 p-2 text-xs leading-5 text-slate-300">
                  {JSON.stringify(activity.argumentsPreview, null, 2)}
                </pre>
              ) : null}
              {activity.errorMessage ? <div className="mt-2 text-xs text-red-200">{activity.errorMessage}</div> : null}
            </article>
          ))
        )}
      </div>
    </div>
  )
}
