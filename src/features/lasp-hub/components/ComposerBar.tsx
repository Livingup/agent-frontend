import { AtSign, FileText, Paperclip, Route, Send, X } from "lucide-react"
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
} from "react"

import { cn, themeClassNames } from "@/shared/theme/classes"
import { uploadLaspHubAttachment } from "../api/laspHubApi"
import {
  extractLeadingAtQuery,
  filterAtMentionCandidates,
  formatBytes,
  instanceDisplayName,
  instanceShortTag,
  resolveLeadingAtCommand,
  shortWorkspaceName,
} from "../model/laspHubRules"
import type { HubAttachmentRef, ManagedLaspInstance } from "../model/laspHubTypes"

type ComposerBarProps = {
  instances: ManagedLaspInstance[]
  pinnedTargetInstanceId: string | null
  maxAttachments: number
  maxAttachmentTotalBytes: number
  sending: boolean
  onClearPinnedTarget: () => void
  onPinTarget: (instanceId: string | null) => void
  onSubmit: (payload: {
    content: string
    targetInstanceId: string | null
    attachmentIds: string[]
  }) => Promise<void>
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result ?? ""))
    reader.onerror = () => reject(new Error(`读取文件失败: ${file.name}`))
    reader.readAsDataURL(file)
  })
}

