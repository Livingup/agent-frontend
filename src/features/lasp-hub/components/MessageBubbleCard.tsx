import { Bot, CheckCircle2, FileText, Paperclip } from "lucide-react"
import type { MouseEvent } from "react"

import { appendRuntimeAccessToken } from "@/shared/api/runtimeAccess"
import { cn, themeClassNames } from "@/shared/theme/classes"
import { instanceShortTag, shortWorkspaceName } from "../model/laspHubRules"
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

  return (
    <div
      className={cn("flex w-full", isUser ? "justify-end" : "justify-start")}
      onContextMenu={(e) => {
        if (!hasInstanceMeta) return
        e.preventDefault()
        onOpenContextMenu(e, message)
      }}
    >
      <div
        className={cn(
          "max-w-[82%] rounded-2xl border px-4 py-3 text-sm shadow-sm shadow-app-overlay/5",
          isUser &&
            "border-app-accent-muted/40 bg-app-selected/85 text-app-primary",
          isRouter &&
            "border-app-border-strong/70 bg-app-surface text-app-primary",
          isSystem &&
            "border-app-danger-border bg-app-danger-surface text-app-danger",
          !isUser && !isRouter && !isSystem &&
            "border-app-border/80 bg-app-surface text-app-primary",
        )}
      >
        {/* 头部来源标签 */}
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11px] text-app-muted">
          {isRouter && (
            <span className="inline-flex items-center gap-1 rounded bg-app-selected px-1.5 py-0.5 font-medium text-app-accent">
              <Bot size={11} />
              <span>全局路由管家</span>
            </span>
          )}
          {hasInstanceMeta && (
            <>
              <span className="rounded bg-app-surface-muted px-1.5 py-0.5 font-mono text-[10px] text-app-secondary">
                {message.client_id || "client"}
              </span>
              <span
                className="rounded bg-app-surface-muted px-1.5 py-0.5 text-[10px] text-app-secondary"
                title={message.workspace_path || undefined}
              >
                {shortDir}
              </span>
              <span className="rounded bg-app-selected/70 px-1.5 py-0.5 text-[10px] font-medium text-app-primary">
                {sessionTitle}
                {message.instance_id ? ` #${instanceShortTag(message.instance_id)}` : ""}
              </span>
            </>
          )}
          {isUser && message.source === "native_app" && (
            <span className="rounded bg-app-surface/75 px-1.5 py-0.5 text-[10px] text-app-muted">
              原端输入同步
            </span>
          )}
          {message.routed_by_steward && message.routing_summary && (
            <span className="rounded bg-app-success-surface px-1.5 py-0.5 text-[10px] text-app-success">
              {message.routing_summary}
            </span>
          )}
          {timestamp && (
            <span className="ml-auto font-mono text-[10px] tabular-nums text-app-subtle">
              {timestamp}
            </span>
          )}
        </div>

        {/* 正文（严格纯净文本，含 markdown-safe 换行） */}
        {message.content && (
          <div className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-app-primary">
            {message.content}
          </div>
        )}

        {/* 附件展示 */}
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

        {/* 提问卡选项快捷回复 */}
        {message.kind === "interaction_request" && message.interaction_id && message.instance_id && (
          <div className="mt-3 border-t border-app-border/70 pt-2.5">
            {message.interaction_resolved ? (
              <div className="inline-flex items-center gap-1 text-xs text-app-success">
                <CheckCircle2 size={13} />
                <span>已回应此提问</span>
              </div>
            ) : message.interaction_options.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {message.interaction_options.map((opt) => (
                  <button
                    key={opt}
                    type="button"
                    onClick={() =>
                      onReplyInteraction(message.instance_id!, message.interaction_id!, opt)
                    }
                    className={cn(
                      themeClassNames.button.secondary,
                      "px-2.5 py-1 text-xs hover:border-app-accent-muted hover:text-app-accent",
                    )}
                  >
                    {opt}
                  </button>
                ))}
              </div>
            ) : (
              <p className="text-[11px] text-app-warning">
                请在下方输入或右键「@此实例」直接回复该提问。
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
