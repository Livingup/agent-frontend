import { Box, CheckCircle2, FileText, Paperclip } from "lucide-react"
import { useMemo, type MouseEvent } from "react"

import { appendRuntimeAccessToken } from "@/shared/api/runtimeAccess"
import { createMarkdownRenderCacheKey } from "@/shared/components/markdownRenderCache"
import { RichMessageContent } from "@/shared/components/RichMessageContent"
import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  clientProductDisplayName,
  instanceShortTag,
  normalizeHubTextFormat,
  shortWorkspaceName,
} from "../model/laspHubRules"
import type { HubGroupMessage, ManagedLaspInstance } from "../model/laspHubTypes"

type MessageBubbleCardProps = {
  message: HubGroupMessage
  instance?: ManagedLaspInstance | null
  onOpenContextMenu: (event: MouseEvent, message: HubGroupMessage) => void
  onReplyInteraction: (instanceId: string, interactionId: string, optionText: string) => void
}

export function MessageBubbleCard({
  message,
  instance = null,
  onOpenContextMenu,
  onReplyInteraction,
}: MessageBubbleCardProps) {
  if (message.role === "router" || message.role === "system") {
    return null
  }
  const isUser = message.role === "user"
  const effectiveInstanceId = message.instance_id ?? message.target_instance_id ?? instance?.instance_id ?? null
  const hasInstanceMeta = Boolean(effectiveInstanceId)

  const clientProduct = clientProductDisplayName(
    message.client_type ?? instance?.client_type,
    message.client_id ?? instance?.client_id,
  )
  const sessionTitle =
    (message.nickname ?? "").trim()
    || (message.agent_name ?? "").trim()
    || (instance?.nickname ?? "").trim()
    || (instance?.agent_name ?? "").trim()
    || instanceShortTag(effectiveInstanceId)

  const effectiveWorkspace = message.workspace_path ?? instance?.workspace_path ?? null
  const shortDir = shortWorkspaceName(effectiveWorkspace)
  const timestamp = message.created_at
    ? new Date(message.created_at).toLocaleTimeString([], {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })
    : ""
  const textFormat = normalizeHubTextFormat(message.text_format, message.role)
  const markdownCacheKey = useMemo(
    () =>
      textFormat === "markdown" && message.content
        ? createMarkdownRenderCacheKey({
            ownerId: effectiveInstanceId || "lasp-hub",
            slot: message.entry_id,
            text: message.content,
            inverted: isUser,
          })
        : null,
    [effectiveInstanceId, isUser, message.content, message.entry_id, textFormat],
  )

  if (isUser) {
    const userSourcePrefix = message.source === "native_app" ? "原端同步" : hasInstanceMeta ? "发往" : ""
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
          {(userSourcePrefix || hasInstanceMeta || timestamp) && (
            <div className="mb-1 flex flex-wrap items-center justify-end gap-1.5 text-[11px] text-white/75">
              {userSourcePrefix && <span>{userSourcePrefix}</span>}
              {hasInstanceMeta && (
                <>
                  {userSourcePrefix && <span>·</span>}
                  <span title={(message.client_id ?? instance?.client_id) || undefined}>{clientProduct}</span>
                  {shortDir && (
                    <>
                      <span>·</span>
                      <span title={effectiveWorkspace || undefined}>{shortDir}</span>
                    </>
                  )}
                  <span>·</span>
                  <span className="font-medium text-white/95">{sessionTitle}</span>
                </>
              )}
              {timestamp && (
                <>
                  {(userSourcePrefix || hasInstanceMeta) && <span>·</span>}
                  <span className="tabular-nums">{timestamp}</span>
                </>
              )}
            </div>
          )}

          {message.content && (
            <RichMessageContent
              text={message.content}
              format={textFormat}
              inverted
              plainTextVariant="inline"
              markdownCacheKey={markdownCacheKey}
            />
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
      <div className="mt-0.5 flex size-[30px] shrink-0 items-center justify-center rounded-[9px] border border-app-border bg-app-surface text-app-secondary shadow-sm">
        <Box size={15} />
      </div>

      <div className="max-w-[78%] rounded-2xl border border-app-border/80 bg-app-surface px-4 py-3 text-sm text-app-primary shadow-card-soft">
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-app-muted">
          {hasInstanceMeta && (
            <>
              <span title={(message.client_id ?? instance?.client_id) || undefined}>{clientProduct}</span>
              {shortDir && (
                <>
                  <span>·</span>
                  <span title={effectiveWorkspace || undefined}>{shortDir}</span>
                </>
              )}
              <span>·</span>
              <span className="font-medium text-app-accent">{sessionTitle}</span>
            </>
          )}

          {timestamp && (
            <>
              {hasInstanceMeta && <span>·</span>}
              <span className="tabular-nums text-app-subtle">{timestamp}</span>
            </>
          )}
        </div>

        {message.content && (
          <RichMessageContent
            text={message.content}
            format={textFormat}
            plainTextVariant="inline"
            markdownCacheKey={markdownCacheKey}
          />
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
