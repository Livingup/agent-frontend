import { Virtuoso } from "react-virtuoso"
import { CheckCircle2, Circle, Clock3, Loader2, XCircle } from "lucide-react"
import { memo } from "react"
import { useShallow } from "zustand/react/shallow"

import { MarkdownContent } from "@/features/chat/components/MarkdownContent"
import type { ChatMessage, ExecutionBlock, InteractionSelection, PendingInteraction, QueuedUserMessage, TimelineItem, ToolActivity } from "@/features/chat/model/chatTypes"
import { useChatStore } from "@/features/chat/model/chatStore"

const EMPTY_TIMELINE: TimelineItem[] = []
const EMPTY_QUEUED_USER_MESSAGES: QueuedUserMessage[] = []

export const MessageList = memo(function MessageList({
  sceneId,
  onSubmitUserMessage,
  submitDisabled,
}: {
  sceneId: string
  onSubmitUserMessage: (text: string, interactionSelection?: InteractionSelection) => void
  submitDisabled: boolean
}) {
  const { timeline, queuedUserMessages, pendingInteraction } = useChatStore(useShallow((state) => {
    const slice = state.scenes[sceneId]
    return {
      timeline: slice?.timeline ?? EMPTY_TIMELINE,
      queuedUserMessages: slice?.queuedUserMessages ?? EMPTY_QUEUED_USER_MESSAGES,
      pendingInteraction: slice?.pendingInteraction ?? null,
    }
  }))

  return (
    <div className="relative min-h-0 flex-1 overflow-hidden">
      <Virtuoso
        data={timeline}
        followOutput="smooth"
        className="rounded-xl"
        components={{
          EmptyPlaceholder: () => (
            <div className="flex h-full items-center justify-center p-8">
              <div className="max-w-md text-center">
                <div className="text-lg font-semibold text-stone-900">Send your first message</div>
                <div className="mt-2 text-sm text-stone-500">The Agent instance is ready. Use the left tree to select project files; terminal output appears on the right.</div>
              </div>
            </div>
          ),
        }}
        itemContent={(_, item) => (
          <TimelineItemView
            item={item}
            pendingInteraction={pendingInteraction}
            onSubmitUserMessage={onSubmitUserMessage}
            submitDisabled={submitDisabled}
          />
        )}
      />
      <QueuedUserMessagePanel messages={queuedUserMessages} />
    </div>
  )
})

function QueuedUserMessagePanel({ messages }: { messages: QueuedUserMessage[] }) {
  if (messages.length === 0) return null
  return (
    <aside className="pointer-events-none absolute bottom-4 right-4 z-20 w-80 max-w-[calc(100%-2rem)] rounded-2xl border border-amber-200 bg-amber-50/95 p-3 shadow-xl backdrop-blur">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
          <Clock3 size={15} className="text-amber-700" />
          <span>待发送队列</span>
        </div>
        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
          {messages.length} 条
        </span>
      </div>
      <div className="space-y-2">
        {messages.slice(-3).map((message) => (
          <div key={message.id} className="rounded-xl border border-amber-200 bg-white/80 px-3 py-2">
            <div className="mb-1 flex items-center justify-between gap-2 text-[11px] text-amber-700">
              <span className="flex items-center gap-1">
                {message.status === "queued" ? <Loader2 size={12} className="animate-spin" /> : <XCircle size={12} />}
                {message.status === "queued" ? "等待 Agent 当前轮次结束后发送" : "发送失败"}
              </span>
              <span>{new Date(message.createdAt).toLocaleTimeString()}</span>
            </div>
            <div className="line-clamp-2 text-sm text-stone-900">{message.text}</div>
            {message.errorMessage ? <div className="mt-1 line-clamp-2 text-xs text-red-700">{message.errorMessage}</div> : null}
          </div>
        ))}
        {messages.length > 3 ? (
          <div className="text-center text-xs text-amber-700">还有 {messages.length - 3} 条待发送消息</div>
        ) : null}
      </div>
    </aside>
  )
}

