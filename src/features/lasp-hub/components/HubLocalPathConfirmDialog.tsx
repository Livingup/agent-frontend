import { AlertTriangle, Check, Copy, ExternalLink, FileText, X } from "lucide-react"
import { useEffect, useState } from "react"
import { createPortal } from "react-dom"

import { themeClassNames } from "@/shared/theme/classes"

export type PendingLocalFileLink = {
  filePath: string
  rawHref: string
}

function extractLineAnchor(rawHref: string): string | null {
  const hashIdx = rawHref.indexOf("#")
  if (hashIdx === -1) return null
  const fragment = rawHref.slice(hashIdx + 1).trim()
  return fragment ? `#${fragment}` : null
}

/**
 * 聚合面板本地文件路径点击确认弹窗。
 *
 * 遵守 Zero Shared Disk 原则：点击来自受管客户端消息的 `file://` 或本地路径链接时，
 * 绝不静默打开本机文件，而是先展示完整路径与跨机同名风险提示，由用户显式选择
 * 「复制路径」或（仅 Electron 桌面端）「在本机打开」。
 */
export function HubLocalPathConfirmDialog({
  target,
  onClose,
}: {
  target: PendingLocalFileLink
  onClose: () => void
}) {
  const [copied, setCopied] = useState(false)
  const [opening, setOpening] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const lineAnchor = extractLineAnchor(target.rawHref)
  const desktopBridge = typeof window !== "undefined" ? window.spreadDesktop : undefined
  const canOpenLocally = Boolean(
    desktopBridge?.isElectron && typeof desktopBridge.openSystemPath === "function",
  )

  useEffect(() => {
    const handleKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", handleKeyDown)
    return () => window.removeEventListener("keydown", handleKeyDown)
  }, [onClose])

  const handleCopyPath = async () => {
    setErrorMessage(null)
    try {
      if (!navigator?.clipboard?.writeText) {
        setErrorMessage("当前环境不支持剪贴板写入，请手动选中上方路径复制。")
        return
      }
      await navigator.clipboard.writeText(target.filePath)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch (error) {
      setErrorMessage(error instanceof Error ? `复制路径失败：${error.message}` : "复制路径失败，请手动选中复制。")
    }
  }

  const handleOpenLocally = async () => {
    if (!desktopBridge?.openSystemPath || opening) return
    setOpening(true)
    setErrorMessage(null)
    try {
      const openResult = await desktopBridge.openSystemPath(target.filePath)
      if (openResult?.ok) {
        onClose()
        return
      }
      if (typeof desktopBridge.revealSystemPath === "function") {
        const revealResult = await desktopBridge.revealSystemPath(target.filePath)
        if (revealResult?.ok) {
          onClose()
          return
        }
        setErrorMessage(revealResult?.error || openResult?.error || "本机未找到该文件或无法打开。")
        return
      }
      setErrorMessage(openResult?.error || "本机未找到该文件或无法打开。")
    } catch (error) {
      setErrorMessage(error instanceof Error ? `打开失败：${error.message}` : "打开本地文件失败。")
    } finally {
      setOpening(false)
    }
  }

  return createPortal(
    <div
      className={`fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-[1px] ${themeClassNames.layout.modalOverlay}`}
      role="dialog"
      aria-modal="true"
      aria-label="确认是否在本机打开文件"
    >
      <button
        type="button"
        aria-label="关闭本地路径确认弹窗"
        className="absolute inset-0 cursor-default"
        onClick={onClose}
      />
      <div className="relative z-10 w-full max-w-[500px] overflow-hidden rounded-2xl border border-app-border bg-app-surface text-app-primary shadow-card">
        <div className="flex items-center justify-between gap-3 border-b border-app-border/80 px-5 py-3.5">
          <div className="flex items-center gap-2 text-sm font-semibold text-app-primary">
            <FileText size={16} className="shrink-0 text-app-accent" />
            <span>本地文件路径</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭弹窗"
            className={`${themeClassNames.button.icon} size-7`}
          >
            <X size={15} />
          </button>
        </div>

        <div className="space-y-3 px-5 py-4">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2 text-xs text-app-muted">
              <span>文件路径</span>
              {lineAnchor && <span className={themeClassNames.badge.neutral}>{lineAnchor}</span>}
            </div>
            <div className={`${themeClassNames.code.block} select-all break-all`}>
              {target.filePath}
            </div>
          </div>

          <div className={`${themeClassNames.state.warningAlert} flex items-start gap-2 leading-relaxed`}>
            <AlertTriangle size={14} className="mt-0.5 shrink-0" />
            <span>
              该路径来自受管客户端回复。若该会话运行在远程机器上，本机可能不存在该文件，或存在同名但内容不同的文件，请确认后再决定是否在本机打开。
            </span>
          </div>

          {errorMessage && (
            <div className={themeClassNames.state.dangerAlert}>
              {errorMessage}
            </div>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-app-border/80 bg-app-shell/60 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className={themeClassNames.button.secondary}
          >
            取消
          </button>
          <button
            type="button"
            onClick={() => void handleCopyPath()}
            className={`${themeClassNames.button.secondary} gap-1.5`}
          >
            {copied ? <Check size={14} /> : <Copy size={14} />}
            <span>{copied ? "已复制" : "复制路径"}</span>
          </button>
          {canOpenLocally && (
            <button
              type="button"
              disabled={opening}
              onClick={() => void handleOpenLocally()}
              className={`${themeClassNames.button.primary} gap-1.5`}
            >
              <ExternalLink size={14} />
              <span>{opening ? "正在打开..." : "在本机打开"}</span>
            </button>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
