import { Box, FileText, Paperclip, X } from "lucide-react"
import { memo, useEffect, useMemo, useState, type MouseEvent } from "react"
import { createPortal } from "react-dom"

import { appendRuntimeAccessToken } from "@/shared/api/runtimeAccess"
import { createMarkdownRenderCacheKey } from "@/shared/components/markdownRenderCache"
import { RichMessageContent } from "@/shared/components/RichMessageContent"
import {
  buildHubPdfViewerPath,
  clientProductDisplayName,
  instanceShortTag,
  normalizeHubTextFormat,
  shortWorkspaceName,
} from "../model/laspHubRules"
import type {
  HubAttachmentRef,
  HubGroupMessage,
  HubInteractionAnswerPayload,
  InteractionSubmissionState,
  ManagedLaspInstance,
  RegisteredLaspClient,
} from "../model/laspHubTypes"
import { HubLocalPathConfirmDialog, type PendingLocalFileLink } from "./HubLocalPathConfirmDialog"
import { InteractionQuestionCard } from "./InteractionQuestionCard"

type PreviewImageState = {
  src: string
  title: string
  meta: string
}

function formatAttachmentBytes(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "图片附件"
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function formatAttachmentMeta(att: HubAttachmentRef): string {
  const parts: string[] = []
  if (att.mime_type) parts.push(att.mime_type)
  parts.push(formatAttachmentBytes(att.size_bytes))
  return parts.join(" · ")
}

function HubImagePreviewDialog({
  image,
  onClose,
}: {
  image: PreviewImageState
  onClose: () => void
}) {
  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onClose])

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-stretch justify-center bg-black/75 p-3 sm:items-center sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={`预览图片 ${image.title}`}
    >
      <button
        type="button"
        aria-label="关闭图片预览"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div className="relative z-10 flex max-h-[calc(100dvh-1.5rem)] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-white/10 bg-slate-950 text-slate-100 shadow-2xl sm:max-h-[calc(100vh-3rem)]">
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{image.title}</div>
            <div className="text-xs text-slate-400">{image.meta}</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-slate-300 transition hover:bg-white/10 hover:text-white"
            aria-label="关闭图片预览"
          >
            <X size={16} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto bg-black p-3 sm:p-4">
          <img
            src={image.src}
            alt={image.title}
            className="mx-auto max-h-[75dvh] max-w-full object-contain sm:max-h-[calc(100vh-11rem)]"
          />
        </div>
      </div>
    </div>,
    document.body,
  )
}

function HubBubbleAttachments({
  attachments,
  inverted,
  onPreviewImage,
  onOpenPdf,
}: {
  attachments: HubAttachmentRef[]
  inverted: boolean
  onPreviewImage: (image: PreviewImageState) => void
  onOpenPdf: (viewerPath: string) => void
}) {
  if (attachments.length === 0) return null

  const imageBtnClass = inverted
    ? "block cursor-zoom-in overflow-hidden rounded-lg border border-white/20 bg-white/10 transition hover:border-white/40"
    : "block cursor-zoom-in overflow-hidden rounded-lg border border-app-border/80 bg-app-surface-muted transition hover:border-app-border-strong"
  const capsuleClass = inverted
    ? "inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-white/10 px-2.5 py-1.5 text-xs text-white transition hover:bg-white/20"
    : "inline-flex items-center gap-1.5 rounded-lg border border-app-border/80 bg-app-surface-muted px-2.5 py-1.5 text-xs text-app-secondary transition hover:border-app-border-strong"

  return (
    <div className="mt-2.5 flex flex-wrap gap-2">
      {attachments.map((att, idx) => {
        const mediaUrl = appendRuntimeAccessToken(att.url)
        if (att.kind === "image") {
          const title = att.name || "附件图片"
          return (
            <button
              key={`${att.attachment_id ?? att.url}-${idx}`}
              type="button"
              onClick={() =>
                onPreviewImage({
                  src: mediaUrl,
                  title,
                  meta: formatAttachmentMeta(att),
                })
              }
              aria-label={`预览图片 ${title}`}
              className={imageBtnClass}
            >
              <img
                src={mediaUrl}
                alt={title}
                className="max-h-40 max-w-xs object-contain"
              />
            </button>
          )
        }
        const pdfViewerPath = att.kind === "pdf" ? buildHubPdfViewerPath(att.url, att.name || "PDF 附件") : null
        if (pdfViewerPath) {
          return (
            <button
              key={`${att.attachment_id ?? att.url}-${idx}`}
              type="button"
              onClick={() => onOpenPdf(pdfViewerPath)}
              className={capsuleClass}
            >
              <FileText size={13} />
              <span className="max-w-44 truncate">{att.name || "PDF 附件"}</span>
            </button>
          )
        }
        return (
          <a
            key={`${att.attachment_id ?? att.url}-${idx}`}
            href={mediaUrl}
            target="_blank"
            rel="noreferrer"
            className={capsuleClass}
          >
            {att.kind === "pdf" ? <FileText size={13} /> : <Paperclip size={13} />}
            <span className="max-w-44 truncate">{att.name || "PDF 附件"}</span>
          </a>
        )
      })}
    </div>
  )
}

