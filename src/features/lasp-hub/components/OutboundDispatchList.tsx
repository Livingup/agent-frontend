import {
  AlertTriangle,
  Clock,
  FileText,
  Link2,
  Loader2,
  Paperclip,
  RotateCcw,
  Trash2,
} from "lucide-react"

import { appendRuntimeAccessToken } from "@/shared/api/runtimeAccess"
import { cn } from "@/shared/theme/classes"
import { formatDispatchTargetSummary } from "../model/laspHubRules"
import type { HubPendingDispatch } from "../model/laspHubTypes"

type OutboundDispatchListProps = {
  mobile: boolean
  dispatches: HubPendingDispatch[]
  busyDispatchIds: string[]
  onRetry: (dispatchId: string) => void
  onCancel: (dispatchId: string) => void
}

/**
 * 右侧「处理中与未送达气泡列表」：
 * - 展示全部已离开底部等待队列但尚未收到 `message.inject_ack` 的出站条目（routing/sending/queued_send/send_failed/routing_failed）；
 * - 严禁在本区任何状态气泡提供「重新编辑」按钮（已进入处理的消息绝对不允许重编）。
 */
export function OutboundDispatchList({
  mobile,
  dispatches,
  busyDispatchIds,
  onRetry,
  onCancel,
}: OutboundDispatchListProps) {
  if (dispatches.length === 0) return null

  const compact = dispatches.length > 1

  return (
    <div
      className={cn(
        "flex flex-col items-end overflow-y-auto pr-0.5",
        mobile ? "max-h-[clamp(32px,calc((var(--hub-height)-280px)*0.32),180px)] overscroll-contain" : "max-h-[255px]",
        compact ? "gap-1.5 pb-2" : "gap-2 pb-2.5",
      )}
    >
      {dispatches.map((dispatch) => {
        const busy = busyDispatchIds.includes(dispatch.dispatch_id)
        const targetLabel = formatDispatchTargetSummary(dispatch)
        const bodyText =
          dispatch.resolved_content
          ?? (dispatch.raw_content.trim() || (dispatch.router_instruction ?? "").trim())
        const visibleAtts = dispatch.include_attachments ? dispatch.attachments : []

        const isRouting = dispatch.state === "routing"
        const isSending = dispatch.state === "sending"
        const isQueuedSend = dispatch.state === "queued_send"
        const isSendFailed = dispatch.state === "send_failed"
        const isRoutingFailed = dispatch.state === "routing_failed"
        const isFailed = isSendFailed || isRoutingFailed

        return (
          <div
            key={dispatch.dispatch_id}
            data-dispatch-id={dispatch.dispatch_id}
            data-dispatch-state={dispatch.state}
            className={cn(
              "w-fit shrink-0 rounded-[15px] shadow-card-soft transition",
              mobile ? "min-w-[min(300px,100%)] max-w-full" : "min-w-[300px] max-w-[74%]",
              compact ? "px-3 py-2" : "px-3.5 py-2.5",
              isRouting && "border-[1.5px] border-dashed border-app-border-strong bg-app-surface",
              isSending && "border border-app-accent-muted/65 bg-app-selected/45",
              isQueuedSend && "border border-dashed border-app-border bg-app-shell",
              isFailed && "border border-app-danger-border bg-app-surface",
            )}
          >
            <div className={cn("flex items-center justify-between gap-3", compact ? "mb-1" : "mb-1.5")}>
              <div className="flex min-w-0 items-center gap-1.5 text-[11.5px]">
                {isRouting && (
                  <>
                    <Loader2 size={12} className="shrink-0 animate-spin text-app-secondary" />
                    <span className="truncate font-medium text-app-secondary">
                      正在匹配目标会话 · 路由中…
                    </span>
                  </>
                )}

                {isSending && (
                  <>
                    <Link2 size={12} className="shrink-0 text-app-accent" />
                    <span className="truncate font-medium text-app-accent">
                      已绑定 {targetLabel ?? "目标会话"} · 正在发送
                    </span>
                  </>
                )}

                {isQueuedSend && (
                  <>
                    <Clock size={12} className="shrink-0 text-app-secondary" />
                    <span className="truncate font-medium text-app-secondary">
                      已绑定 {targetLabel ?? "目标会话"} · 等待前序发送完成
                    </span>
                  </>
                )}

                {isSendFailed && (
                  <>
                    <AlertTriangle size={12} className="shrink-0 text-app-danger" />
                    <span className="truncate font-semibold text-app-danger">
                      发送失败 · 已绑定 {targetLabel ?? "目标会话"}
                    </span>
                  </>
                )}

                {isRoutingFailed && (
                  <>
                    <AlertTriangle size={12} className="shrink-0 text-app-danger" />
                    <span className="truncate font-semibold text-app-danger">
                      路由失败 · 未完成目标绑定
                    </span>
                  </>
                )}
              </div>

              <div className="flex shrink-0 items-center gap-1">
                {dispatch.bind_type === "adjusted" && isSending && (
                  <span className="whitespace-nowrap rounded bg-app-selected px-1.5 py-0.5 text-[10.5px] text-app-secondary">
                    路由已整理表达
                  </span>
                )}

                {isFailed && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRetry(dispatch.dispatch_id)}
                    title={
                      isSendFailed
                        ? "重试发送（仅重发给已绑定目标，不重新触发路由）"
                        : "重新触发路由绑定与发送"
                    }
                    className="inline-flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-app-border bg-app-surface px-2 text-[11.5px] font-medium text-app-accent transition hover:border-app-border-strong hover:bg-app-surface-hover disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {busy ? <Loader2 size={11.5} className="animate-spin" /> : <RotateCcw size={11.5} />}
                    <span>重试</span>
                  </button>
                )}

                {!isSending && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onCancel(dispatch.dispatch_id)}
                    title="取消并移除该待发消息"
                    aria-label="取消发送"
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-app-muted transition hover:bg-app-danger-surface hover:text-app-danger disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Trash2 size={13} />
                  </button>
                )}
              </div>
            </div>

            {bodyText && (
              <div
                className={cn(
                  "whitespace-pre-wrap break-words leading-relaxed text-app-primary",
                  compact ? "text-[13px]" : "text-[13.5px]",
                )}
              >
                {bodyText}
              </div>
            )}

            {visibleAtts.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {visibleAtts.map((att, idx) => {
                  const mediaUrl = appendRuntimeAccessToken(att.url)
                  return (
                    <span
                      key={`${att.attachment_id ?? att.url}-${idx}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-app-border bg-app-shell px-2 py-1 text-[11px] text-app-secondary"
                    >
                      {att.kind === "image" ? (
                        <img
                          src={mediaUrl}
                          alt={att.name || "附件图片"}
                          className="size-5 shrink-0 rounded object-cover"
                        />
                      ) : att.kind === "pdf" ? (
                        <FileText size={12} className="shrink-0 text-app-accent" />
                      ) : (
                        <Paperclip size={12} className="shrink-0" />
                      )}
                      <span className="max-w-40 truncate">{att.name || "附件"}</span>
                    </span>
                  )
                })}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
