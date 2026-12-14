import {
  AlertTriangle,
  ArrowDown,
  AtSign,
  Copy,
  Crosshair,
  Filter,
  History,
  Loader2,
  Pause,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react"
import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type RefObject,
} from "react"
import { Virtuoso, type VirtuosoHandle } from "react-virtuoso"

import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  buildInteractionKey,
  filterMessagesByInstance,
  filterSystemErrorsByInstance,
  getInstanceActionAvailability,
  type InstanceAction,
  instanceDisplayName,
  mergeTimelineItemsOrdered,
  partitionDispatchesForUi,
  resolveNextTimelineFirstItemIndex,
  type TimelineRenderItem,
} from "../model/laspHubRules"
import type {
  HubAttachmentRef,
  HubComposerDraftRestore,
  HubGroupMessage,
  HubInteractionAnswerPayload,
  HubPendingDispatch,
  InteractionSubmissionState,
  ManagedLaspInstance,
  RegisteredLaspClient,
} from "../model/laspHubTypes"
import type { HubSystemErrorNotice } from "../model/laspHubTypes"
import { ComposerBar } from "./ComposerBar"
import { MessageBubbleCard } from "./MessageBubbleCard"
import { OutboundDispatchList } from "./OutboundDispatchList"
import { RoutingClarificationCard } from "./RoutingClarificationCard"
import { WaitingDispatchQueue } from "./WaitingDispatchQueue"

const VIRTUOSO_BOTTOM_THRESHOLD_PX = 96
const VIRTUOSO_INCREASE_VIEWPORT_BY = { top: 400, bottom: 600 }

type GroupChatTimelineProps = {
  mobile: boolean
  sheetVisible: boolean
  timelineRef: RefObject<HTMLDivElement>
  textareaRef: RefObject<HTMLTextAreaElement>
  busyInstanceIds: ReadonlySet<string>
  messages: HubGroupMessage[]
  isViewingHistory: boolean
  hasNewerUnloadedMessages: boolean
  unseenNewerMessageCount: number
  firstItemIndex: number
  hasMoreMessages: boolean
  loadingOlderMessages: boolean
  olderMessagesError: string | null
  dispatches: HubPendingDispatch[]
  systemErrors: HubSystemErrorNotice[]
  interactionSubmissions: Record<string, InteractionSubmissionState>
  busyDispatchIds: string[]
  draftRestore: (HubComposerDraftRestore & { nonce: number }) | null
  clients: RegisteredLaspClient[]
  instances: ManagedLaspInstance[]
  policies: Array<{ policy_group_id: string; name?: string | null }>
  routerPolicyGroupId: string
  filterInstanceId: string | null
  pinnedTargetInstanceId: string | null
  maxAttachments: number
  maxAttachmentTotalBytes: number
  sending: boolean
  onSelectFilter: (instanceId: string | null) => void
  onViewingHistoryChange: (viewing: boolean) => void
  onJumpToLatest: () => void | Promise<void>
  onLoadOlderMessages: () => void
  onPinTarget: (instanceId: string | null) => void
  onLocateTreeInstance: (instanceId: string) => void
  onSelectRouterPolicy: (policyGroupId: string) => void
  onUploadAttachment: (body: {
    kind: "image" | "pdf"
    name: string
    mime_type?: string | null
    base64_content: string
  }) => Promise<HubAttachmentRef>
  onInstanceAction: (action: InstanceAction, id: string) => void
  onUpdateInteractionDraft: (key: string, answers: HubInteractionAnswerPayload[]) => void
  onRespondInteraction: (payload: {
    instanceId: string
    epoch: number
    interactionId: string
    action: "submit" | "skip"
    answers: HubInteractionAnswerPayload[]
    reuseRequestId?: string | null
  }) => void
  onSendMessage: (payload: {
    content: string
    routerInstruction?: string | null
    targetInstanceId: string | null
    attachmentIds: string[]
  }) => Promise<void>
  onRetryDispatch: (dispatchId: string) => void
  onClarifyDispatch: (
    dispatchId: string,
    payload: {
      clarification_id?: string | null
      action: "select_instance" | "create_instance" | "approve_tool" | "reject_tool"
      target_instance_id?: string | null
      client_id?: string | null
      agent_id?: string | null
      workspace_path?: string | null
      nickname?: string | null
      rejection_reason?: string | null
    },
  ) => Promise<void>
  onCancelDispatch: (dispatchId: string) => void
  onReeditDispatch: (dispatchId: string) => void
  onConsumeDraftRestore: () => void
}

