import { ChevronDown, ChevronUp, Clock, FileText, Pencil, Trash2 } from "lucide-react"
import { useState } from "react"

import { appendRuntimeAccessToken } from "@/shared/api/runtimeAccess"
import type { HubPendingDispatch } from "../model/laspHubTypes"

type WaitingDispatchQueueProps = {
  mobile: boolean
  dispatches: HubPendingDispatch[]
  busyDispatchIds: string[]
  onReedit: (dispatchId: string) => void
  onCancel: (dispatchId: string) => void
}

/**
 * 与输入框 `0px` 零间隔贴合且等宽的「待发送队列」：
 * - 仅呈现尚未开始路由处理的 `queued` 条目（正在处理或失败的条目绝对不在本队列中）；
 * - 顶部栏保持中性色调与说明，绝不展示错误信息；
 * - 每行展示图片缩略图/PDF 图标与 `✎ 重新编辑` / `🗑 取消` 按钮。
 */
export function WaitingDispatchQueue({
  mobile,
  dispatches,
  busyDispatchIds,
  onReedit,
  onCancel,
}: WaitingDispatchQueueProps) {
  const [collapsed, setCollapsed] = useState(false)

  if (dispatches.length === 0) return null

  return (
    <div className="w-full overflow-hidden rounded-t-2xl border border-b-0 border-app-border bg-app-surface shadow-card-soft">
      <div className="flex h-8 items-center justify-between border-b border-app-border/75 bg-app-shell px-3.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="shrink-0 text-xs font-semibold text-app-primary">待发送队列</span>
          <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-app-selected px-1.5 text-[11px] font-semibold tabular-nums text-app-primary">
            {dispatches.length}
          </span>
          <span className="truncate text-[11.5px] text-app-muted">
            等待当前消息处理完成后按序进入路由
          </span>
        </div>

        <button
          type="button"
          onClick={() => setCollapsed((v) => !v)}
          title={collapsed ? "展开待发送队列" : "收起待发送队列"}
          aria-label={collapsed ? "展开待发送队列" : "收起待发送队列"}
          className="inline-flex size-6 shrink-0 items-center justify-center rounded text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary"
        >
          {collapsed ? <ChevronUp size={13.5} /> : <ChevronDown size={13.5} />}
        </button>
      </div>

      {!collapsed && (
        <div className={`divide-y divide-app-border/45 overflow-y-auto ${mobile
          ? "max-h-[clamp(28px,calc((var(--hub-height)-280px)*0.22),110px)] overscroll-contain"
          : "max-h-[148px]"}`}>
          {dispatches.map((item) => {
            const busy = busyDispatchIds.includes(item.dispatch_id)
            const firstAtt = item.attachments[0] ?? null
            const extraCount = item.attachments.length > 1 ? item.attachments.length - 1 : 0
            const displayText =
              item.raw_content.trim()
              || (item.router_instruction ?? "").trim()
              || (firstAtt ? `[${firstAtt.kind === "pdf" ? "PDF" : "图片"}] ${firstAtt.name ?? ""}`.trim() : "")

            return (
              <div
                key={item.dispatch_id}
                data-waiting-dispatch-id={item.dispatch_id}
                className="flex min-h-[37px] items-center justify-between gap-3 px-3.5 py-1.5"
              >
                <div className="flex min-w-0 flex-1 items-center gap-2">
                  {firstAtt && (
                    <div className="relative flex size-[22px] shrink-0 items-center justify-center overflow-hidden rounded border border-app-border bg-app-shell">
                      {firstAtt.kind === "image" ? (
                        <img
                          src={appendRuntimeAccessToken(firstAtt.url)}
                          alt={firstAtt.name || "附件图片"}
                          className="size-full object-cover"
                        />
                      ) : (
                        <FileText size={13} className="text-app-accent" />
                      )}
                      {extraCount > 0 && (
                        <span className="absolute bottom-0 right-0 rounded-tl bg-app-overlay/75 px-0.5 text-[9px] leading-tight text-white tabular-nums">
                          +{extraCount}
                        </span>
                      )}
                    </div>
                  )}
                  <span className="truncate text-[13px] text-app-primary">{displayText}</span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <span className="mr-1 inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11.5px] text-app-muted">
                    <Clock size={12} />
                    <span>排队中</span>
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onReedit(item.dispatch_id)}
                    title="重新编辑（移出队列并回填正文与附件至输入框）"
                    aria-label="重新编辑"
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Pencil size={13} />
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onCancel(item.dispatch_id)}
                    title="取消发送"
                    aria-label="取消发送"
                    className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-app-muted transition hover:bg-app-danger-surface hover:text-app-danger disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
