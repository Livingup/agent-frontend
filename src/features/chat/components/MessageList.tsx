import { Virtuoso } from "react-virtuoso"
import { CheckCircle2, Circle, Loader2, XCircle } from "lucide-react"

import { MarkdownContent } from "@/features/chat/components/MarkdownContent"
import type { ChatMessage, ExecutionBlock, PendingInteraction, TimelineItem, ToolActivity } from "@/features/chat/model/chatTypes"

export function MessageList({
  timeline,
  pendingInteraction,
}: {
  timeline: TimelineItem[]
  pendingInteraction: PendingInteraction | null
}) {
  return (
    <div className="min-h-0 flex-1 overflow-hidden">
      <Virtuoso
        data={timeline}
        followOutput="smooth"
        className="rounded-xl"
        components={{
          EmptyPlaceholder: () => (
            <div className="flex h-full items-center justify-center p-8">
              <div className="max-w-md text-center">
                <div className="text-lg font-semibold text-stone-900">打开工作目录，开始对话</div>
                <div className="mt-2 text-sm text-stone-500">选择项目后，左侧展示目录树，中间显示 Agent 对话，右侧显示命令终端。</div>
                <button className="mt-5 rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800">
                  打开目录
                </button>
              </div>
            </div>
          ),
          Footer: () => (
            <>
              {pendingInteraction ? (
                <div className="px-6 pb-5 pt-2">
                  <div className="rounded-xl border border-amber-300 bg-amber-50 p-4">
                    <div className="mb-3 flex items-center justify-between text-xs text-amber-800">
                      <span className="font-medium">等待用户反馈</span>
                      <span>{pendingInteraction.interaction_id}</span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {pendingInteraction.options.map((option) => (
                        <button key={option.id} className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-stone-900 hover:bg-amber-100">
                          <span className="block font-medium">{option.label}</span>
                          {option.description ? <span className="block text-xs text-stone-500">{option.description}</span> : null}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          ),
        }}
        itemContent={(_, item) => <TimelineItemView item={item} />}
      />
    </div>
  )
}

function TimelineItemView({ item }: { item: TimelineItem }) {
  if (item.kind === "execution_block") {
    return <ExecutionBlockView block={item.block} />
  }
  return <ChatBubble message={item.message} />
}

function ChatBubble({ message }: { message: ChatMessage }) {
  const isUser = message.role === "user"
  return (
    <div className={`flex px-6 py-3 ${isUser ? "justify-end" : "justify-start"}`}>
      <article className={`max-w-[72%] rounded-2xl border p-4 shadow-sm ${isUser ? "border-stone-900 bg-stone-900 text-white" : "border-stone-300/80 bg-white/70 text-stone-950"}`}>
        <div className={`mb-3 flex items-center gap-3 text-xs ${isUser ? "text-stone-300" : "text-stone-500"}`}>
          <span className={`font-medium ${isUser ? "text-white" : "text-stone-800"}`}>{isUser ? "你" : "Agent"}</span>
          <span>{new Date(message.createdAt).toLocaleTimeString()}</span>
          {message.status === "sending" ? <span>发送中</span> : null}
          {message.status === "accepted" ? <span>已接收</span> : null}
        </div>
        <MarkdownContent text={message.content.text} format={message.content.text_format} />
      </article>
    </div>
  )
}

function ExecutionBlockView({ block }: { block: ExecutionBlock }) {
  return (
    <div className="flex justify-center px-6 py-3">
      <section className="w-full max-w-2xl rounded-2xl border border-stone-300/80 bg-white/50 p-4 shadow-sm">
        <div className="space-y-4">
          {block.iterations.map((iteration) => {
            const completedCount = iteration.tools.filter((tool) => tool.status !== "running").length
            const failedCount = iteration.tools.filter((tool) => tool.status === "failed").length
            return (
              <div key={iteration.id} className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-xs font-semibold text-stone-500">第 {iteration.index} 轮</div>
                  {iteration.llm?.modelAlias ? <div className="truncate text-[11px] text-stone-400">{iteration.llm.modelAlias}</div> : null}
                </div>
                {iteration.llm ? (
                  <div className="rounded-xl border border-stone-200 bg-white/70 px-3 py-2">
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 text-sm font-medium text-stone-800">
                        {iteration.llm.status === "waiting" || iteration.llm.status === "thinking" ? <Loader2 size={14} className="animate-spin text-stone-500" /> : null}
                        {iteration.llm.status === "completed" ? <CheckCircle2 size={14} className="text-emerald-600" /> : null}
                        {iteration.llm.status === "failed" ? <XCircle size={14} className="text-red-600" /> : null}
                        <span>{iteration.llm.label}</span>
                      </div>
                      {iteration.llm.durationMs !== undefined ? <span className="text-xs text-stone-500">用时 {formatDuration(iteration.llm.durationMs)}</span> : null}
                    </div>
                    {iteration.llm.errorMessage ? <div className="mt-2 text-xs text-red-600">{iteration.llm.errorMessage}</div> : null}
                  </div>
                ) : null}
                {iteration.tools.length ? (
                  <div className="rounded-xl border border-stone-200 bg-white/70 px-3 py-2">
                    <div className="mb-2 flex items-center justify-between gap-3 text-xs text-stone-500">
                      <span className="font-medium text-stone-700">
                        工具执行中 · {completedCount}/{iteration.tools.length} 完成{failedCount ? ` · ${failedCount} 失败` : ""}
                      </span>
                    </div>
                    <div className="space-y-2">
                      {iteration.tools.map((activity) => (
                        <ToolActivityRow key={activity.toolCallId} activity={activity} />
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            )
          })}
        </div>
      </section>
    </div>
  )
}

function ToolActivityRow({ activity }: { activity: ToolActivity }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-stone-50 px-3 py-2">
      <div className="flex min-w-0 items-center gap-2">
        {activity.status === "running" ? <Circle size={12} className="text-amber-600" /> : null}
        {activity.status === "completed" ? <CheckCircle2 size={14} className="text-emerald-600" /> : null}
        {activity.status === "failed" ? <XCircle size={14} className="text-red-600" /> : null}
        <div className="min-w-0">
          <div className="truncate text-sm font-medium text-stone-900">{activity.toolName}</div>
          {activity.errorMessage ? <div className="truncate text-xs text-red-600">{activity.errorMessage}</div> : null}
        </div>
      </div>
      <div className="shrink-0 text-xs text-stone-500">
        {activity.status === "running" ? "运行中" : activity.durationMs !== undefined ? formatDuration(activity.durationMs) : activity.status}
      </div>
    </div>
  )
}

function formatDuration(durationMs: number) {
  if (durationMs >= 1000) {
    const seconds = durationMs / 1000
    return `${seconds.toFixed(seconds >= 10 ? 0 : 1)}s`
  }
  return `${durationMs}ms`
}