type TimelineVirtuosoContext = {
  filterInstanceId: string | null
  hasMoreMessages: boolean
  loadingOlderMessages: boolean
  olderMessagesError: string | null
  hasItems: boolean
  showEmptyPlaceholder: boolean
  clarifyingDispatches: HubPendingDispatch[]
  clients: RegisteredLaspClient[]
  instances: ManagedLaspInstance[]
  busyDispatchIds: string[]
  onLoadOlderMessages: () => void
  onClarifyDispatch: GroupChatTimelineProps["onClarifyDispatch"]
  onReeditDispatch: (dispatchId: string) => void
  onCancelDispatch: (dispatchId: string) => void
}

const TimelineHeader = memo(function TimelineHeader({
  context,
}: {
  context?: TimelineVirtuosoContext
}) {
  if (!context) return null
  if (context.filterInstanceId !== null) {
    return <div className="h-6" />
  }
  return (
    <div className="mx-auto w-full max-w-[820px] px-6 pb-4 pt-6">
      {context.olderMessagesError ? (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={context.onLoadOlderMessages}
            className="inline-flex items-center gap-1.5 rounded-full border border-app-danger-border bg-app-danger-surface px-3 py-1 text-[11.5px] text-app-danger transition hover:opacity-90"
          >
            <span>加载更早消息失败：{context.olderMessagesError}，点击重试</span>
          </button>
        </div>
      ) : context.loadingOlderMessages ? (
        <div className="flex justify-center py-1 text-[11.5px] text-app-muted">
          <span className="inline-flex items-center gap-1.5">
            <Loader2 size={12.5} className="animate-spin" />
            <span>正在加载更早历史消息…</span>
          </span>
        </div>
      ) : context.hasMoreMessages ? (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={context.onLoadOlderMessages}
            className="inline-flex items-center gap-1.5 rounded-full border border-app-border bg-app-surface px-3 py-1 text-[11.5px] font-medium text-app-secondary shadow-card-soft transition hover:border-app-border-strong hover:text-app-primary"
          >
            <History size={12.5} />
            <span>加载更早历史消息</span>
          </button>
        </div>
      ) : context.hasItems ? (
        <div className="flex justify-center py-0.5 text-[11px] text-app-subtle">
          已显示全部历史消息
        </div>
      ) : null}
    </div>
  )
})

const TimelineFooter = memo(function TimelineFooter({
  context,
}: {
  context?: TimelineVirtuosoContext
}) {
  if (!context) return null
  if (context.clarifyingDispatches.length === 0) {
    return <div className="h-2" />
  }
  return (
    <div className="mx-auto flex w-full max-w-[820px] flex-col space-y-5 px-6 pb-6">
      {context.clarifyingDispatches.map((dispatch) => (
        <RoutingClarificationCard
          key={dispatch.dispatch_id}
          dispatch={dispatch}
          clients={context.clients}
          instances={context.instances}
          busy={context.busyDispatchIds.includes(dispatch.dispatch_id)}
          onClarify={context.onClarifyDispatch}
          onReedit={context.onReeditDispatch}
          onCancel={context.onCancelDispatch}
        />
      ))}
    </div>
  )
})

const TimelineEmptyPlaceholder = memo(function TimelineEmptyPlaceholder({
  context,
}: {
  context?: TimelineVirtuosoContext
}) {
  if (!context || !context.showEmptyPlaceholder) return null
  return (
    <div className="mx-auto flex min-h-[240px] w-full max-w-[820px] flex-col items-center justify-center px-6 text-center text-xs text-app-muted">
      <p className="font-medium text-app-secondary">
        {context.filterInstanceId ? "该受管会话暂无可展示消息" : "直接描述需求，全局路由管家将自动调度会话"}
      </p>
      <p className="mt-1.5 max-w-md leading-relaxed text-app-subtle">
        发送任务后管家会自动绑定目标并由程序投递；在下方输入最开头键入 <span className="font-mono">@</span> 或 <span className="font-mono">/</span> 可直发指定已有会话。
      </p>
    </div>
  )
})

