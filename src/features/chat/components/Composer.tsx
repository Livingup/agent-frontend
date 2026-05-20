import { AtSign, FileText, ImageIcon, Loader2, Paperclip, Send, X, XCircle } from "lucide-react"
import { memo, useEffect, useRef, useState, type ChangeEvent, type ClipboardEvent, type DragEvent, type KeyboardEvent } from "react"

import { createFileResources, fileResourceContentUrl, fileResourceToAttachment, type UserMessageAttachment } from "@/features/chat/api/fileResourceApi"
import { useChatStore } from "@/features/chat/model/chatStore"

const SUPPORTED_ATTACHMENT_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"])

type ComposerAttachment = UserMessageAttachment & {
  localId: string
  status: "uploading" | "ready" | "failed"
  previewUrl?: string
  errorMessage?: string
}

export const Composer = memo(function Composer({
  sceneId,
  disabled,
  placeholder = "输入消息，或使用 / 触发指令",
  isRunning = false,
  isInterrupting = false,
  onInterrupt,
  onSubmit,
}: {
  sceneId: string
  disabled?: boolean
  placeholder?: string
  isRunning?: boolean
  isInterrupting?: boolean
  onInterrupt?: () => void
  onSubmit: (message: string, attachments?: UserMessageAttachment[]) => void
}) {
  const value = useChatStore((state) => state.scenes[sceneId]?.composerDraft ?? "")
  const setComposerDraft = useChatStore((state) => state.setComposerDraft)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const noticeTimerRef = useRef<number | null>(null)
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([])
  const [notice, setNotice] = useState<string | null>(null)
  const [imagePreview, setImagePreview] = useState<{ title: string; url: string } | null>(null)
  const isUploading = attachments.some((attachment) => attachment.status === "uploading")
  const readyAttachments = attachments.filter((attachment) => attachment.status === "ready")

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
      for (const attachment of attachments) {
        if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl)
      }
    }
  }, [])

  const submit = () => {
    const text = value.trim()
    if ((!text && readyAttachments.length === 0) || disabled || isUploading) return
    onSubmit(text, readyAttachments)
    setComposerDraft(sceneId, "")
    clearAttachments()
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.currentTarget.blur()
      return
    }
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key !== "Enter") return
    if (event.shiftKey) return
    event.preventDefault()
    submit()
  }

  const showNotice = (message: string) => {
    setNotice(message)
    if (noticeTimerRef.current !== null) window.clearTimeout(noticeTimerRef.current)
    noticeTimerRef.current = window.setTimeout(() => {
      setNotice(null)
      noticeTimerRef.current = null
    }, 2600)
  }

  const handleFiles = (files: FileList | File[]) => {
    const candidates = Array.from(files)
    const supported = candidates.filter((file) => SUPPORTED_ATTACHMENT_TYPES.has(file.type))
    const unsupportedCount = candidates.length - supported.length
    if (unsupportedCount > 0) {
      showNotice(`已过滤 ${unsupportedCount} 个不支持的文件，仅支持 JPG/PNG/WebP 图片和 PDF。`)
    }
    if (supported.length === 0) return
    void uploadFiles(supported)
  }

  const uploadFiles = async (files: File[]) => {
    const drafts: ComposerAttachment[] = files.map((file) => ({
      localId: `local-${crypto.randomUUID()}`,
      status: "uploading",
      kind: file.type === "application/pdf" ? "pdf" : "image",
      resourceId: "",
      name: file.name,
      mimeType: file.type,
      sizeInBytes: file.size,
      previewUrl: file.type.startsWith("image/") ? URL.createObjectURL(file) : undefined,
    }))
    setAttachments((current) => [...current, ...drafts])
    try {
      const resources = await createFileResources(await Promise.all(files.map(async (file) => ({
        name: file.name,
        mime_type: file.type,
        base64_content: await fileToBase64Content(file),
      }))))
      setAttachments((current) => current.map((attachment) => {
        const draftIndex = drafts.findIndex((draft) => draft.localId === attachment.localId)
        if (draftIndex < 0) return attachment
        const resource = resources.resources[draftIndex]
        if (!resource) return { ...attachment, status: "failed", errorMessage: "上传响应缺少资源信息。" }
        return {
          ...attachment,
          ...fileResourceToAttachment(resource, attachment.name),
          localId: attachment.localId,
          status: "ready",
          previewUrl: attachment.previewUrl,
        }
      }))
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "上传失败"
      setAttachments((current) => current.map((attachment) =>
        drafts.some((draft) => draft.localId === attachment.localId)
          ? { ...attachment, status: "failed", errorMessage }
          : attachment,
      ))
    }
  }

  const removeAttachment = (localId: string) => {
    setAttachments((current) => {
      const removed = current.find((attachment) => attachment.localId === localId)
      if (removed?.previewUrl) URL.revokeObjectURL(removed.previewUrl)
      return current.filter((attachment) => attachment.localId !== localId)
    })
  }

  const openAttachment = (attachment: ComposerAttachment) => {
    if (attachment.status === "failed") return
    const title = attachment.name ?? (attachment.kind === "pdf" ? "PDF 文件" : "图片")
    if (attachment.kind === "pdf") {
      if (attachment.status !== "ready" || !attachment.resourceId) return
      openPdfResource(attachment.resourceId, title)
      return
    }
    const url = attachment.previewUrl ?? (attachment.resourceId ? fileResourceContentUrl(attachment.resourceId) : null)
    if (!url) return
    setImagePreview({ title, url })
  }

  const clearAttachments = () => {
    setAttachments((current) => {
      for (const attachment of current) {
        if (attachment.previewUrl) URL.revokeObjectURL(attachment.previewUrl)
      }
      return []
    })
  }

  const handleFileInputChange = (event: ChangeEvent<HTMLInputElement>) => {
    if (event.target.files) handleFiles(event.target.files)
    event.target.value = ""
  }

  const handlePaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const files = Array.from(event.clipboardData.files)
    if (files.length === 0) return
    event.preventDefault()
    handleFiles(files)
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (event.dataTransfer.files.length > 0) handleFiles(event.dataTransfer.files)
  }

  const sendDisabled = disabled || isUploading || (!value.trim() && readyAttachments.length === 0)

  return (
    <>
      <div className="shrink-0 border-t border-stone-300/70 pt-4">
      <div
        onDragOver={(event) => event.preventDefault()}
        onDrop={handleDrop}
        className="rounded-xl border border-stone-300 bg-white/80 p-3 shadow-sm"
      >
        {notice ? (
          <div className="mb-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            {notice}
          </div>
        ) : null}
        {attachments.length > 0 ? (
          <div className="mb-3 flex flex-wrap gap-2">
            {attachments.map((attachment) => (
              <AttachmentPreviewCard
                key={attachment.localId}
                attachment={attachment}
                onOpen={() => openAttachment(attachment)}
                onRemove={() => removeAttachment(attachment.localId)}
              />
            ))}
          </div>
        ) : null}
        <textarea
          value={value}
          onChange={(event) => setComposerDraft(sceneId, event.target.value)}
          onKeyDown={handleKeyDown}
          onPaste={handlePaste}
          disabled={disabled}
          className="h-20 w-full resize-none bg-transparent px-1 text-sm leading-6 text-stone-900 outline-none placeholder:text-stone-400"
          placeholder={placeholder}
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-stone-500">
            <button type="button" className="rounded-md p-1.5 hover:bg-stone-100"><AtSign size={16} /></button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled}
              className="rounded-md p-1.5 hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <Paperclip size={16} />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/jpeg,image/png,image/webp,application/pdf"
              className="hidden"
              onChange={handleFileInputChange}
            />
          </div>
          <div className="flex items-center gap-2">
            {isRunning && onInterrupt ? (
              <button
                type="button"
                onClick={onInterrupt}
                disabled={isInterrupting}
                title="中断当前 Agent 运行"
                aria-label={isInterrupting ? "正在中断当前 Agent 运行" : "中断当前 Agent 运行"}
                className="group relative inline-flex size-8 shrink-0 items-center justify-center disabled:cursor-not-allowed disabled:opacity-60"
              >
                <span className="absolute size-7 animate-pulse rounded-full bg-emerald-400/20 blur-sm transition group-hover:bg-red-400/25" />
                <span className="absolute size-5 animate-ping rounded-full border border-emerald-400/60 transition group-hover:border-red-400/60" />
                <span className="absolute size-5 rounded-full border border-emerald-500/70 shadow-[0_0_16px_rgba(16,185,129,0.6)] transition group-hover:border-red-500/70 group-hover:shadow-[0_0_16px_rgba(239,68,68,0.6)]" />
                <span className="relative size-2.5 rounded-[2px] bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.85)] transition group-hover:bg-red-500 group-hover:shadow-[0_0_10px_rgba(239,68,68,0.85)]" />
              </button>
            ) : null}
            <button
              onClick={submit}
              disabled={sendDisabled}
              className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-300"
            >
              {isUploading ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
              发送
            </button>
          </div>
        </div>
      </div>
      </div>
      {imagePreview ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/80 p-6" onClick={() => setImagePreview(null)}>
          <div className="relative max-h-full max-w-5xl overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(event) => event.stopPropagation()}>
            <div className="flex items-center justify-between gap-3 border-b border-stone-200 px-4 py-3">
              <div className="min-w-0 truncate text-sm font-medium text-stone-900">{imagePreview.title}</div>
              <button type="button" onClick={() => setImagePreview(null)} className="inline-flex size-8 items-center justify-center rounded-lg text-stone-500 hover:bg-stone-100 hover:text-stone-900">
                <X size={16} />
              </button>
            </div>
            <div className="max-h-[calc(100vh-8rem)] overflow-auto bg-stone-100 p-4">
              <img src={imagePreview.url} alt={imagePreview.title} className="mx-auto max-h-[calc(100vh-10rem)] max-w-full rounded-lg object-contain" />
            </div>
          </div>
        </div>
      ) : null}
    </>
  )
})