export function ComposerBar({
  instances,
  pinnedTargetInstanceId,
  maxAttachments,
  maxAttachmentTotalBytes,
  sending,
  onClearPinnedTarget,
  onPinTarget,
  onSubmit,
}: ComposerBarProps) {
  const [text, setText] = useState("")
  const [attachments, setAttachments] = useState<HubAttachmentRef[]>([])
  const [uploading, setUploading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [activePickerIdx, setActivePickerIdx] = useState(0)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)

  const pinnedInstance = useMemo(
    () =>
      pinnedTargetInstanceId
        ? instances.find((i) => !i.deleted && i.instance_id === pinnedTargetInstanceId) ?? null
        : null,
    [instances, pinnedTargetInstanceId],
  )

  const leadingAtQuery = useMemo(
    () => (pinnedInstance ? null : extractLeadingAtQuery(text)),
    [pinnedInstance, text],
  )

  const candidates = useMemo(() => {
    if (leadingAtQuery === null) return []
    return filterAtMentionCandidates(leadingAtQuery, instances)
  }, [leadingAtQuery, instances])

  useEffect(() => {
    setActivePickerIdx(0)
  }, [leadingAtQuery])

  useEffect(() => {
    if (pinnedTargetInstanceId) {
      textareaRef.current?.focus()
    }
  }, [pinnedTargetInstanceId])

  const liveDispatchPreview = useMemo(
    () => resolveLeadingAtCommand(text, instances, pinnedTargetInstanceId),
    [text, instances, pinnedTargetInstanceId],
  )

  function handleSelectCandidate(inst: ManagedLaspInstance) {
    onPinTarget(inst.instance_id)
    setText("")
    setErrorMsg(null)
    textareaRef.current?.focus()
  }

  async function handleFilesChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ""
    if (files.length === 0) return
    setErrorMsg(null)
    if (attachments.length + files.length > maxAttachments) {
      setErrorMsg(`单条消息最多附带 ${maxAttachments} 个附件。`)
      return
    }
    const existingBytes = attachments.reduce((sum, a) => sum + (a.size_bytes ?? 0), 0)
    const incomingBytes = files.reduce((sum, f) => sum + f.size, 0)
    if (existingBytes + incomingBytes > maxAttachmentTotalBytes) {
      setErrorMsg(`附件总大小不能超过 ${formatBytes(maxAttachmentTotalBytes)}。`)
      return
    }
    setUploading(true)
    try {
      const uploaded: HubAttachmentRef[] = []
      for (const file of files) {
        const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
        const isImage = file.type.startsWith("image/")
        if (!isPdf && !isImage) {
          throw new Error(`仅支持图片或 PDF 附件：${file.name}`)
        }
        const b64 = await fileToBase64(file)
        const ref = await uploadLaspHubAttachment({
          kind: isPdf ? "pdf" : "image",
          name: file.name,
          mime_type: file.type || (isPdf ? "application/pdf" : null),
          base64_content: b64,
        })
        uploaded.push(ref)
      }
      setAttachments((prev) => [...prev, ...uploaded])
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "上传附件失败")
    } finally {
      setUploading(false)
    }
  }

  async function triggerSend() {
    setErrorMsg(null)
    const dispatch = resolveLeadingAtCommand(text, instances, pinnedTargetInstanceId)
    if (dispatch.mode === "invalid_at") {
      setErrorMsg(dispatch.error)
      return
    }
    if (!dispatch.body.trim() && attachments.length === 0) {
      return
    }
    const attachmentIds = attachments
      .map((a) => a.attachment_id)
      .filter((id): id is string => Boolean(id))

    try {
      await onSubmit({
        content: dispatch.mode === "direct" ? dispatch.body : text.trim(),
        targetInstanceId: dispatch.mode === "direct" ? dispatch.targetInstanceId : null,
        attachmentIds,
      })
      setText("")
      setAttachments([])
      onClearPinnedTarget()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "发送失败")
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (leadingAtQuery !== null && candidates.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault()
        setActivePickerIdx((idx) => (idx + 1) % candidates.length)
        return
      }
      if (event.key === "ArrowUp") {
        event.preventDefault()
        setActivePickerIdx((idx) => (idx - 1 + candidates.length) % candidates.length)
        return
      }
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault()
        handleSelectCandidate(candidates[activePickerIdx] ?? candidates[0])
        return
      }
    }
    if (event.key === "Backspace" && text === "" && pinnedInstance) {
      event.preventDefault()
      onClearPinnedTarget()
      return
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault()
      void triggerSend()
    }
  }

  return (
    <div className="relative border-t border-app-border/80 bg-app-surface px-4 py-3">
      {/* 最开头 `@` 命令式候选弹层 */}
      {leadingAtQuery !== null && (
        <div
          className={cn(
            themeClassNames.form.popup,
            "absolute bottom-full left-4 right-4 mb-2 max-h-60 overflow-y-auto",
          )}
        >
          <div className="px-2.5 py-1 text-[11px] font-medium text-app-muted">
            选择直发目标会话实例（发送时自动剥离开头 `@` 标记，不经过路由管家）
          </div>
          {candidates.length === 0 ? (
            <div className="px-2.5 py-2 text-xs text-app-muted">无匹配的受管会话实例</div>
          ) : (
            candidates.map((inst, idx) => (
              <button
                key={inst.instance_id}
                type="button"
                onClick={() => handleSelectCandidate(inst)}
                className={cn(
                  themeClassNames.form.option,
                  "flex w-full items-center justify-between gap-2 text-xs",
                  idx === activePickerIdx && themeClassNames.form.optionActive,
                )}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <AtSign size={12} className="shrink-0 text-app-accent" />
                  <span className="truncate font-medium text-app-primary">
                    {instanceDisplayName(inst)}
                  </span>
                  <span className="truncate rounded bg-app-surface-muted px-1.5 py-0.5 text-[10px] text-app-secondary">
                    {shortWorkspaceName(inst.workspace_path)}
                  </span>
                </div>
                <span className="shrink-0 font-mono text-[10px] text-app-muted">
                  {inst.client_id} · #{instanceShortTag(inst.instance_id)}
                </span>
              </button>
            ))
          )}
        </div>
      )}

      {errorMsg && <div className={cn(themeClassNames.state.dangerAlert, "mb-2")}>{errorMsg}</div>}

      {/* 路由模式提示条 + 锁定 `@target` 标签 */}
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-1.5">
          {pinnedInstance ? (
            <span className="inline-flex items-center gap-1 rounded-md border border-app-accent-muted/60 bg-app-selected px-2 py-0.5 font-medium text-app-accent">
              <AtSign size={11} />
              <span>
                {instanceDisplayName(pinnedInstance)} ({shortWorkspaceName(pinnedInstance.workspace_path)})
              </span>
              <button
                type="button"
                onClick={onClearPinnedTarget}
                aria-label="取消 @ 目标"
                className="ml-0.5 rounded p-0.5 hover:bg-app-surface/70"
              >
                <X size={11} />
              </button>
            </span>
          ) : liveDispatchPreview.mode === "direct" ? (
            <span className="inline-flex items-center gap-1 text-app-accent">
              <AtSign size={11} />
              <span>开头 @ 命令：将直发目标实例并剥离前缀</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-app-muted">
              <Route size={11} />
              <span>当前将发往「全局消息路由管家」（输入开头 `@` 可直发特定会话）</span>
            </span>
          )}
        </div>
        <span className="tabular-nums text-app-subtle">Enter 发送 · Shift+Enter 换行</span>
      </div>

      {/* 待发送附件预览 */}
      {attachments.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-1.5">
          {attachments.map((att, idx) => (
            <span
              key={`${att.attachment_id ?? att.name}-${idx}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-app-border bg-app-surface-muted px-2 py-1 text-xs text-app-secondary"
            >
              {att.kind === "pdf" ? <FileText size={12} /> : <Paperclip size={12} />}
              <span className="max-w-36 truncate">{att.name}</span>
              <button
                type="button"
                onClick={() =>
                  setAttachments((prev) => prev.filter((_, i) => i !== idx))
                }
                aria-label="移除附件"
                className="text-app-muted hover:text-app-danger"
              >
                <X size={12} />
              </button>
            </span>
          ))}
        </div>
      )}

      {/* 输入与动作区 */}
      <div className="flex items-end gap-2">
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="image/*,.pdf,application/pdf"
          className="hidden"
          onChange={handleFilesChange}
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={uploading || sending || attachments.length >= maxAttachments}
          title="添加图片或 PDF 附件（最多 4 个，合计不超过 2 MiB）"
          className={cn(themeClassNames.button.secondary, "h-9 shrink-0 px-2.5")}
        >
          <Paperclip size={14} />
        </button>
        <textarea
          ref={textareaRef}
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={
            pinnedInstance
              ? `直接对 @${instanceDisplayName(pinnedInstance)} 说话（自动剥离 @ 前缀）...`
              : "输入指令（开头输入 `@` 直发指定实例；否则交由全局消息路由管家调度）..."
          }
          className={cn(
            themeClassNames.form.textarea,
            "max-h-40 min-h-[42px] flex-1 resize-y px-3 py-2 text-sm leading-snug",
          )}
        />
        <button
          type="button"
          disabled={sending || uploading || (!text.trim() && attachments.length === 0)}
          onClick={() => void triggerSend()}
          className={cn(themeClassNames.button.primary, "h-9 shrink-0 gap-1.5 px-3.5")}
        >
          <Send size={13} />
          <span>{sending ? "发送中" : "发送"}</span>
        </button>
      </div>
    </div>
  )
}