function computeTimelineItemKey(_index: number, item: TimelineRenderItem): string {
  return item.kind === "message" ? item.message.entry_id : item.error.error_id
}

export function GroupChatTimeline({
  mobile,
  sheetVisible,
  timelineRef,
  textareaRef,
  busyInstanceIds,
  messages,
  isViewingHistory,
  hasNewerUnloadedMessages,
  unseenNewerMessageCount,
  firstItemIndex,
  hasMoreMessages,
  loadingOlderMessages,
  olderMessagesError,
  dispatches,
  systemErrors,
  interactionSubmissions,
  busyDispatchIds,
  draftRestore,
  clients,
  instances,
  policies,
  routerPolicyGroupId,
  filterInstanceId,
  pinnedTargetInstanceId,
  maxAttachments,
  maxAttachmentTotalBytes,
  sending,
  onSelectFilter,
  onViewingHistoryChange,
  onJumpToLatest,
  onLoadOlderMessages,
  onPinTarget,
  onLocateTreeInstance,
  onSelectRouterPolicy,
  onUploadAttachment,
  onInstanceAction,
  onUpdateInteractionDraft,
  onRespondInteraction,
  onSendMessage,
  onRetryDispatch,
  onClarifyDispatch,
  onCancelDispatch,
  onReeditDispatch,
  onConsumeDraftRestore,
}: GroupChatTimelineProps) {
  const virtuosoRef = useRef<VirtuosoHandle | null>(null)
  const firstItemIndexRef = useRef(firstItemIndex)
  const prevItemsRef = useRef<TimelineRenderItem[]>([])
  const prevFilterRef = useRef<string | null>(filterInstanceId)
  const pendingScrollBottomRef = useRef(false)
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    message: HubGroupMessage
  } | null>(null)

  const visibleMessages = useMemo(
    () =>
      filterMessagesByInstance(messages, filterInstanceId).filter(
        (m) => m.role !== "router" && m.role !== "system",
      ),
    [messages, filterInstanceId],
  )

  const visibleSystemErrors = useMemo(
    () => filterSystemErrorsByInstance(systemErrors, filterInstanceId),
    [systemErrors, filterInstanceId],
  )

  const timelineItems = useMemo<TimelineRenderItem[]>(
    () => mergeTimelineItemsOrdered(visibleMessages, visibleSystemErrors),
    [visibleMessages, visibleSystemErrors],
  )

  const filterChanged = prevFilterRef.current !== filterInstanceId
  const effectiveFirstItemIndex = resolveNextTimelineFirstItemIndex(
    firstItemIndexRef.current,
    prevItemsRef.current,
    timelineItems,
    filterChanged,
    firstItemIndex,
  )

  useLayoutEffect(() => {
    firstItemIndexRef.current = effectiveFirstItemIndex
    prevItemsRef.current = timelineItems
    prevFilterRef.current = filterInstanceId
  }, [effectiveFirstItemIndex, filterInstanceId, timelineItems])

  const {
    clarifying: clarifyingDispatches,
    outbound: outboundDispatches,
    waiting: waitingDispatches,
  } = useMemo(
    () => partitionDispatchesForUi(dispatches, filterInstanceId),
    [dispatches, filterInstanceId],
  )

  const instanceById = useMemo(
    () => new Map(instances.map((inst) => [inst.instance_id, inst])),
    [instances],
  )

  const clientById = useMemo(
    () => new Map(clients.map((cli) => [cli.client_id, cli])),
    [clients],
  )

  const filteredInstance = useMemo(
    () => (filterInstanceId ? instanceById.get(filterInstanceId) ?? null : null),
    [filterInstanceId, instanceById],
  )

  const virtuosoComponents = useMemo(
    () => ({
      Header: TimelineHeader,
      Footer: TimelineFooter,
      EmptyPlaceholder: TimelineEmptyPlaceholder,
    }),
    [],
  )

  const showEmptyPlaceholder =
    timelineItems.length === 0
    && clarifyingDispatches.length === 0
    && outboundDispatches.length === 0
    && waitingDispatches.length === 0

  const virtuosoContext = useMemo<TimelineVirtuosoContext>(
    () => ({
      filterInstanceId,
      hasMoreMessages,
      loadingOlderMessages,
      olderMessagesError,
      hasItems: timelineItems.length > 0,
      showEmptyPlaceholder,
      clarifyingDispatches,
      clients,
      instances,
      busyDispatchIds,
      onLoadOlderMessages,
      onClarifyDispatch,
      onReeditDispatch,
      onCancelDispatch,
    }),
    [
      filterInstanceId,
      hasMoreMessages,
      loadingOlderMessages,
      olderMessagesError,
      timelineItems.length,
      showEmptyPlaceholder,
      clarifyingDispatches,
      clients,
      instances,
      busyDispatchIds,
      onLoadOlderMessages,
      onClarifyDispatch,
      onReeditDispatch,
      onCancelDispatch,
    ],
  )

  const handleStartReached = useCallback(() => {
    if (
      filterInstanceId === null
      && !sheetVisible
      && hasMoreMessages
      && !loadingOlderMessages
      && !olderMessagesError
    ) {
      onLoadOlderMessages()
    }
  }, [
    filterInstanceId,
    sheetVisible,
    hasMoreMessages,
    loadingOlderMessages,
    olderMessagesError,
    onLoadOlderMessages,
  ])

  const handleAtBottomStateChange = useCallback(
    (atBottom: boolean) => {
      onViewingHistoryChange(!atBottom)
    },
    [onViewingHistoryChange],
  )

  const followOutput = useCallback(
    (isAtBottom: boolean) => {
      if (!isViewingHistory && !hasNewerUnloadedMessages && isAtBottom) {
        return "auto" as const
      }
      return false as const
    },
    [hasNewerUnloadedMessages, isViewingHistory],
  )

  const scrollTimelineToTail = useCallback((count: number) => {
    if (count <= 0) return
    virtuosoRef.current?.scrollToIndex({
      index: count - 1,
      align: "end",
      behavior: "auto",
    })
  }, [])

  useLayoutEffect(() => {
    if (pendingScrollBottomRef.current && timelineItems.length > 0) {
      pendingScrollBottomRef.current = false
      scrollTimelineToTail(timelineItems.length)
    }
  }, [scrollTimelineToTail, timelineItems.length])

  async function handleJumpToLatestClick() {
    pendingScrollBottomRef.current = true
    await onJumpToLatest()
    scrollTimelineToTail(timelineItems.length)
  }

  async function handleComposerSubmit(payload: {
    content: string
    routerInstruction?: string | null
    targetInstanceId: string | null
    attachmentIds: string[]
  }) {
    pendingScrollBottomRef.current = true
    if (hasNewerUnloadedMessages) {
      await onJumpToLatest()
    }
    await onSendMessage(payload)
    scrollTimelineToTail(timelineItems.length)
  }

  useEffect(() => {
    if (!contextMenu) return
    const dismiss = () => setContextMenu(null)
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === "Escape") setContextMenu(null)
    }
    window.addEventListener("click", dismiss)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("click", dismiss)
      window.removeEventListener("keydown", onKey)
    }
  }, [contextMenu])

  const handleOpenContextMenu = useCallback((event: MouseEvent, message: HubGroupMessage) => {
    const x = Math.min(event.clientX, window.innerWidth - 210)
    const y = Math.min(event.clientY, window.innerHeight - 280)
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y), message })
  }, [])

  const renderTimelineItem = useCallback(
    (_index: number, entry: TimelineRenderItem) => {
      if (entry.kind === "error") {
        const err = entry.error
        const ts = err.created_at
          ? new Date(err.created_at).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
            })
          : ""
        return (
          <div className="mx-auto w-full max-w-[820px] px-6 pb-5">
            <div className="flex w-full items-start gap-3">
              <div className="mt-0.5 flex size-[30px] shrink-0 items-center justify-center rounded-[9px] border border-app-danger-border bg-app-danger-surface text-app-danger">
                <AlertTriangle size={14} />
              </div>
              <div className="max-w-[78%] rounded-2xl border border-app-danger-border bg-app-danger-surface px-4 py-2.5 shadow-card-soft">
                <div className="mb-1 flex flex-wrap items-center gap-1.5 text-[11.5px] font-semibold text-app-danger">
                  <span>
                    系统错误 · {err.stage === "send" ? "发送失败" : "路由判断失败"} ({err.error_code})
                  </span>
                  {err.target_label && (
                    <>
                      <span>·</span>
                      <span>{err.target_label}</span>
                    </>
                  )}
                  {ts && (
                    <>
                      <span>·</span>
                      <span className="tabular-nums">{ts}</span>
                    </>
                  )}
                </div>
                <div className="whitespace-pre-wrap break-words text-[12.5px] leading-relaxed text-app-danger">
                  {err.message}
                </div>
              </div>
            </div>
          </div>
        )
      }

      const msgInstanceId = entry.message.instance_id ?? entry.message.target_instance_id ?? null
      const matchedInstance = msgInstanceId ? (instanceById.get(msgInstanceId) ?? null) : null
      const msgClientId = entry.message.client_id ?? matchedInstance?.client_id ?? null
      const matchedClient = msgClientId ? (clientById.get(msgClientId) ?? null) : null
      const interactionKey =
        msgInstanceId && entry.message.interaction_id
          ? buildInteractionKey(
              msgInstanceId,
              entry.message.epoch ?? matchedInstance?.active_epoch,
              entry.message.interaction_id,
            )
          : ""
      return (
        <div className="mx-auto w-full max-w-[820px] px-6 pb-5">
          <MessageBubbleCard
            message={entry.message}
            instance={matchedInstance}
            client={matchedClient}
            interactionSubmission={
              interactionKey ? interactionSubmissions[interactionKey] : undefined
            }
            onOpenContextMenu={handleOpenContextMenu}
            onUpdateInteractionDraft={onUpdateInteractionDraft}
            onRespondInteraction={onRespondInteraction}
          />
        </div>
      )
    },
    [
      clientById,
      handleOpenContextMenu,
      instanceById,
      interactionSubmissions,
      onRespondInteraction,
      onUpdateInteractionDraft,
    ],
  )

  const showJumpToLatest =
    hasNewerUnloadedMessages
    || (isViewingHistory && timelineItems.length > 0)

  const menuTarget = contextMenu && instances.find((item) => item.instance_id === contextMenu.message.instance_id)
  const menuActions = menuTarget && !busyInstanceIds.has(menuTarget.instance_id)
    ? getInstanceActionAvailability(clients.find((client) => client.client_id === menuTarget.client_id), menuTarget)
    : null

  return (
    <div ref={timelineRef} tabIndex={-1} aria-label="群聊消息" role="region" className="flex min-h-0 min-w-0 flex-1 flex-col bg-app-bg outline-none">
      {/* 默认隐藏顶部条；仅「仅看某实例」筛选激活时展示紧凑恢复栏 */}
      {filterInstanceId && (
        <div className={cn("flex shrink-0 items-center justify-between border-b border-app-border/70 bg-app-shell/80 text-xs", mobile ? "px-3" : "px-6 py-2")}>
          <div className="mx-auto flex w-full max-w-[820px] items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-1.5 text-app-secondary">
              <Filter size={12} className="shrink-0 text-app-accent" />
              <span className="truncate">
                当前仅看：
                <strong className="font-medium text-app-primary">
                  {filteredInstance ? instanceDisplayName(filteredInstance) : filterInstanceId}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectFilter(null)}
              className={cn("inline-flex shrink-0 items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-app-accent transition hover:bg-app-selected/60", mobile && "h-11")}
            >
              <X size={11} />
              <span>恢复全部群聊</span>
            </button>
          </div>
        </div>
      )}

      {/* 居中群聊时间线（虚拟化渲染；只展示正式送达消息与非持久化内存系统错误，零管家过程气泡） */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <Virtuoso<TimelineRenderItem, TimelineVirtuosoContext>
          key={filterInstanceId ?? "__global__"}
          ref={virtuosoRef}
          data={timelineItems}
          context={virtuosoContext}
          firstItemIndex={effectiveFirstItemIndex}
          initialTopMostItemIndex={Math.max(0, timelineItems.length - 1)}
          computeItemKey={computeTimelineItemKey}
          startReached={handleStartReached}
          atBottomThreshold={VIRTUOSO_BOTTOM_THRESHOLD_PX}
          atBottomStateChange={handleAtBottomStateChange}
          followOutput={followOutput}
          increaseViewportBy={VIRTUOSO_INCREASE_VIEWPORT_BY}
          components={virtuosoComponents}
          itemContent={renderTimelineItem}
          className="min-h-0 flex-1 overflow-y-auto"
        />

        {showJumpToLatest && (
          <div className="pointer-events-none absolute bottom-4 right-6 z-20 flex justify-end">
            <button
              type="button"
              onClick={() => void handleJumpToLatestClick()}
              className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-app-border-strong bg-app-surface px-3.5 py-1.5 text-xs font-medium text-app-primary shadow-card-soft transition hover:border-app-accent hover:text-app-accent"
            >
              <ArrowDown size={13} className="text-app-accent" />
              <span>
                {unseenNewerMessageCount > 0
                  ? `回到最新（${unseenNewerMessageCount} 条新消息）`
                  : hasNewerUnloadedMessages
                    ? "回到最新会话"
                    : "回到底部"}
              </span>
            </button>
          </div>
        )}
      </div>

      {/* 底部三层堆叠：靠右未送达气泡区 + 与输入框 0px 等宽贴合的等待队列 + Composer */}
      <div className={cn("shrink-0 pt-1", mobile ? "px-3 pb-[calc(8px+env(safe-area-inset-bottom,0px))]" : "px-6 pb-5")}>
        <div className="mx-auto w-full max-w-[820px]">
          <OutboundDispatchList
            mobile={mobile}
            dispatches={outboundDispatches}
            busyDispatchIds={busyDispatchIds}
            onRetry={onRetryDispatch}
            onCancel={onCancelDispatch}
          />
          <WaitingDispatchQueue
            mobile={mobile}
            dispatches={waitingDispatches}
            busyDispatchIds={busyDispatchIds}
            onReedit={onReeditDispatch}
            onCancel={onCancelDispatch}
          />
          <ComposerBar
            mobile={mobile}
            textareaRef={textareaRef}
            instances={instances}
            pinnedTargetInstanceId={pinnedTargetInstanceId}
            policies={policies}
            routerPolicyGroupId={routerPolicyGroupId}
            maxAttachments={maxAttachments}
            maxAttachmentTotalBytes={maxAttachmentTotalBytes}
            sending={sending}
            flushTop={waitingDispatches.length > 0}
            draftRestore={draftRestore}
            onConsumeDraftRestore={onConsumeDraftRestore}
            onSelectRouterPolicy={onSelectRouterPolicy}
            onUploadAttachment={onUploadAttachment}
            onClearPinnedTarget={() => onPinTarget(null)}
            onPinTarget={onPinTarget}
            onSubmit={handleComposerSubmit}
          />
        </div>
      </div>

      {/* 受管实例气泡右键菜单 */}
      {contextMenu && contextMenu.message.instance_id && (
        <div
          className={cn(themeClassNames.form.popup, "fixed z-50 w-48 text-xs", mobile && "max-h-[calc(var(--hub-height)-16px)] overflow-y-auto")}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            disabled={!menuActions?.mention}
            onClick={() => {
              onInstanceAction("mention", contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <AtSign size={12} className="text-app-accent" />
            <span>回复 / @此实例</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const target = contextMenu.message.instance_id!
              onSelectFilter(filterInstanceId === target ? null : target)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <Filter size={12} />
            <span>
              {filterInstanceId === contextMenu.message.instance_id ? "恢复全量群聊" : "仅看此实例"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              onLocateTreeInstance(contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <Crosshair size={12} />
            <span>{mobile ? "在会话状态中定位" : "定位右侧条目"}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(contextMenu.message.content ?? "")
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <Copy size={12} />
            <span>复制正文</span>
          </button>
          <div className="my-1 border-t border-app-border/70" />
          <button
            type="button"
            disabled={!menuActions?.interrupt}
            onClick={() => {
              onInstanceAction("interrupt", contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <Pause size={12} className="text-app-warning" />
            <span>中断当前执行</span>
          </button>
          <button
            type="button"
            disabled={!menuActions?.reset}
            onClick={() => {
              onInstanceAction("reset", contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <RotateCcw size={12} />
            <span>重置会话上下文</span>
          </button>
          <button
            type="button"
            disabled={!menuActions?.delete}
            onClick={() => {
              onInstanceAction("delete", contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(
              themeClassNames.form.option,
              "flex w-full items-center gap-2 py-1.5 text-xs text-app-danger hover:text-app-danger-hover",
            )}
          >
            <Trash2 size={12} />
            <span>删除此实例</span>
          </button>
        </div>
      )}
    </div>
  )
}