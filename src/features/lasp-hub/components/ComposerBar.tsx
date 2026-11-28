import {
  ChevronDown,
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
  type KeyboardEvent,
} from "react"

import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  clientProductDisplayName,
  extractLeadingAtQuery,
  filterAtMentionCandidates,
  formatBytes,
  formatInstanceStateLabel,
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
    if (pinnedTargetInstanceId) {
      textareaRef.current?.focus()
    }
  }, [pinnedTargetInstanceId])

  useEffect(() => {
    if (!draftRestore) return
    setErrorMsg(null)
    setText((prev) =>
      prev.trim() && draftRestore.raw_content.trim()
        ? `${prev}\n${draftRestore.raw_content}`
        : draftRestore.raw_content || prev,
    )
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
  }, [draftRestore, maxAttachments, onConsumeDraftRestore])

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
        const ref = await onUploadAttachment({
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

  const canSubmit = !sending && !uploading && Boolean(text.trim() || attachments.length > 0)

  return (
    <div className="relative w-full">
        {/* 最开头 `@` / `/` 触发会话选择浮层（每行不添加 `@` 前缀） */}
        {leadingCommandQuery !== null && (
          <div className="absolute bottom-full left-0 z-30 mb-2.5 w-full max-w-[520px] overflow-hidden rounded-2xl border border-app-border bg-app-surface p-1.5 shadow-xl shadow-app-overlay/15">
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
          className={cn(
            "border border-app-border bg-app-surface px-3.5 pb-2.5 pt-3 shadow-card transition focus-within:border-app-border-strong",
            flushTop ? "rounded-b-2xl rounded-t-none border-t-app-border/75" : "rounded-2xl",
          )}
        >
          {errorMsg && <div className={cn(themeClassNames.state.dangerAlert, "mb-2")}>{errorMsg}</div>}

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
          <div className="min-h-[56px] px-0.5">
            {pinnedInstance && (
              <span className="mb-1.5 mr-2 inline-flex h-6 items-center gap-1 rounded-md bg-app-selected px-2 text-xs font-semibold text-app-accent">
                <span>@{instanceDisplayName(pinnedInstance)}</span>
                <span className="font-normal text-app-muted">
                  · {shortWorkspaceName(pinnedInstance.workspace_path)}
                </span>
                <button
                  type="button"
                  onClick={onClearPinnedTarget}
                  aria-label="取消 @ 目标"
                  className="ml-0.5 rounded p-0.5 text-app-muted transition hover:text-app-primary"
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
              placeholder={
                pinnedInstance
                  ? `继续输入发往「${instanceDisplayName(pinnedInstance)}」的内容…`
                  : "直接输入指令由路由管家判断分配，或在最开头输入 @ / 选择已有会话直发…"
              }
              className="w-full resize-none bg-transparent text-sm leading-relaxed text-app-primary outline-none placeholder:text-app-subtle"
            />
          </div>

          {/* 底部工具条：左下角 + 附件与无框平铺策略选择器，右下角发送 */}
          <div className="mt-1.5 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-1.5">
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
                aria-label="添加图片或 PDF 附件"
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-45"
              >
                {uploading ? <Loader2 size={15} className="animate-spin" /> : <Plus size={16} />}
              </button>

              {/* 扁平无圆角背景框的管家策略选择器（全局唯一入口） */}
              <div
                className={cn(
                  "relative inline-flex h-7 shrink-0 items-center gap-1.5 px-1.5 text-xs transition",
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
                  className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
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
              className="inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl bg-app-accent px-3.5 text-xs font-medium text-white shadow-sm transition hover:bg-app-accent-hover disabled:cursor-not-allowed disabled:opacity-45"
            >
              {sending ? <Loader2 size={13} className="animate-spin" /> : <Send size={13} />}
              <span>{sending ? "发送中" : "发送"}</span>
            </button>
          </div>
        </div>
    </div>
  )
}
