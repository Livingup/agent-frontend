import {
  AlertTriangle,
  AtSign,
  Copy,
  Crosshair,
  Filter,
  Pause,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react"

import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  buildInteractionKey,
  filterMessagesByInstance,
  filterSystemErrorsByInstance,
  instanceDisplayName,
  partitionDispatchesForUi,
} from "../model/laspHubRules"
import type {
  HubAttachmentRef,
  HubComposerDraftRestore,
  HubGroupMessage,
  HubInteractionAnswerPayload,
  HubPendingDispatch,
  HubSystemErrorNotice,
  InteractionSubmissionState,
  ManagedLaspInstance,
  RegisteredLaspClient,
} from "../model/laspHubTypes"
import { ComposerBar } from "./ComposerBar"
import { MessageBubbleCard } from "./MessageBubbleCard"
import { OutboundDispatchList } from "./OutboundDispatchList"
import { WaitingDispatchQueue } from "./WaitingDispatchQueue"

type GroupChatTimelineProps = {
  messages: HubGroupMessage[]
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
  onPinTarget: (instanceId: string | null) => void
  onLocateTreeInstance: (instanceId: string) => void
  onSelectRouterPolicy: (policyGroupId: string) => void
  onUploadAttachment: (body: {
    kind: "image" | "pdf"
    name: string
    mime_type?: string | null
    base64_content: string
  }) => Promise<HubAttachmentRef>
  onInterruptInstance: (instanceId: string) => void
  onResetInstance: (instanceId: string) => void
  onDeleteInstance: (instanceId: string) => void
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
    targetInstanceId: string | null
    attachmentIds: string[]
  }) => Promise<void>
  onRetryDispatch: (dispatchId: string) => void
  onCancelDispatch: (dispatchId: string) => void
  onReeditDispatch: (dispatchId: string) => void
  onConsumeDraftRestore: () => void
}

type TimelineRenderItem =
  | { kind: "message"; sortKey: string; message: HubGroupMessage }
  | { kind: "error"; sortKey: string; error: HubSystemErrorNotice }

export function GroupChatTimeline({
  messages,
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
  onPinTarget,
  onLocateTreeInstance,
  onSelectRouterPolicy,
  onUploadAttachment,
  onInterruptInstance,
  onResetInstance,
  onDeleteInstance,
  onUpdateInteractionDraft,
  onRespondInteraction,
  onSendMessage,
  onRetryDispatch,
  onCancelDispatch,
  onReeditDispatch,
  onConsumeDraftRestore,
}: GroupChatTimelineProps) {
  const listEndRef = useRef<HTMLDivElement | null>(null)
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

  const timelineItems = useMemo<TimelineRenderItem[]>(() => {
    const items: TimelineRenderItem[] = [
      ...visibleMessages.map((message) => ({
        kind: "message" as const,
        sortKey: message.created_at || "",
        message,
      })),
      ...visibleSystemErrors.map((error) => ({
        kind: "error" as const,
        sortKey: error.created_at || "",
        error,
      })),
    ]
    items.sort((a, b) => a.sortKey.localeCompare(b.sortKey))
    return items
  }, [visibleMessages, visibleSystemErrors])

  const { outbound: outboundDispatches, waiting: waitingDispatches } = useMemo(
    () => partitionDispatchesForUi(dispatches),
    [dispatches],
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

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ block: "end", behavior: "smooth" })
  }, [timelineItems.length, outboundDispatches.length, waitingDispatches.length, filterInstanceId])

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

  function handleOpenContextMenu(event: MouseEvent, message: HubGroupMessage) {
    const x = Math.min(event.clientX, window.innerWidth - 210)
    const y = Math.min(event.clientY, window.innerHeight - 280)
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y), message })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-app-bg">
      {/* 默认隐藏顶部条；仅「仅看某实例」筛选激活时展示紧凑恢复栏 */}
      {filterInstanceId && (
        <div className="flex shrink-0 items-center justify-between border-b border-app-border/70 bg-app-shell/80 px-6 py-2 text-xs">
          <div className="mx-auto flex w-full max-w-[820px] items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-app-secondary">
              <Filter size={12} className="text-app-accent" />
              <span>
                当前仅看：
                <strong className="font-medium text-app-primary">
                  {filteredInstance ? instanceDisplayName(filteredInstance) : filterInstanceId}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectFilter(null)}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-app-accent transition hover:bg-app-selected/60"
            >
              <X size={11} />
              <span>恢复全部群聊</span>
            </button>
          </div>
        </div>
      )}

      {/* 居中群聊时间线（只展示正式送达消息与非持久化内存系统错误，零管家过程气泡） */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex w-full max-w-[820px] flex-col space-y-5">
          {timelineItems.length === 0 && outboundDispatches.length === 0 && waitingDispatches.length === 0 ? (
            <div className="flex min-h-[240px] flex-col items-center justify-center text-center text-xs text-app-muted">
              <p className="font-medium text-app-secondary">
                {filterInstanceId ? "该受管会话暂无可展示消息" : "直接描述需求，全局路由管家将自动调度会话"}
              </p>
              <p className="mt-1.5 max-w-md leading-relaxed text-app-subtle">
                发送任务后管家会自动绑定目标并由程序投递；在下方输入最开头键入 <span className="font-mono">@</span> 或 <span className="font-mono">/</span> 可直发指定已有会话。
              </p>
            </div>
          ) : (
            timelineItems.map((entry) => {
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
                  <div key={err.error_id} className="flex w-full items-start gap-3">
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
                <MessageBubbleCard
                  key={entry.message.entry_id}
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
              )
            })
          )}
          <div ref={listEndRef} />
        </div>
      </div>

      {/* 底部三层堆叠：靠右未送达气泡区 + 与输入框 0px 等宽贴合的等待队列 + Composer */}
      <div className="shrink-0 px-6 pb-5 pt-1">
        <div className="mx-auto w-full max-w-[820px]">
          <OutboundDispatchList
            dispatches={outboundDispatches}
            busyDispatchIds={busyDispatchIds}
            onRetry={onRetryDispatch}
            onCancel={onCancelDispatch}
          />
          <WaitingDispatchQueue
            dispatches={waitingDispatches}
            busyDispatchIds={busyDispatchIds}
            onReedit={onReeditDispatch}
            onCancel={onCancelDispatch}
          />
          <ComposerBar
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
            onSubmit={onSendMessage}
          />
        </div>
      </div>

      {/* 受管实例气泡右键菜单 */}
      {contextMenu && contextMenu.message.instance_id && (
        <div
          className={cn(themeClassNames.form.popup, "fixed z-50 w-48 text-xs")}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              onPinTarget(contextMenu.message.instance_id!)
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
            <span>定位右侧条目</span>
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
            onClick={() => {
              onInterruptInstance(contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <Pause size={12} className="text-app-warning" />
            <span>中断当前执行</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onResetInstance(contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <RotateCcw size={12} />
            <span>重置会话上下文</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onDeleteInstance(contextMenu.message.instance_id!)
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