function AttachmentPreviewCard({
  attachment,
  onOpen,
  onRemove,
}: {
  attachment: ComposerAttachment
  onOpen: () => void
  onRemove: () => void
}) {
  const failed = attachment.status === "failed"
  const canOpen = !failed && (attachment.kind === "image" ? Boolean(attachment.previewUrl || attachment.resourceId) : attachment.status === "ready" && Boolean(attachment.resourceId))
  return (
    <div
      role={canOpen ? "button" : undefined}
      tabIndex={canOpen ? 0 : undefined}
      onClick={canOpen ? onOpen : undefined}
      onKeyDown={(event) => {
        if (!canOpen || (event.key !== "Enter" && event.key !== " ")) return
        event.preventDefault()
        onOpen()
      }}
      className={`relative flex max-w-[220px] items-center gap-2 rounded-xl border px-2.5 py-2 text-xs ${
      failed ? "border-red-200 bg-red-50 text-red-900" : "border-stone-200 bg-stone-50 text-stone-800"
    } ${canOpen ? "cursor-pointer transition hover:border-stone-300 hover:bg-stone-100" : ""}`}
    >
      {attachment.kind === "image" && attachment.previewUrl ? (
        <img src={attachment.previewUrl} alt={attachment.name ?? "图片"} className="size-10 rounded-lg object-cover" />
      ) : (
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-white text-stone-500">
          {attachment.kind === "pdf" ? <FileText size={18} /> : <ImageIcon size={18} />}
        </div>
      )}
      <div className="min-w-0">
        <div className="truncate font-medium">{attachment.name ?? (attachment.kind === "pdf" ? "PDF 文件" : "图片")}</div>
        <div className={failed ? "truncate text-red-700" : "truncate text-stone-500"}>
          {attachment.status === "uploading" ? "上传中…" : failed ? attachment.errorMessage ?? "上传失败" : formatAttachmentMeta(attachment)}
        </div>
      </div>
      {attachment.status === "uploading" ? <Loader2 size={14} className="shrink-0 animate-spin text-stone-500" /> : null}
      {failed ? <XCircle size={14} className="shrink-0 text-red-600" /> : null}
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          onRemove()
        }}
        className="ml-1 inline-flex size-6 shrink-0 items-center justify-center rounded-md text-stone-500 hover:bg-stone-200 hover:text-stone-900"
      >
        <X size={13} />
      </button>
    </div>
  )
}