type MessageBubbleCardProps = {
  message: HubGroupMessage
  instance?: ManagedLaspInstance | null
  client?: RegisteredLaspClient | null
  interactionSubmission?: InteractionSubmissionState
  onOpenContextMenu: (event: MouseEvent, message: HubGroupMessage) => void
  onUpdateInteractionDraft: (key: string, answers: HubInteractionAnswerPayload[]) => void
  onRespondInteraction: (payload: {
    instanceId: string
    epoch: number
    interactionId: string
    action: "submit" | "skip"
    answers: HubInteractionAnswerPayload[]
    reuseRequestId?: string | null
  }) => void
}

export const MessageBubbleCard = memo(function MessageBubbleCard({
  message,
  instance = null,
  client = null,
  interactionSubmission,
  onOpenContextMenu,
  onUpdateInteractionDraft,
  onRespondInteraction,
}: MessageBubbleCardProps) {
  const [previewImage, setPreviewImage] = useState<PreviewImageState | null>(null)
  const [pendingLocalFile, setPendingLocalFile] = useState<PendingLocalFileLink | null>(null)
  const isUser = message.role === "user"
  const effectiveInstanceId = message.instance_id ?? message.target_instance_id ?? instance?.instance_id ?? null
  const hasInstanceMeta = Boolean(effectiveInstanceId)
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

  if (message.role === "router" || message.role === "system") {
    return null
  }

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

  const openHubPdf = (viewerPath: string) => {
    const bridge = window.spreadDesktop
    if (bridge?.openPdfWindow) {
      void bridge.openPdfWindow(viewerPath)
      return
    }
    window.open(viewerPath, "_blank", "noopener,noreferrer")
  }

  if (message.kind === "interaction_request" && message.interaction_id && effectiveInstanceId) {
    return (
      <InteractionQuestionCard
        message={message}
        instance={instance}
        client={client}
        clientProduct={clientProduct}
        shortDir={shortDir}
        sessionTitle={sessionTitle}
        timestamp={timestamp}
        submissionState={interactionSubmission}
        onOpenContextMenu={onOpenContextMenu}
        onUpdateDraftAnswers={onUpdateInteractionDraft}
        onRespondInteraction={onRespondInteraction}
      />
    )
  }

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
              markdownCacheScopeId="lasp-hub"
              onLocalFileLinkClick={(filePath, rawHref) => setPendingLocalFile({ filePath, rawHref })}
            />
          )}

          <HubBubbleAttachments
            attachments={message.attachments}
            inverted
            onPreviewImage={setPreviewImage}
            onOpenPdf={openHubPdf}
          />
        </div>
        {previewImage && <HubImagePreviewDialog image={previewImage} onClose={() => setPreviewImage(null)} />}
        {pendingLocalFile && (
          <HubLocalPathConfirmDialog target={pendingLocalFile} onClose={() => setPendingLocalFile(null)} />
        )}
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
            markdownCacheScopeId="lasp-hub"
            onLocalFileLinkClick={(filePath, rawHref) => setPendingLocalFile({ filePath, rawHref })}
          />
        )}

        <HubBubbleAttachments
          attachments={message.attachments}
          inverted={false}
          onPreviewImage={setPreviewImage}
          onOpenPdf={openHubPdf}
        />

      </div>
      {previewImage && <HubImagePreviewDialog image={previewImage} onClose={() => setPreviewImage(null)} />}
      {pendingLocalFile && (
        <HubLocalPathConfirmDialog target={pendingLocalFile} onClose={() => setPendingLocalFile(null)} />
      )}
    </div>
  )
})
