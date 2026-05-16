import { Virtuoso, type ListRange, type StateSnapshot, type VirtuosoHandle } from "react-virtuoso"
import { ArrowDown, Check, CheckCircle2, Circle, Clock3, Copy, Loader2, X, XCircle } from "lucide-react"
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useShallow } from "zustand/react/shallow"

import { MarkdownContent } from "@/features/chat/components/MarkdownContent"
import type { ChatMessage, InteractionSelection, PendingInteraction, QueuedUserMessage } from "@/features/chat/model/chatTypes"
import { useChatStore } from "@/features/chat/model/chatStore"

const EMPTY_MESSAGES: ChatMessage[] = []
const EMPTY_QUEUED_USER_MESSAGES: QueuedUserMessage[] = []
const BOTTOM_VISIBILITY_THRESHOLD_PX = 96
const COPY_FEEDBACK_DURATION_MS = 1200

type MessageListScrollState = {
  isAtBottom: boolean
  messageCount: number
  snapshot: StateSnapshot | null
  topItemIndex: number | null
}

const messageListScrollStates = new Map<string, MessageListScrollState>()

function patchMessageListScrollState(sceneId: string, patch: Partial<MessageListScrollState>) {
  const existing = messageListScrollStates.get(sceneId)
  messageListScrollStates.set(sceneId, {
    isAtBottom: patch.isAtBottom ?? existing?.isAtBottom ?? true,
    messageCount: patch.messageCount ?? existing?.messageCount ?? 0,
    snapshot: patch.snapshot !== undefined ? patch.snapshot : existing?.snapshot ?? null,
    topItemIndex: patch.topItemIndex !== undefined ? patch.topItemIndex : existing?.topItemIndex ?? null,
  })
}