function TimelineItemView({
  item,
  pendingInteraction,
  onSubmitUserMessage,
  submitDisabled,
}: {
  item: TimelineItem
  pendingInteraction: PendingInteraction | null
  onSubmitUserMessage: (text: string, interactionSelection?: InteractionSelection) => void
  submitDisabled: boolean
}) {
  if (item.kind === "execution_block") {
    return <ExecutionBlockView block={item.block} />
  }
  return (
    <ChatBubble
      message={item.message}
      pendingInteraction={pendingInteraction}
      onSubmitUserMessage={onSubmitUserMessage}
      submitDisabled={submitDisabled}
    />
  )
}

function ChatBubble({
  message,
  pendingInteraction,
  onSubmitUserMessage,
  submitDisabled,
}: {
  message: ChatMessage
  pendingInteraction: PendingInteraction | null
  onSubmitUserMessage: (text: string, interactionSelection?: InteractionSelection) => void
  submitDisabled: boolean
}) {
  const isUser = message.role === "user"
  const options = !isUser ? message.interactionOptions ?? [] : []
  const isInteractionActive = !!pendingInteraction && pendingInteraction.eventId === message.id
  const buttonsDisabled = !isInteractionActive || submitDisabled
  const selectedOptionId = message.selectedOptionId
  const processedLabel = !isInteractionActive ? (selectedOptionId ? "已选择" : "已自定义回复") : null
  return (
    <div className={`flex px-6 py-3 ${isUser ? "justify-end" : "justify-start"}`}>
      <article
        className={`max-w-[72%] rounded-2xl border p-4 shadow-sm ${
          isUser
            ? "border-indigo-900 bg-gradient-to-br from-indigo-700 to-indigo-800 text-indigo-50"
            : "border-stone-300/80 bg-white/70 text-stone-950"
        }`}
      >
        <div className={`mb-3 flex items-center gap-3 text-xs ${isUser ? "text-indigo-200" : "text-stone-500"}`}>
          <span className={`font-medium ${isUser ? "text-white" : "text-stone-800"}`}>{isUser ? "你" : "Agent"}</span>
          <span>{new Date(message.createdAt).toLocaleTimeString()}</span>
          {message.status === "sending" ? <span>发送中</span> : null}
          {message.status === "accepted" ? <span>已接收</span> : null}
        </div>
        <MarkdownContent text={message.content.text} format={message.content.text_format} inverted={isUser} />
        {options.length > 0 ? (
          <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-stone-200/80 pt-3">
            {options.map((option) => {
              const isSelected = selectedOptionId === option.id
              const className = isInteractionActive
                ? "rounded-lg border border-stone-300 bg-white px-3 py-1.5 text-left text-sm text-stone-900 transition hover:border-stone-900 hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
                : isSelected
                  ? "cursor-not-allowed rounded-lg border border-emerald-500 bg-emerald-50 px-3 py-1.5 text-left text-sm text-emerald-800 shadow-sm"
                  : "cursor-not-allowed rounded-lg border border-dashed border-stone-300 bg-stone-100 px-3 py-1.5 text-left text-sm text-stone-400"
              return (
                <button
                  key={option.id}
                  type="button"
                  disabled={buttonsDisabled}
                  onClick={() => onSubmitUserMessage(option.label, { interactionMessageId: message.id, optionId: option.id })}
                  className={className}
                >
                  <span className="flex items-center gap-1.5 font-medium">
                    {isSelected && !isInteractionActive ? <CheckCircle2 size={14} className="text-emerald-600" /> : null}
                    <span>{option.label}</span>
                  </span>
                  {option.description ? (
                    <span
                      className={`mt-0.5 block text-xs ${
                        isInteractionActive ? "text-stone-500" : isSelected ? "text-emerald-700" : "text-stone-400"
                      }`}
                    >
                      {option.description}
                    </span>
                  ) : null}
                </button>
              )
            })}
            {processedLabel ? (
              <span
                className={`ml-auto text-xs ${selectedOptionId ? "text-emerald-700" : "text-stone-400"}`}
              >
                {processedLabel}
              </span>
            ) : null}
          </div>
        ) : null}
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
                {iteration.llm?.modelAlias ? (
                  <div className="flex justify-end">
                    <div className="truncate text-[11px] text-stone-400">{iteration.llm.modelAlias}</div>
                  </div>
                ) : null}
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
