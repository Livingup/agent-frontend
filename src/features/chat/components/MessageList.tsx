import { Virtuoso } from "react-virtuoso"

import { MarkdownContent } from "@/features/chat/components/MarkdownContent"
import type { ChatMessage, PendingInteraction } from "@/features/chat/model/chatTypes"
import { Badge } from "@/shared/components/Badge"

export function MessageList({
  messages,
  pendingInteraction,
}: {
  messages: ChatMessage[]
  pendingInteraction: PendingInteraction | null
}) {
  return (
    <div className="h-full min-h-0 overflow-hidden rounded-3xl border border-white/10 bg-slate-950/35">
      <Virtuoso
        data={messages}
        followOutput="smooth"
        itemContent={(_, message) => (
          <div className="px-5 py-3">
            <article className="rounded-3xl border border-white/10 bg-white/[0.04] p-4">
              <div className="mb-3 flex items-center justify-between gap-3">
                <Badge tone={message.role === "assistant" ? "blue" : "slate"}>{message.role}</Badge>
                <span className="text-xs text-slate-500">{new Date(message.createdAt).toLocaleTimeString()}</span>
              </div>
              <MarkdownContent text={message.content.text} format={message.content.text_format} />
            </article>
          </div>
        )}
        components={{
          Footer: () =>
            pendingInteraction ? (
              <div className="px-5 pb-5 pt-2">
                <div className="rounded-3xl border border-amber-400/30 bg-amber-500/10 p-4">
                  <div className="mb-3 flex items-center justify-between">
                    <Badge tone="amber">等待用户反馈</Badge>
                    <span className="text-xs text-amber-100/70">{pendingInteraction.interaction_id}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {pendingInteraction.options.map((option) => (
                      <button key={option.id} className="rounded-2xl border border-amber-300/20 bg-amber-200/10 px-3 py-2 text-sm text-amber-50 transition hover:bg-amber-200/20">
                        <span className="block font-medium">{option.label}</span>
                        {option.description ? <span className="block text-xs text-amber-100/65">{option.description}</span> : null}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : null,
        }}
      />
    </div>
  )
}