export const MessageList = memo(function MessageList({
  sceneId,
  onSubmitUserMessage,
  submitDisabled,
}: {
  sceneId: string
  onSubmitUserMessage: (text: string, interactionSelection?: InteractionSelection) => void
  submitDisabled: boolean
}) {
  const { messages, queuedUserMessages, pendingInteraction } = useChatStore(useShallow((state) => {
    const slice = state.scenes[sceneId]
    return {
      messages: slice?.messages ?? EMPTY_MESSAGES,
      queuedUserMessages: slice?.queuedUserMessages ?? EMPTY_QUEUED_USER_MESSAGES,
      pendingInteraction: slice?.pendingInteraction ?? null,
    }
  }))
  const containerRef = useRef<HTMLDivElement>(null)
  const virtuosoRef = useRef<VirtuosoHandle>(null)
  const previousRenderRef = useRef({ sceneId, messageCount: messages.length })
  const [isAtBottom, setIsAtBottom] = useState(true)
  const [viewportHeight, setViewportHeight] = useState(0)
  const [totalListHeight, setTotalListHeight] = useState(0)
  const savedScrollState = messageListScrollStates.get(sceneId)
  const shouldRestorePreviousPosition = savedScrollState?.isAtBottom === false
  const canRestoreSnapshot = shouldRestorePreviousPosition && savedScrollState?.messageCount === messages.length
  const restoreStateFrom = canRestoreSnapshot ? savedScrollState?.snapshot ?? undefined : undefined
  const boundedSavedTopItemIndex = savedScrollState?.topItemIndex !== null && savedScrollState?.topItemIndex !== undefined && messages.length > 0
    ? Math.min(Math.max(savedScrollState.topItemIndex, 0), messages.length - 1)
    : null
  const initialTopMostItemIndex = messages.length === 0 || restoreStateFrom
    ? undefined
    : shouldRestorePreviousPosition && boundedSavedTopItemIndex !== null
      ? { index: boundedSavedTopItemIndex, align: "start" as const, behavior: "auto" as const }
      : { index: messages.length - 1, align: "end" as const, behavior: "auto" as const }
  const previousRender = previousRenderRef.current
  const isSceneSwitchRender = previousRender.sceneId !== sceneId
  const isInitialHydrationRender = previousRender.sceneId === sceneId && previousRender.messageCount === 0 && messages.length > 0
  const hasScrollableMessages = viewportHeight > 0 && totalListHeight > viewportHeight + 1
  const userMessageAnchors = useMemo(() => {
    const maxIndex = Math.max(1, messages.length - 1)
    return messages.flatMap((message, index) => {
      if (message.role !== "user") return []
      const sentAt = new Date(message.createdAt).toLocaleTimeString()
      const textPreview = message.content.text.trim().replace(/\s+/g, " ").slice(0, 80)
      return [{
        id: message.id,
        index,
        positionPercent: (index / maxIndex) * 100,
        title: textPreview ? `跳转到 ${sentAt} 发送的消息：${textPreview}` : `跳转到 ${sentAt} 发送的消息`,
      }]
    })
  }, [messages])
  const scrollToIndex = (index: number, align: "center" | "end" = "center") => {
    virtuosoRef.current?.scrollToIndex({ index, align, behavior: "smooth" })
  }
  const scrollToBottom = () => {
    if (messages.length === 0) return
    scrollToIndex(messages.length - 1, "end")
  }
  const followOutput = useCallback((atBottom: boolean) => {
    if (isSceneSwitchRender) return false
    if (isInitialHydrationRender) return atBottom ? "auto" : false
    return atBottom ? "smooth" : false
  }, [isInitialHydrationRender, isSceneSwitchRender])
  const handleAtBottomStateChange = useCallback((atBottom: boolean) => {
    setIsAtBottom(atBottom)
    patchMessageListScrollState(sceneId, {
      isAtBottom: atBottom,
      messageCount: messages.length,
    })
  }, [messages.length, sceneId])
  const handleRangeChanged = useCallback((range: ListRange) => {
    patchMessageListScrollState(sceneId, {
      isAtBottom,
      messageCount: messages.length,
      topItemIndex: range.startIndex,
    })
  }, [isAtBottom, messages.length, sceneId])
  const handleIsScrolling = useCallback((scrolling: boolean) => {
    if (scrolling || messages.length === 0) return
    virtuosoRef.current?.getState((snapshot) => {
      patchMessageListScrollState(sceneId, {
        isAtBottom,
        messageCount: messages.length,
        snapshot,
      })
    })
  }, [isAtBottom, messages.length, sceneId])

  useEffect(() => {
    const element = containerRef.current
    if (!element) return
    const updateViewportHeight = () => setViewportHeight(element.clientHeight)
    updateViewportHeight()
    const resizeObserver = new ResizeObserver(updateViewportHeight)
    resizeObserver.observe(element)
    return () => resizeObserver.disconnect()
  }, [])

  useLayoutEffect(() => {
    setIsAtBottom(messageListScrollStates.get(sceneId)?.isAtBottom ?? true)
  }, [sceneId])

  useEffect(() => {
    if (messages.length === 0) {
      messageListScrollStates.delete(sceneId)
      return
    }
    patchMessageListScrollState(sceneId, {
      isAtBottom,
      messageCount: messages.length,
    })
  }, [isAtBottom, messages.length, sceneId])

  useEffect(() => {
    previousRenderRef.current = { sceneId, messageCount: messages.length }
  }, [messages.length, sceneId])

  return (
    <div ref={containerRef} className="relative min-h-0 flex-1 overflow-hidden">
      <Virtuoso
        key={sceneId}
        ref={virtuosoRef}
        data={messages}
        restoreStateFrom={restoreStateFrom}
        initialTopMostItemIndex={initialTopMostItemIndex}
        followOutput={followOutput}
        computeItemKey={(_, message) => message.id}
        atBottomThreshold={BOTTOM_VISIBILITY_THRESHOLD_PX}
        atBottomStateChange={handleAtBottomStateChange}
        rangeChanged={handleRangeChanged}
        isScrolling={handleIsScrolling}
        totalListHeightChanged={setTotalListHeight}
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
        itemContent={(_, message) => (
          <MessageItemView
            message={message}
            pendingInteraction={pendingInteraction}
            onSubmitUserMessage={onSubmitUserMessage}
            submitDisabled={submitDisabled}
          />
        )}
      />
      {hasScrollableMessages && userMessageAnchors.length > 0 ? (
        <div className="pointer-events-none absolute bottom-5 right-2.5 top-5 z-10 w-4">
          {userMessageAnchors.map((anchor) => (
            <button
              key={anchor.id}
              type="button"
              onClick={() => scrollToIndex(anchor.index)}
              title={anchor.title}
              aria-label={anchor.title}
              className="group pointer-events-auto absolute right-0 flex size-4 -translate-y-1/2 items-center justify-center rounded-full transition focus:outline-none"
              style={{ top: `${anchor.positionPercent}%` }}
            >
              <span className="size-1.5 rounded-full bg-indigo-500/55 transition group-hover:bg-indigo-600 group-focus:bg-indigo-600 group-active:bg-indigo-700" />
            </button>
          ))}
        </div>
      ) : null}
      {!isAtBottom && messages.length > 0 ? (
        <button
          type="button"
          onClick={scrollToBottom}
          className="absolute bottom-5 left-1/2 z-20 inline-flex size-10 -translate-x-1/2 items-center justify-center rounded-full border border-stone-300 bg-white/90 text-stone-700 shadow-lg backdrop-blur transition hover:-translate-y-0.5 hover:border-stone-400 hover:bg-white hover:text-stone-950 focus:outline-none focus:ring-2 focus:ring-stone-500"
          title="快速滑到最底部"
          aria-label="快速滑到最底部"
        >
          <ArrowDown size={18} />
        </button>
      ) : null}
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

function MessageItemView({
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
  if (isExecutionProcessMessage(message)) {
    return <ExecutionProcessBubble message={message} />
  }
  if (message.content.metadata?.bubble_kind === "tool_call") {
    return <ToolCallBubble message={message} />
  }
  return (
    <ChatBubble
      message={message}
      pendingInteraction={pendingInteraction}
      onSubmitUserMessage={onSubmitUserMessage}
      submitDisabled={submitDisabled}
    />
  )
}

type ExecutionProcessLlmView = {
  id: string
  status: "waiting" | "thinking" | "completed" | "failed"
  label: string
  modelAlias?: string
  durationMs?: number
  errorMessage?: string
}

type ExecutionProcessToolView = {
  toolCallId: string
  toolName: string
  title: string
  status: "running" | "completed" | "failed"
  durationMs?: number
  errorMessage?: string
}

type ExecutionProcessIterationView = {
  id: string
  index: number
  llm?: ExecutionProcessLlmView
  tools: ExecutionProcessToolView[]
}

function isExecutionProcessMessage(message: ChatMessage): boolean {
  return message.content.metadata?.bubble_kind === "execution_process"
}

function ExecutionProcessBubble({ message }: { message: ChatMessage }) {
  const iterations = parseExecutionProcessIterations(message.content.metadata ?? {})
  return (
    <div className="flex justify-start px-6 py-3">
      <div className="flex w-full min-w-0 flex-col items-stretch">
        <div className="mb-1.5 flex items-center gap-2 text-xs text-stone-500">
          <span className="font-medium text-stone-800">Agent</span>
          <span>{new Date(message.createdAt).toLocaleTimeString()}</span>
        </div>
        <article className="min-w-0 rounded-2xl border border-stone-300/80 bg-white/70 p-4 text-stone-950 shadow-sm">
          <div className="space-y-3">
            {iterations.length > 0 ? iterations.map((iteration) => (
              <section key={iteration.id} className="space-y-2">
                {iteration.llm ? (
                  <div className="flex min-w-0 items-center gap-2 text-sm font-medium text-stone-800">
                    {iteration.llm.status === "waiting" || iteration.llm.status === "thinking" ? <Loader2 size={14} className="shrink-0 animate-spin text-stone-500" /> : null}
                    {iteration.llm.status === "completed" ? <CheckCircle2 size={14} className="shrink-0 text-emerald-600" /> : null}
                    {iteration.llm.status === "failed" ? <XCircle size={14} className="shrink-0 text-red-600" /> : null}
                    {iteration.llm.modelAlias ? (
                      <>
                        <span className="shrink-0 truncate text-[11px] font-normal text-stone-400">{iteration.llm.modelAlias}</span>
                        <span className="text-xs font-normal text-stone-400">·</span>
                      </>
                    ) : null}
                    <span>{iteration.llm.label}</span>
                    {iteration.llm.durationMs !== undefined ? <span className="text-xs font-normal text-stone-500">{formatThinkingDuration(iteration.llm.durationMs)}</span> : null}
                  </div>
                ) : null}
                {iteration.llm?.errorMessage ? <div className="text-xs text-red-600">{iteration.llm.errorMessage}</div> : null}
                {iteration.tools.length > 0 ? (
                  <div className="space-y-1 pl-6">
                    {iteration.tools.map((tool) => (
                      <div key={tool.toolCallId} className="flex min-w-0 items-center justify-between gap-3 rounded-lg bg-stone-50/80 px-3 py-2 text-sm">
                        <div className="flex min-w-0 items-center gap-2">
                          {tool.status === "running" ? <Circle size={10} className="shrink-0 text-amber-500" /> : null}
                          {tool.status === "completed" ? <Check size={12} className="shrink-0 text-stone-400" /> : null}
                          {tool.status === "failed" ? <X size={12} className="shrink-0 text-red-500" /> : null}
                          <div className="min-w-0">
                            <div className="truncate font-mono text-[13px] text-stone-900">{tool.toolName}</div>
                            {tool.title !== tool.toolName ? <div className="truncate text-xs text-stone-500">{tool.title}</div> : null}
                            {tool.errorMessage ? <div className="truncate text-xs text-red-600">{tool.errorMessage}</div> : null}
                          </div>
                        </div>
                        <div className="shrink-0 text-xs text-stone-500">{toolDurationLabel(tool)}</div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            )) : (
              <div className="text-sm text-stone-600">{message.content.text}</div>
            )}
          </div>
        </article>
      </div>
    </div>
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
  const [copySucceeded, setCopySucceeded] = useState(false)
  const copyFeedbackTimeoutRef = useRef<number | null>(null)
  useEffect(() => {
    return () => {
      if (copyFeedbackTimeoutRef.current !== null) {
        window.clearTimeout(copyFeedbackTimeoutRef.current)
      }
    }
  }, [])
  const handleCopyMessage = () => {
    void writeClipboardText(message.content.text)
      .then(() => {
        setCopySucceeded(true)
        if (copyFeedbackTimeoutRef.current !== null) {
          window.clearTimeout(copyFeedbackTimeoutRef.current)
        }
        copyFeedbackTimeoutRef.current = window.setTimeout(() => {
          setCopySucceeded(false)
          copyFeedbackTimeoutRef.current = null
        }, COPY_FEEDBACK_DURATION_MS)
      })
      .catch((error) => {
        console.warn("[chat] copy message failed:", error)
      })
  }
  const bubbleContainerClassName = isUser
    ? "flex max-w-[72%] min-w-0 flex-col items-end"
    : "flex w-full min-w-0 flex-col items-stretch"
  const bubbleClassName = `min-w-0 rounded-2xl border p-4 shadow-sm ${!isUser ? "w-full " : ""}${
    isUser
      ? "border-indigo-900 bg-gradient-to-br from-indigo-700 to-indigo-800 text-indigo-50"
      : "border-stone-300/80 bg-white/70 text-stone-950"
  }`
  return (
    <div className={`flex px-6 py-3 ${isUser ? "justify-end" : "justify-start"}`}>
      <div className={bubbleContainerClassName}>
        <div className="mb-1.5 flex items-center gap-2 text-xs text-stone-500">
          {!isUser ? <span className="font-medium text-stone-800">Agent</span> : null}
          <span>{new Date(message.createdAt).toLocaleTimeString()}</span>
          {message.status === "sending" ? <span>发送中</span> : null}
          {message.status === "accepted" ? <span>已接收</span> : null}
          <button
            type="button"
            onClick={handleCopyMessage}
            className={`inline-flex size-6 items-center justify-center rounded-md transition focus:outline-none focus:ring-2 ${
              copySucceeded
                ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100 hover:text-emerald-800 focus:ring-emerald-400"
                : "text-stone-500 hover:bg-stone-200/70 hover:text-stone-900 focus:ring-stone-400"
            }`}
            title={copySucceeded ? "已复制" : "复制消息内容"}
            aria-label={copySucceeded ? "已复制消息内容" : "复制消息内容"}
          >
            {copySucceeded ? <Check size={13} /> : <Copy size={13} />}
          </button>
        </div>
        <article className={bubbleClassName}>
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
    </div>
  )
}

function ToolCallBubble({ message }: { message: ChatMessage }) {
  const metadata = message.content.metadata ?? {}
  const toolName = textMetadata(metadata.tool_name) ?? textMetadata(metadata.title) ?? message.content.text
  const title = textMetadata(metadata.title) ?? toolName
  const status = textMetadata(metadata.tool_status) ?? message.status
  const durationMs = numberMetadata(metadata.duration_ms)
  const errorMessage = textMetadata(metadata.error_message)
  const statusLabel = status === "running"
    ? "运行中"
    : status === "completed"
      ? durationMs !== undefined
        ? formatDuration(durationMs)
        : "完成"
      : status === "failed"
        ? "失败"
        : status
  return (
    <div className="flex justify-start px-6 py-3">
      <div className="flex w-full min-w-0 flex-col items-stretch">
        <div className="mb-1.5 flex items-center gap-2 text-xs text-stone-500">
          <span className="font-medium text-stone-800">Tool</span>
          <span>{new Date(message.createdAt).toLocaleTimeString()}</span>
        </div>
        <article className="min-w-0 rounded-2xl border border-stone-300/80 bg-white/70 p-4 text-stone-950 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              {status === "running" ? <Circle size={10} className="shrink-0 text-amber-500" /> : null}
              {status === "completed" ? <Check size={12} className="shrink-0 text-stone-400" /> : null}
              {status === "failed" ? <X size={12} className="shrink-0 text-red-500" /> : null}
              <div className="min-w-0">
                <div className="truncate font-mono text-[13px] text-stone-900">{toolName}</div>
                {title !== toolName ? <div className="truncate text-xs text-stone-500">{title}</div> : null}
                {errorMessage ? <div className="truncate text-xs text-red-600">{errorMessage}</div> : null}
              </div>
            </div>
            <div className="shrink-0 text-xs text-stone-500">{statusLabel}</div>
          </div>
        </article>
      </div>
    </div>
  )
}

function textMetadata(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null
}

function numberMetadata(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function recordMetadata(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null
}

function parseExecutionProcessIterations(metadata: Record<string, unknown>): ExecutionProcessIterationView[] {
  const rawIterations = Array.isArray(metadata.iterations) ? metadata.iterations : []
  return rawIterations.flatMap((rawIteration, index) => {
    const iteration = recordMetadata(rawIteration)
    if (!iteration) return []
    const llm = parseExecutionProcessLlm(iteration.llm)
    const tools = Array.isArray(iteration.tools)
      ? iteration.tools.flatMap((tool) => parseExecutionProcessTool(tool))
      : []
    if (!llm && tools.length === 0) return []
    return [{
      id: textMetadata(iteration.id) ?? `iteration-${index + 1}`,
      index: numberMetadata(iteration.index) ?? index + 1,
      ...(llm ? { llm } : {}),
      tools,
    }]
  })
}

function parseExecutionProcessLlm(value: unknown): ExecutionProcessLlmView | undefined {
  const llm = recordMetadata(value)
  if (!llm) return undefined
  const id = textMetadata(llm.id) ?? textMetadata(llm.communication_message_id)
  if (!id) return undefined
  const status = llm.status === "failed"
    ? "failed"
    : llm.status === "completed"
      ? "completed"
      : llm.status === "thinking"
        ? "thinking"
        : "waiting"
  return {
    id,
    status,
    label: textMetadata(llm.label) ?? (
      status === "failed"
        ? "LLM 请求失败"
        : status === "completed"
          ? "思考完成"
          : status === "thinking"
            ? "思考中..."
            : "等待 LLM 回复..."
    ),
    modelAlias: textMetadata(llm.model_alias) ?? undefined,
    durationMs: numberMetadata(llm.duration_ms),
    errorMessage: textMetadata(llm.error_message) ?? undefined,
  }
}

function parseExecutionProcessTool(value: unknown): ExecutionProcessToolView[] {
  const tool = recordMetadata(value)
  if (!tool) return []
  const toolCallId = textMetadata(tool.tool_call_id)
  const toolName = textMetadata(tool.tool_name)
  if (!toolCallId || !toolName) return []
  const status = tool.status === "failed" ? "failed" : tool.status === "completed" ? "completed" : "running"
  return [{
    toolCallId,
    toolName,
    title: textMetadata(tool.title) ?? toolName,
    status,
    durationMs: numberMetadata(tool.duration_ms),
    errorMessage: textMetadata(tool.error_message) ?? undefined,
  }]
}

function toolDurationLabel(tool: ExecutionProcessToolView): string {
  if (tool.status === "running") return "运行中"
  if (tool.status === "failed") return "失败"
  return tool.durationMs !== undefined ? formatDuration(tool.durationMs) : "完成"
}

function formatThinkingDuration(durationMs: number) {
  return `${Math.max(0, Math.round(durationMs / 1000))}s`
}

function formatDuration(durationMs: number) {
  if (durationMs >= 1000) {
    const seconds = durationMs / 1000
    return `${seconds.toFixed(seconds >= 10 ? 0 : 1)}s`
  }
  return `${durationMs}ms`
}

async function writeClipboardText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }
  const textarea = document.createElement("textarea")
  textarea.value = text
  textarea.style.position = "fixed"
  textarea.style.left = "-9999px"
  textarea.style.opacity = "0"
  document.body.appendChild(textarea)
  textarea.select()
  const copied = document.execCommand("copy")
  textarea.remove()
  if (!copied) throw new Error("document.execCommand copy failed")
}