function formatAttachmentMeta(attachment: UserMessageAttachment): string {
  if (attachment.kind === "pdf" && attachment.pageCount) return `${attachment.pageCount} 页 · ${formatBytes(attachment.sizeInBytes)}`
  if (attachment.kind === "image" && attachment.width && attachment.height) return `${attachment.width}×${attachment.height} · ${formatBytes(attachment.sizeInBytes)}`
  return formatBytes(attachment.sizeInBytes)
}

function formatBytes(value?: number | null): string {
  if (!value || value <= 0) return "已上传"
  if (value < 1024) return `${value} B`
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`
  return `${(value / 1024 / 1024).toFixed(1)} MB`
}

function fileToBase64Content(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : ""
      const commaIndex = result.indexOf(",")
      resolve(commaIndex >= 0 ? result.slice(commaIndex + 1) : result)
    }
    reader.onerror = () => reject(reader.error ?? new Error("读取文件失败"))
    reader.readAsDataURL(file)
  })
}

function openPdfResource(resourceId: string, title: string) {
  const url = `/pdf-viewer?resourceId=${encodeURIComponent(resourceId)}&name=${encodeURIComponent(title)}`
  const bridge = (window as Window & { spreadDesktop?: { openPdfWindow?: (targetUrl: string) => Promise<unknown> } }).spreadDesktop
  if (bridge?.openPdfWindow) {
    void bridge.openPdfWindow(url)
    return
  }
  window.open(url, "_blank", "noopener,noreferrer")
}
