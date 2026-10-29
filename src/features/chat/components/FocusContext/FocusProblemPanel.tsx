import { memo, useMemo, type ReactNode } from "react"
import { RefreshCw } from "lucide-react"
import { useFocusContextQuery } from "@/features/chat/hooks/useFocusContextQuery"
import { buildFocusProblemListView, focusContextErrorView } from "@/features/chat/model/focusProblemView"

type Props = { taskId?: string | null; agentInstanceId: string; headerLeading?: ReactNode }
export const FocusProblemPanel = memo(function FocusProblemPanel({ taskId, agentInstanceId, headerLeading }: Props) {
  const { data, isLoading, isFetching, error, errorKind, refetch } = useFocusContextQuery(taskId, agentInstanceId)
  const view = useMemo(() => buildFocusProblemListView(data), [data])
  const errorView = error ? focusContextErrorView(errorKind ?? "other", error instanceof Error ? error.message : "请求失败") : null
  return <div className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-app-bg text-app-primary">
    <header className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-app-border/80 bg-app-shell/70 px-3">
      {headerLeading ?? <span className="text-xs font-semibold">问题列表</span>}
      <button
        type="button"
        onClick={() => void refetch()}
        title="刷新问题列表"
        className="rounded p-1 text-app-muted transition-colors hover:text-app-primary"
      >
        <RefreshCw size={12} className={isFetching ? "animate-spin text-app-accent" : ""} aria-label="刷新" />
      </button>
    </header>
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
      {!taskId?.trim() ? <p className="text-xs text-app-muted">任务会期尚未开始</p>
        : isLoading && !data ? <p className="text-xs text-app-muted">加载中…</p>
        : errorView ? <div className="text-xs">
          <p>{errorView.title}</p><p className="break-words text-app-muted">{errorView.message}</p>
          {errorView.retryable && <button type="button" onClick={() => void refetch()} className="mt-2 rounded border border-app-border px-2 py-1">重试</button>}
        </div>
        : view.nodes.length === 0 ? <p className="text-xs text-app-muted">当前没有问题记录</p>
        : <ul className="space-y-3">{view.nodes.map((node) => <li key={node.problemId} style={{ paddingLeft: node.depth * 12 }}>
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className="font-mono text-[10px] text-app-muted">{node.problemId}</span>
            <span className="break-words text-xs text-app-primary">{node.title}</span>
            <span className="text-[10px] text-app-muted">{node.statusText}</span>
          </div>
          {node.compactionText && <span className="mr-2 text-[10px] text-app-muted">{node.compactionText}</span>}
          {node.tokensText && <span className="text-[10px] text-app-muted">{node.tokensText}</span>}
          {node.errorText && <p className="break-words text-[11px] text-rose-600">{node.errorText}</p>}
        </li>)}</ul>}
      {view.hiddenCount > 0 && <p className="mt-3 text-[10px] text-app-muted">仅显示前 {view.nodes.length} 个问题，共 {view.total} 个</p>}
    </div>
  </div>
})
