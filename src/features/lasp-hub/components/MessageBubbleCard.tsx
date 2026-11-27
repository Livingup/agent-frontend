import { Bot, Box, CheckCircle2, FileText, Paperclip } from "lucide-react"
import type { MouseEvent } from "react"

import { appendRuntimeAccessToken } from "@/shared/api/runtimeAccess"
import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  clientProductDisplayName,
  instanceShortTag,
  shortWorkspaceName,
} from "../model/laspHubRules"
import type { HubGroupMessage } from "../model/laspHubTypes"

type MessageBubbleCardProps = {
  message: HubGroupMessage
  onOpenContextMenu: (event: MouseEvent, message: HubGroupMessage) => void
  onReplyInteraction: (instanceId: string, interactionId: string, optionText: string) => void
}

export function MessageBubbleCard({
  message,
  onOpenContextMenu,
  onReplyInteraction,
}: MessageBubbleCardProps) {
  const isUser = message.role === "user"
  const isRouter = message.role === "router"
  const isSystem = message.role === "system"
  const hasInstanceMeta = Boolean(message.instance_id)

  const clientProduct = clientProductDisplayName(message.client_type, message.client_id)
  const sessionTitle =
    (message.nickname ?? "").trim()
    || (message.agent_name ?? "").trim()
    || instanceShortTag(message.instance_id)

  const shortDir = shortWorkspaceName(message.workspace_path)
  const timestamp = message.created_at
    ? new Date(message.created_at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : ""

  if (isUser) {
    return (
      <div
        className="flex w-full justify-end"
        onContextMenu={(e) => {
          if (!hasInstanceMeta) return
          e.preventDefault()
          onOpenContextMenu(e, message)
        }}
      >
        <div className="max-w-[74%] rounded-2xl border border-app-accent-hover bg-app-accent-hover px-4 py-3 text-sm text-white shadow-card-soft">
          {(message.source === "native_app" || timestamp) && (
            <div className="mb-1 flex items-center justify-end gap-1.5 text-[11px] text-white/75">
              {message.source === "native_app" && <span>原端同步</span>}
              {message.source === "native_app" && timestamp && <span>·</span>}
              {timestamp && <span className="tabular-nums">{timestamp}</span>}
            </div>
          )}

          {message.content && (
            <div className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed">
              {message.content}
            </div>
          )}

          {message.attachments.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-2">
              {message.attachments.map((att, idx) => {
                const mediaUrl = appendRuntimeAccessToken(att.url)
                if (att.kind === "image") {
                  return (
                    <a
                      key={`${att.attachment_id ?? att.url}-${idx}`}
                      href={mediaUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="block overflow-hidden rounded-lg border border-white/20 bg-white/10"
                    >
                      <img
                        src={mediaUrl}
                        alt={att.name || "附件图片"}
                        className="max-h-40 max-w-xs object-contain"
                      />
                    </a>
                  )
                }
                return (
                  <a
                    key={`${att.attachment_id ?? att.url}-${idx}`}
                    href={mediaUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-2.5 py-1.5 text-xs text-white hover:bg-white/20"
                  >
                    {att.kind === "pdf" ? <FileText size={13} /> : <Paperclip size={13} />}
                    <span className="max-w-44 truncate">{att.name || "PDF 附件"}</span>
                  </a>
                )
              })}
            </div>
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      className="flex w-full items-start gap-3"
      onContextMenu={(e) => {
        if (!hasInstanceMeta) return
        e.preventDefault()
        onOpenContextMenu(e, message)
      }}
    >
      <div
        className={cn(
          "mt-0.5 flex size-[30px] shrink-0 items-center justify-center rounded-[9px] border",
          isRouter
            ? "border-app-border bg-app-selected/70 text-app-accent"
            : isSystem
              ? "border-app-danger-border bg-app-danger-surface text-app-danger"
              : "border-app-border bg-app-surface text-app-secondary shadow-sm",
        )}
      >
        {isRouter ? <Bot size={15} /> : <Box size={15} />}
      </div>

      <div
        className={cn(
          "max-w-[78%] rounded-2xl border px-4 py-3 text-sm shadow-card-soft",
          isSystem
            ? "border-app-danger-border bg-app-danger-surface text-app-danger"
            : "border-app-border/80 bg-app-surface text-app-primary",
        )}
      >
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-app-muted">
          {isRouter && (
            <>
              <span className="font-semibold text-app-secondary">全局路由管家</span>
              {message.routed_by_steward && message.routing_summary && (
                <>
                  <span>·</span>
                  <span>{message.routing_summary}</span>
                </>
              )}
            </>
          )}

          {hasInstanceMeta && (
            <>
              {isRouter && <span>·</span>}
              <span title={message.client_id || undefined}>{clientProduct}</span>
              <span>·</span>
              <span title={message.workspace_path || undefined}>{shortDir}</span>
              <span>·</span>
              <span className="font-medium text-app-accent">{sessionTitle}</span>
            </>
          )}

          {timestamp && (
            <>
              {(isRouter || hasInstanceMeta) && <span>·</span>}
              <span className="tabular-nums text-app-subtle">{timestamp}</span>
            </>
          )}
        </div>

        {message.content && (
          <div className="whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-app-primary">
            {message.content}
          </div>
        )}

        {message.attachments.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-2">
            {message.attachments.map((att, idx) => {
              const mediaUrl = appendRuntimeAccessToken(att.url)
              if (att.kind === "image") {
                return (
                  <a
                    key={`${att.attachment_id ?? att.url}-${idx}`}
                    href={mediaUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="block overflow-hidden rounded-lg border border-app-border/80 bg-app-surface-muted"
                  >
                    <img
                      src={mediaUrl}
                      alt={att.name || "附件图片"}
                      className="max-h-40 max-w-xs object-contain"
                    />
                  </a>
                )
              }
              return (
                <a
                  key={`${att.attachment_id ?? att.url}-${idx}`}
                  href={mediaUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-lg border border-app-border/80 bg-app-surface-muted px-2.5 py-1.5 text-xs text-app-secondary hover:border-app-border-strong"
                >
                  {att.kind === "pdf" ? <FileText size={13} /> : <Paperclip size={13} />}
                  <span className="max-w-44 truncate">{att.name || "PDF 附件"}</span>
                </a>
              )
            })}
          </div>
        )}

        {message.kind === "interaction_request" && message.interaction_id && message.instance_id && (
          <div className="mt-3 pt-1">
            {message.interaction_resolved ? (
              <div className="inline-flex items-center gap-1 text-xs text-app-success">
                <CheckCircle2 size={13} />
                <span>已回应此提问</span>
              </div>
            ) : message.interaction_options.length > 0 ? (
              <div className="flex flex-wrap gap-2">
                {message.interaction_options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() =>
                      onReplyInteraction(message.instance_id!, message.interaction_id!, opt)
                    }
                    className={cn(
                      themeClassNames.button.secondary,
                      "h-8 rounded-lg px-3 py-1 text-xs font-medium text-app-primary",
                    )}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-app-warning">
                请在下方输入或右键「回复 / @此实例」直接回复该提问。
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
