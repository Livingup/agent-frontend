import { Virtuoso } from "react-virtuoso"

import { MarkdownContent } from "@/features/chat/components/MarkdownContent"
import type { ChatMessage, PendingInteraction, ToolActivity } from "@/features/chat/model/chatTypes"

export function MessageList({
  messages,
  activities,
  pendingInteraction,
}: {
  messages: ChatMessage[]
  activities: ToolActivity[]
  pendingInteraction: PendingInteraction | null
}) {
  return (
    <div className="min-h-0 flex-1 overflow-hidden">
      <Virtuoso
        data={messages}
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
              <ToolActivityBlock activities={activities} />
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
        itemContent={(_, message) => (
          <div className="px-6 py-3">
            <article className="max-w-3xl rounded-xl border border-stone-300/80 bg-white/65 p-4 shadow-sm">
              <div className="mb-3 flex items-center gap-3 text-xs text-stone-500">
                <span className="font-medium text-stone-800">{message.role === "assistant" ? "research_assistant" : message.role}</span>
                <span>{new Date(message.createdAt).toLocaleTimeString()}</span>
              </div>
              <MarkdownContent text={message.content.text} format={message.content.text_format} />
            </article>
          </div>
        )}
      />
    </div>
  )
}

function ToolActivityBlock({ activities }: { activities: ToolActivity[] }) {
  if (activities.length === 0) return null

  return (
    <div className="px-6 py-3">
      <div className="max-w-3xl rounded-xl border border-stone-300/80 bg-white/55 p-3">
        <div className="mb-2 text-xs font-medium text-stone-600">已调用 {activities.length} 个工具</div>
        <div className="space-y-2">
          {activities.slice(0, 6).map((activity) => (
            <div key={activity.id} className="rounded-lg border border-stone-200 bg-white px-3 py-2">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-stone-900">{activity.toolName}</div>
                  <div className="mt-1 truncate text-xs text-stone-500">{activity.title}</div>
                </div>
                <span className={activity.status === "failed" ? "text-xs text-red-600" : activity.status === "running" ? "text-xs text-amber-700" : "text-xs text-emerald-700"}>
                  {activity.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
