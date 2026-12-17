import {
  ChevronDown,
  Compass,
  FileText,
  Loader2,
  Paperclip,
  Plus,
  Send,
  X,
} from "lucide-react"
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent,
  type RefObject,
} from "react"

import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  classifyComposerIncomingFiles,
  clientProductDisplayName,
  extractLeadingAtQuery,
  filterAtMentionCandidates,
  formatInstanceStateLabel,
  insertComposerTextAtRange,
  instanceDisplayName,
  resolveLeadingAtCommand,
  shortWorkspaceName,
} from "../model/laspHubRules"
import type {
  HubAttachmentRef,
  HubComposerDraftRestore,
  ManagedLaspInstance,
} from "../model/laspHubTypes"

type ComposerBarProps = {
  mobile: boolean
  textareaRef: RefObject<HTMLTextAreaElement>
  instances: ManagedLaspInstance[]
  pinnedTargetInstanceId: string | null
  policies: Array<{ policy_group_id: string; name?: string | null }>
  routerPolicyGroupId: string
  maxAttachments: number
  maxAttachmentTotalBytes: number
  sending: boolean
  flushTop?: boolean
  draftRestore?: (HubComposerDraftRestore & { nonce: number }) | null
  onConsumeDraftRestore?: () => void
  onSelectRouterPolicy: (policyGroupId: string) => void
  onUploadAttachment: (body: {
    kind: "image" | "pdf"
    name: string
    mime_type?: string | null
    base64_content: string
  }) => Promise<HubAttachmentRef>
  onClearPinnedTarget: () => void
  onPinTarget: (instanceId: string | null) => void
  onSubmit: (payload: {
    content: string
    routerInstruction?: string | null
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

function decodeFileUriToPath(uri: string): string | null {
  const trimmed = uri.trim()
  if (!/^file:\/\//i.test(trimmed)) return null
  try {
    const parsed = new URL(trimmed)
    let p = decodeURIComponent(parsed.pathname || "")
    if (/^\/[A-Za-z]:[/\\]/.test(p)) {
      p = p.slice(1).replace(/\//g, "\\")
    }
    return p || null
  } catch {
    return null
  }
}

async function resolveDroppedOrPastedFilePath(file: File): Promise<{ text: string; isAbsolutePath: boolean }> {
  const bridge = window.spreadDesktop
  try {
    const directPath = await bridge?.getFilePath?.(file)
    if (typeof directPath === "string" && directPath.trim()) {
      return { text: directPath.trim(), isAbsolutePath: true }
    }
    const uri = await bridge?.getFileUri?.(file)
    if (typeof uri === "string" && uri.trim()) {
      const decoded = decodeFileUriToPath(uri)
      if (decoded) return { text: decoded, isAbsolutePath: true }
    }
  } catch {
    // 降级为文件名文本
  }
  return { text: file.name || "未命名文件", isAbsolutePath: false }
}

function extractClipboardFiles(clipboardData: DataTransfer | null): File[] {
  if (!clipboardData) return []
  const direct = Array.from(clipboardData.files ?? [])
  if (direct.length > 0) return direct
  const items = Array.from(clipboardData.items ?? [])
  const fallback: File[] = []
  for (const item of items) {
    if (item.kind !== "file") continue
    const file = item.getAsFile()
    if (file) fallback.push(file)
  }
  return fallback
}

export function ComposerBar({
  mobile,
  textareaRef,
  instances,
  pinnedTargetInstanceId,
  policies,
  routerPolicyGroupId,
  maxAttachments,
  maxAttachmentTotalBytes,
  sending,
  flushTop = false,
  draftRestore,
  onConsumeDraftRestore,
  onSelectRouterPolicy,
  onUploadAttachment,
  onClearPinnedTarget,
  onPinTarget,
  onSubmit,
}: ComposerBarProps) {
  const [text, setText] = useState("")
  const [routerInstruction, setRouterInstruction] = useState("")
  const [attachments, setAttachments] = useState<HubAttachmentRef[]>([])
  const [uploading, setUploading] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [noticeMsg, setNoticeMsg] = useState<string | null>(null)
  const [isDragOver, setIsDragOver] = useState(false)
  const [activePickerIdx, setActivePickerIdx] = useState(0)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const textRef = useRef(text)
  textRef.current = text
  const attachmentsRef = useRef(attachments)
  attachmentsRef.current = attachments
  const noticeTimerRef = useRef<number | null>(null)

  const showNotice = (message: string) => {
    setNoticeMsg(message)
    if (noticeTimerRef.current !== null) {
      window.clearTimeout(noticeTimerRef.current)
    }
    noticeTimerRef.current = window.setTimeout(() => {
      setNoticeMsg(null)
      noticeTimerRef.current = null
    }, 3200)
  }

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current !== null) {
        window.clearTimeout(noticeTimerRef.current)
      }
    }
  }, [])

  const pinnedInstance = useMemo(
    () =>
      pinnedTargetInstanceId
        ? instances.find((i) => !i.deleted && i.instance_id === pinnedTargetInstanceId) ?? null
        : null,
    [instances, pinnedTargetInstanceId],
  )

  const leadingCommandQuery = useMemo(
    () => (pinnedInstance ? null : extractLeadingAtQuery(text)),
    [pinnedInstance, text],
  )

  const candidates = useMemo(() => {
    if (leadingCommandQuery === null) return []
    return filterAtMentionCandidates(leadingCommandQuery, instances)
  }, [leadingCommandQuery, instances])

  const selectedPolicy = useMemo(
    () => policies.find((p) => p.policy_group_id === routerPolicyGroupId) ?? null,
    [policies, routerPolicyGroupId],
  )
  const selectedPolicyLabel = selectedPolicy
    ? (selectedPolicy.name ?? selectedPolicy.policy_group_id)
    : routerPolicyGroupId || "选择管家策略"

  useEffect(() => {
    setActivePickerIdx(0)
  }, [leadingCommandQuery])

  useEffect(() => {
    if (!draftRestore) return
    setErrorMsg(null)
    setText((prev) =>
      prev.trim() && draftRestore.raw_content.trim()
        ? `${prev}\n${draftRestore.raw_content}`
        : draftRestore.raw_content || prev,
    )
    if (draftRestore.router_instruction?.trim()) {
      const incomingInstr = draftRestore.router_instruction.trim()
      setRouterInstruction((prev) =>
        prev.trim() ? `${prev.trim()} ${incomingInstr}` : incomingInstr,
      )
    }
    if (draftRestore.attachments.length > 0) {
      setAttachments((prev) => {
        const merged = [...prev]
        for (const att of draftRestore.attachments) {
          if (merged.length >= maxAttachments) break
          if (
            att.attachment_id
            && merged.some((existing) => existing.attachment_id === att.attachment_id)
          ) {
            continue
          }
          merged.push(att)
        }
        return merged
      })
    }
    onConsumeDraftRestore?.()
    textareaRef.current?.focus()
  }, [draftRestore, maxAttachments, onConsumeDraftRestore, textareaRef])

  function handleSelectCandidate(inst: ManagedLaspInstance) {
    onPinTarget(inst.instance_id)
    setText("")
    setErrorMsg(null)
    textareaRef.current?.focus()
  }

  async function processIncomingFiles(files: File[]) {
    if (files.length === 0) return
    setErrorMsg(null)
    const currentAtts = attachmentsRef.current
    const existingBytes = currentAtts.reduce((sum, a) => sum + (a.size_bytes ?? 0), 0)
    const plan = classifyComposerIncomingFiles(files, {
      currentAttachmentCount: currentAtts.length,
      currentAttachmentBytes: existingBytes,
      maxAttachments,
      maxAttachmentTotalBytes,
    })

    if (plan.pathFallbackIndices.length > 0) {
      const initialDraft = textRef.current
      const selStart = textareaRef.current?.selectionStart ?? initialDraft.length
      const selEnd = textareaRef.current?.selectionEnd ?? initialDraft.length
      const fallbackFiles = plan.pathFallbackIndices.map((idx) => files[idx])
      const resolvedRefs = await Promise.all(fallbackFiles.map(resolveDroppedOrPastedFilePath))
      const insertedBlock = resolvedRefs.map((ref) => ref.text).join("\n")
      const latestDraft = textRef.current
      const useSel = latestDraft === initialDraft
      const next = insertComposerTextAtRange(
        latestDraft,
        insertedBlock,
        useSel ? selStart : latestDraft.length,
        useSel ? selEnd : latestDraft.length,
      )
      setText(next.text)
      textRef.current = next.text
      const hasQuotaExceeded = plan.quotaExceededIndices.length > 0
      const hasFallbackNameOnly = resolvedRefs.some((ref) => !ref.isAbsolutePath)
      if (hasQuotaExceeded && hasFallbackNameOnly) {
        showNotice("部分图片/PDF 超出附件数量或大小上限，浏览器环境无法读取绝对路径，已插入文件名。")
      } else if (hasQuotaExceeded) {
        showNotice("部分图片/PDF 超出附件数量或大小上限，已转为本地路径插入输入框。")
      } else if (hasFallbackNameOnly) {
        showNotice("浏览器环境无法读取本机绝对路径，已插入文件名。")
      }
      window.requestAnimationFrame(() => {
        textareaRef.current?.focus()
        textareaRef.current?.setSelectionRange(next.cursorPosition, next.cursorPosition)
      })
    }

    if (plan.uploadableIndices.length === 0) return

    setUploading(true)
    try {
      const uploaded: HubAttachmentRef[] = []
      for (const idx of plan.uploadableIndices) {
        const file = files[idx]
        const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf")
        const fallbackName = file.name?.trim() || (isPdf ? "attachment.pdf" : "pasted-image.png")
        const b64 = await fileToBase64(file)
        const ref = await onUploadAttachment({
          kind: isPdf ? "pdf" : "image",
          name: fallbackName,
          mime_type: file.type || (isPdf ? "application/pdf" : "image/png"),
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

  async function handleFilesChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ""
    await processIncomingFiles(files)
  }

  function handlePaste(event: ClipboardEvent<HTMLTextAreaElement>) {
    const files = extractClipboardFiles(event.clipboardData)
    if (files.length === 0) return
    event.preventDefault()
    void processIncomingFiles(files)
  }

  function handleDragOver(event: DragEvent<HTMLDivElement>) {
    if (event.dataTransfer?.types?.includes("Files")) {
      event.preventDefault()
      if (!isDragOver) setIsDragOver(true)
    }
  }

  function handleDragLeave(event: DragEvent<HTMLDivElement>) {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragOver(false)
    }
  }

  function handleDrop(event: DragEvent<HTMLDivElement>) {
    setIsDragOver(false)
    const files = Array.from(event.dataTransfer?.files ?? [])
    if (files.length === 0) return
    event.preventDefault()
    void processIncomingFiles(files)
  }

  async function triggerSend() {
    setErrorMsg(null)
    setNoticeMsg(null)
    const dispatch = resolveLeadingAtCommand(text, instances, pinnedTargetInstanceId)
    if (dispatch.mode === "invalid_at") {
      setErrorMsg(dispatch.error)
      return
    }
    const cleanInstruction = dispatch.mode === "direct" ? "" : routerInstruction.trim()
    if (dispatch.mode === "direct") {
      if (!dispatch.body.trim() && attachments.length === 0) {
        return
      }
    } else if (!dispatch.body.trim() && attachments.length === 0 && !cleanInstruction) {
      return
    }
    const attachmentIds = attachments
      .map((a) => a.attachment_id)
      .filter((id): id is string => Boolean(id))

    try {
      await onSubmit({
        content: dispatch.mode === "direct" ? dispatch.body : text.trim(),
        routerInstruction: cleanInstruction || null,
        targetInstanceId: dispatch.mode === "direct" ? dispatch.targetInstanceId : null,
        attachmentIds,
      })
      setText("")
      if (dispatch.mode === "router") {
        setRouterInstruction("")
      }
      setAttachments([])
      onClearPinnedTarget()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "发送失败")
    }
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (leadingCommandQuery !== null && candidates.length > 0) {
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

  const canSubmit =
    !sending
    && !uploading
    && Boolean(
      text.trim()
      || attachments.length > 0
      || (!pinnedInstance && routerInstruction.trim()),
    )

  return (
    <div className="relative w-full">
        {/* 最开头 `@` / `/` 触发会话选择浮层（每行不添加 `@` 前缀） */}
        {leadingCommandQuery !== null && (
          <div className={cn(
            "absolute bottom-full left-0 z-30 mb-2.5 w-full max-w-[520px] rounded-2xl border border-app-border bg-app-surface p-1.5 shadow-xl shadow-app-overlay/15",
            mobile ? "max-h-[clamp(44px,calc(var(--hub-height)-285px),300px)] overflow-y-auto overscroll-contain" : "overflow-hidden",
          )}>
            <div className="mb-1 flex items-center justify-between border-b border-app-border/60 px-2.5 py-1.5 text-[11px] text-app-muted">
              <span>选择直发目标会话（直接注入该会话，不唤醒路由管家）</span>
              <span className="shrink-0">↑↓ 切换 · Enter 锁定</span>
            </div>
            <div className="max-h-60 space-y-0.5 overflow-y-auto">
              {candidates.length === 0 ? (
                <div className="px-3 py-2 text-xs text-app-muted">无匹配的受管会话实例</div>
              ) : (
                candidates.map((inst, idx) => {
                  const selected = idx === activePickerIdx
                  const stateMeta = formatInstanceStateLabel(inst.state)
                  const product = clientProductDisplayName(inst.client_type, inst.client_id)
                  const projectShort = shortWorkspaceName(inst.workspace_path)
                  return (
                    <button
                      key={inst.instance_id}
                      type="button"
                      onClick={() => handleSelectCandidate(inst)}
                      className={cn(
                        "flex h-9 w-full items-center justify-between gap-3 rounded-lg px-2.5 text-left text-xs transition",
                        selected
                          ? "bg-app-selected text-app-primary"
                          : "text-app-secondary hover:bg-app-surface-hover",
                      )}
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="truncate font-semibold text-app-primary">
                          {instanceDisplayName(inst)}
                        </span>
                        <span className="truncate text-[11.5px] text-app-muted">
                          {product} · {projectShort}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-2 text-[11px] text-app-muted">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 whitespace-nowrap",
                            inst.state === "executing" && "font-medium text-app-accent",
                          )}
                        >
                          {inst.state === "executing" && (
                            <span className="size-1.5 rounded-full bg-app-accent" />
                          )}
                          {stateMeta.label}
                        </span>
                        {selected && (
                          <kbd className="rounded border border-app-border bg-app-surface px-1.5 py-0.5 text-[10px] font-normal text-app-secondary">
                            Enter
                          </kbd>
                        )}
                      </div>
                    </button>
                  )
                })
              )}
            </div>
          </div>
        )}

        {/* 悬浮白底统一输入容器（上方紧贴等待队列时顶部扁平无缝衔接） */}
        <div
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={cn(
            "overflow-hidden border border-app-border bg-app-surface shadow-card transition focus-within:border-app-border-strong",
            isDragOver && "border-app-accent ring-2 ring-app-accent/15",
            flushTop ? "rounded-b-2xl rounded-t-none border-t-app-border/75" : "rounded-2xl",
          )}
        >
          {/* 顶部常驻紧凑单行「路由指令（可选）」栏；@直发锁定时自动置灰禁用 */}
          <div
            className={cn(
              "flex h-[34px] items-center gap-2 border-b border-app-border/75 bg-app-shell px-3.5 transition",
              pinnedInstance && "opacity-60",
            )}
          >
            <Compass size={13.5} className="shrink-0 text-app-muted" />
            <span className="shrink-0 text-xs font-semibold text-app-primary">路由指令</span>
            <span className="shrink-0 rounded bg-app-surface px-1.5 py-0.5 text-[10.5px] font-medium text-app-muted">
              可选
            </span>
            <input
              type="text"
              value={pinnedInstance ? "" : routerInstruction}
              disabled={Boolean(pinnedInstance) || sending}
              onChange={(e) => setRouterInstruction(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault()
                  void triggerSend()
                }
              }}
              aria-label="路由指令（可选）"
              placeholder={
                pinnedInstance
                  ? "已锁定 @目标会话直发（不经路由管家，此处无需填写）"
                  : "可选：向路由管家说明如何路由、新建、或主动要求结束/删除会话（绝不发给目标 Agent）..."
              }
              className={cn("min-w-0 flex-1 bg-transparent text-app-primary outline-none placeholder:text-app-subtle disabled:cursor-not-allowed", mobile ? "text-base" : "text-xs")}
            />
            {!pinnedInstance && routerInstruction.trim() && (
              <button
                type="button"
                disabled={sending}
                onClick={() => setRouterInstruction("")}
                aria-label="清空路由指令"
                title="清空路由指令"
                className="inline-flex size-5 shrink-0 items-center justify-center rounded text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary"
              >
                <X size={12} />
              </button>
            )}
            {!pinnedInstance && (
              <span className="hidden shrink-0 whitespace-nowrap text-[11px] text-app-muted sm:inline">
                仅路由管家可见
              </span>
            )}
          </div>

          <div className={mobile ? "px-2 py-1.5" : "px-3.5 pb-2.5 pt-2.5"}>
          <div className={mobile ? "max-h-[clamp(34px,calc((var(--hub-height)-180px)*0.42),150px)] overflow-y-auto overscroll-contain break-words" : undefined}>
          {errorMsg && <div className={cn(themeClassNames.state.dangerAlert, "mb-2")}>{errorMsg}</div>}
          {noticeMsg && (
            <div className="mb-2 rounded-lg border border-app-border bg-app-shell px-3 py-2 text-xs text-app-secondary">
              {noticeMsg}
            </div>
          )}

          {attachments.length > 0 && (
            <div className="mb-2.5 flex flex-wrap gap-1.5">
              {attachments.map((att, idx) => (
                <span
                  key={`${att.attachment_id ?? att.name}-${idx}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-app-border bg-app-shell px-2 py-1 text-xs text-app-secondary"
                >
                  {att.kind === "pdf" ? <FileText size={12} /> : <Paperclip size={12} />}
                  <span className="max-w-36 truncate">{att.name}</span>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label="移除附件"
                    className="text-app-muted hover:text-app-danger"
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* 输入正文 + 可退格撤销的行内 `@会话` 锁定标记 */}
          <div className={cn("px-0.5", !mobile && "min-h-[56px]")}>
            {pinnedInstance && (
              <span className={cn("mb-1.5 inline-flex max-w-full items-center gap-1 rounded-md bg-app-selected px-2 text-xs font-semibold text-app-accent", mobile ? "h-11" : "mr-2 h-6")}>
                <span className="min-w-0 truncate">@{instanceDisplayName(pinnedInstance)}</span>
                <span className="min-w-0 truncate font-normal text-app-muted">
                  · {shortWorkspaceName(pinnedInstance.workspace_path)}
                </span>
                <button
                  type="button"
                  onClick={onClearPinnedTarget}
                  aria-label="取消 @ 目标"
                  className={cn("ml-0.5 shrink-0 rounded p-0.5 text-app-muted transition hover:text-app-primary", mobile && "inline-flex size-11 items-center justify-center")}
                >
                  <X size={11} />
                </button>
              </span>
            )}
            <textarea
              ref={textareaRef}
              rows={2}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={handleKeyDown}
              onPaste={handlePaste}
              placeholder={
                pinnedInstance
                  ? `继续输入发往「${instanceDisplayName(pinnedInstance)}」的内容…`
                  : "输入或粘贴图片/PDF/文件（或最开头输入 @ / 选择已有会话直发）..."
              }
              className={cn("w-full resize-none bg-transparent text-app-primary outline-none placeholder:text-app-subtle", mobile ? "block text-base leading-6" : "text-sm leading-relaxed")}
            />
          </div>
          </div>

          {/* 底部工具条：左下角 + 附件与无框平铺策略选择器，右下角发送 */}
          <div className={cn("flex items-center justify-between", mobile ? "mt-1 gap-1" : "mt-1.5 gap-3")}>
            <div className={cn("flex min-w-0 items-center", mobile ? "gap-0.5" : "gap-1.5")}>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                className="hidden"
                onChange={handleFilesChange}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading || sending}
                title="添加 PNG/JPEG/WebP 图片或 PDF 附件（最多 4 个，合计不超过 2 MiB；其他或超大文件将插入路径）"
                aria-label="添加图片、PDF 或文件路径"
                className={cn("inline-flex shrink-0 items-center justify-center rounded-md text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-45", mobile ? "size-11" : "size-7")}
              >
                {uploading ? <Loader2 size={15} className="animate-spin" /> : <Plus size={16} />}
              </button>

              {/* 扁平无圆角背景框的管家策略选择器（全局唯一入口） */}
              <div
                className={cn(
                  "relative inline-flex min-w-0 items-center gap-1.5 overflow-hidden px-1.5 text-xs transition",
                  mobile ? "h-11" : "h-7",
                  pinnedInstance ? "opacity-45" : "hover:opacity-85",
                  policies.length === 0 && "cursor-not-allowed opacity-50",
                )}
                title={
                  pinnedInstance
                    ? "当前已锁定目标会话直发（不经路由管家）"
                    : `路由管家 LLM 策略组：${selectedPolicyLabel}`
                }
              >
                <span className="max-w-[200px] truncate font-medium text-app-primary">
                  {selectedPolicyLabel}
                </span>
                <span className="shrink-0 text-app-muted">路由管家</span>
                <ChevronDown size={12} className="shrink-0 text-app-muted" aria-hidden />
                <select
                  value={routerPolicyGroupId}
                  onChange={(e) => onSelectRouterPolicy(e.target.value)}
                  disabled={policies.length === 0}
                  aria-label="切换路由管家 LLM 策略组"
                  className="absolute inset-0 h-full w-full min-w-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
                >
                  <option value="">选择管家策略</option>
                  {policies.map((policy) => (
                    <option key={policy.policy_group_id} value={policy.policy_group_id}>
                      {policy.name ?? policy.policy_group_id}
                    </option>
                  ))}
                </select>
              </div>

              {pinnedInstance && (
                <span className="hidden truncate text-[11px] text-app-muted sm:inline">
                  直发目标会话，不经路由管家（Backspace 取消）
                </span>
              )}
            </div>

            <button
              type="button"
              disabled={!canSubmit}
              onClick={() => void triggerSend()}
              className={cn(
                "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-app-accent px-3.5 text-xs font-medium text-white shadow-sm transition hover:bg-app-accent-hover disabled:cursor-not-allowed disabled:opacity-45",
                mobile ? "h-11 min-w-11" : "h-8",
              )}
            >
              {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
              <span>{sending ? "发送中" : "发送"}</span>
            </button>
          </div>
          </div>
        </div>
    </div>
  )
}
