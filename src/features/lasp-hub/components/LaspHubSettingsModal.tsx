import { X } from "lucide-react"
import { useEffect } from "react"
import { createPortal } from "react-dom"

import { cn, themeClassNames } from "@/shared/theme/classes"

type LaspHubSettingsModalProps = {
  open: boolean
  discoveryUrl: string
  apiKey: string | null
  apiKeyPreview: string
  loading: boolean
  rotating: boolean
  errorMessage: string | null
  onClose: () => void
  onCopy: (value: string, label: string) => void
  onRotateKey: () => void
}

export function LaspHubSettingsModal({
  open,
  discoveryUrl,
  apiKey,
  apiKeyPreview,
  loading,
  rotating,
  errorMessage,
  onClose,
  onCopy,
  onRotateKey,
}: LaspHubSettingsModalProps) {
  useEffect(() => {
    if (!open) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [open, onClose])

  if (!open || typeof document === "undefined") return null

  const displayKey = apiKey || apiKeyPreview || "尚未生成密钥"

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-app-overlay/45 p-4 backdrop-blur-sm"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="LASP 接入凭据"
        className="w-full max-w-[480px] overflow-hidden rounded-2xl border border-app-border bg-app-surface text-app-primary shadow-2xl shadow-app-overlay/25"
      >
        <div className="flex items-start justify-between gap-4 border-b border-app-border/60 px-6 pb-4 pt-5">
          <div>
            <h2 className="text-[15px] font-semibold leading-snug text-app-primary">
              LASP 接入凭据
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-app-muted">
              外部 Agent 客户端接入本机注册中心时使用以下发现地址与密钥。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭"
            className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary"
          >
            <X size={16} />
          </button>
        </div>

        <div className="space-y-4 px-6 py-5">
          {errorMessage && (
            <div className={themeClassNames.state.dangerAlert}>{errorMessage}</div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-app-secondary">
              Hub 发现地址（/.well-known/lasp）
            </label>
            <div className="flex items-center gap-2">
              <div
                title={discoveryUrl}
                className="flex h-9 min-w-0 flex-1 items-center truncate rounded-lg border border-app-border bg-app-shell px-3 font-mono text-xs text-app-secondary"
              >
                {discoveryUrl}
              </div>
              <button
                type="button"
                onClick={() => onCopy(discoveryUrl, "发现地址")}
                className={cn(
                  themeClassNames.button.secondary,
                  "h-9 shrink-0 whitespace-nowrap px-3 text-xs",
                )}
              >
                复制
              </button>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-app-secondary">
              Hub API Key（非本机回环客户端接入校验）
            </label>
            <div className="flex items-center gap-2">
              <div
                title={apiKey ?? undefined}
                className="flex h-9 min-w-0 flex-1 items-center truncate rounded-lg border border-app-border bg-app-shell px-3 font-mono text-xs text-app-secondary"
              >
                {loading ? "加载中..." : displayKey}
              </div>
              <button
                type="button"
                disabled={loading || !apiKey}
                onClick={() => onCopy(apiKey ?? "", "Hub API Key")}
                className={cn(
                  themeClassNames.button.secondary,
                  "h-9 shrink-0 whitespace-nowrap px-3 text-xs",
                )}
              >
                复制
              </button>
              <button
                type="button"
                disabled={loading || rotating}
                onClick={onRotateKey}
                className={cn(
                  themeClassNames.button.secondary,
                  "h-9 shrink-0 whitespace-nowrap px-3 text-xs",
                )}
              >
                {rotating ? "轮换中" : "轮换密钥"}
              </button>
            </div>
          </div>

          <p className="text-[11.5px] leading-relaxed text-app-muted">
            本机受管客户端与回环应用（127.0.0.1）默认自动直连内置 Hub，无需手工配置或开关；仅局域网或远程客户端连入时强制校验上述 API Key。
          </p>
        </div>
      </div>
    </div>,
    document.body,
  )
}
