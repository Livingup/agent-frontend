import { AlertCircle, Loader2, Save, Wifi } from "lucide-react"

import { cn, themeClassNames } from "@/shared/theme/classes"

export type LanAccessCardProps = {
  enabled: boolean
  savedEnabled: boolean
  activeHost: string
  configuredHost: string
  servicePort: number
  configPath: string
  restartRequired: boolean
  loading: boolean
  saving: boolean
  error: string | null
  onChange: (next: boolean) => void
  onSave: () => void
}

export function LanAccessCard({
  enabled,
  savedEnabled,
  activeHost,
  configuredHost,
  servicePort,
  configPath,
  restartRequired,
  loading,
  saving,
  error,
  onChange,
  onSave,
}: LanAccessCardProps) {
  const dirty = enabled !== savedEnabled
  const disabled = loading || saving

  return (
    <section className="mb-7 rounded-2xl border border-app-border/80 bg-app-surface/80 p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-sm font-medium text-app-primary">
            <Wifi size={15} />
            局域网访问
          </h2>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-app-secondary">
            开启后，同一局域网内的手机、平板或其他电脑可以用本机 IP 访问这个 Runtime。关闭时只监听 127.0.0.1，仅本机可访问。
          </p>
        </div>
        <span
          className={cn(
            "inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-xs",
            savedEnabled
              ? "border-app-success-border bg-app-success-surface text-app-success"
              : "border-app-border/80 text-app-secondary",
          )}
        >
          {savedEnabled ? "已开启" : "已关闭"}
        </span>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-app-border/70 bg-app-surface/60 px-4 py-3">
        <div className="min-w-0">
          <div className="text-sm text-app-primary">允许局域网设备访问</div>
          <div className="mt-0.5 text-xs leading-5 text-app-secondary">
            {enabled
              ? `保存后监听 0.0.0.0:${servicePort}，所有网卡都接受连接`
              : `仅监听 127.0.0.1:${servicePort}，其他设备无法连接`}
          </div>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="允许局域网设备访问"
          disabled={disabled}
          onClick={() => onChange(!enabled)}
          className={cn(
            "relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-app-accent-muted/30",
            enabled ? "border-app-accent bg-app-accent" : "border-app-border bg-app-surface-muted",
            disabled ? "cursor-not-allowed opacity-60" : "cursor-pointer",
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "inline-block size-4 rounded-full bg-white shadow-sm transition-transform",
              enabled ? "translate-x-6" : "translate-x-1",
            )}
          />
        </button>
      </div>

      {enabled ? (
        <div className="mt-3 rounded-xl border border-app-border/70 bg-app-surface/60 px-4 py-3">
          <div className="text-xs text-app-secondary">
            重启后端程序后，局域网内的手机、平板或其他电脑用浏览器访问：
          </div>
          <div className="mt-1.5 break-all font-mono text-sm text-app-primary">
            http://&lt;这台电脑的局域网 IP&gt;:{servicePort}
          </div>
          <div className="mt-1.5 text-xs leading-5 text-app-secondary">
            本机 IP 需要你在运行 Runtime 的这台电脑上自行确认（Windows 用 ipconfig，macOS 看网络设置）。Runtime 只能确定自己监听的端口，无法判断哪张网卡对端设备可达，所以不给出具体 IP。
          </div>
        </div>
      ) : null}

      {restartRequired ? (
        <div className={cn("mt-3 flex items-start gap-2", themeClassNames.state.warningAlert)}>
          <AlertCircle size={14} className="mt-0.5 shrink-0" />
          <span>
            配置已保存，但当前进程仍在监听 {activeHost}。需要重启后端程序（spread-ai-runtime）后才会切换到 {configuredHost}。
          </span>
        </div>
      ) : null}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!dirty || disabled}
          onClick={onSave}
          className={themeClassNames.button.primary}
        >
          {saving ? <Loader2 size={14} className="animate-spin" /> : <Save size={14} />}
          {saving ? "保存中…" : "保存设置"}
        </button>
        {dirty && !disabled ? <span className="text-xs text-app-secondary">有未保存的修改</span> : null}
        {error ? (
          <span className="inline-flex items-center gap-1 text-xs text-red-600">
            <AlertCircle size={13} />
            {error}
          </span>
        ) : null}
      </div>

      {configPath ? (
        <div className="mt-3 break-all font-mono text-xs text-app-secondary">{configPath}</div>
      ) : null}
    </section>
  )
}
