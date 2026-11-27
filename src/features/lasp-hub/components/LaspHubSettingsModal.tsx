import { KeyRound, RefreshCw, X } from "lucide-react"
import { useEffect, useState, type FormEvent } from "react"

import { DarkSelect } from "@/shared/components/DarkSelect"
import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  fetchLaspClientSettings,
  fetchLaspClientStatus,
  fetchLaspHubSettings,
  rotateLaspHubApiKey,
  updateLaspClientSettings,
  updateLaspHubSettings,
} from "../api/laspHubApi"
import type { LaspClientSettings, LaspClientStatus, LaspHubSettings } from "../model/laspHubTypes"

type LaspHubSettingsModalProps = {
  open: boolean
  policies: Array<{ policy_group_id: string; name?: string | null }>
  initialHubSettings: LaspHubSettings
  onClose: () => void
  onHubSettingsSaved: (next: LaspHubSettings) => void
}

export function LaspHubSettingsModal({
  open,
  policies,
  initialHubSettings,
  onClose,
  onHubSettingsSaved,
}: LaspHubSettingsModalProps) {
  const [hubPolicyId, setHubPolicyId] = useState(initialHubSettings.router_llm_policy_group_id ?? "")
  const [requireLoopbackKey, setRequireLoopbackKey] = useState(
    initialHubSettings.require_api_key_on_loopback,
  )
  const [hubApiKey, setHubApiKey] = useState<string | null>(initialHubSettings.api_key ?? null)
  const [hubPreview, setHubPreview] = useState(initialHubSettings.api_key_preview)

  const [clientSettings, setClientSettings] = useState<LaspClientSettings | null>(null)
  const [clientStatus, setClientStatus] = useState<LaspClientStatus | null>(null)
  const [clientEnabled, setClientEnabled] = useState(true)
  const [useLocalHub, setUseLocalHub] = useState(true)
  const [remoteUrl, setRemoteUrl] = useState("")
  const [remoteApiKey, setRemoteApiKey] = useState("")

  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [infoMsg, setInfoMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setErrorMsg(null)
    setInfoMsg(null)
    setHubPolicyId(initialHubSettings.router_llm_policy_group_id ?? "")
    setRequireLoopbackKey(initialHubSettings.require_api_key_on_loopback)
    setHubPreview(initialHubSettings.api_key_preview)
    let cancelled = false
    setLoading(true)
    Promise.all([
      fetchLaspHubSettings(true),
      fetchLaspClientSettings(false),
      fetchLaspClientStatus(),
    ])
      .then(([hubCfg, cliCfg, cliSt]) => {
        if (cancelled) return
        setHubPolicyId(hubCfg.router_llm_policy_group_id ?? "")
        setRequireLoopbackKey(hubCfg.require_api_key_on_loopback)
        setHubApiKey(hubCfg.api_key ?? null)
        setHubPreview(hubCfg.api_key_preview)
        setClientSettings(cliCfg)
        setClientEnabled(cliCfg.enabled)
        setUseLocalHub(cliCfg.use_local_hub)
        setRemoteUrl(cliCfg.registry_url ?? "")
        setRemoteApiKey("")
        setClientStatus(cliSt)
      })
      .catch((err) => {
        if (!cancelled) setErrorMsg(err instanceof Error ? err.message : "加载设置失败")
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, initialHubSettings])

  if (!open) return null

  async function handleRotateKey() {
    setErrorMsg(null)
    setInfoMsg(null)
    try {
      const next = await rotateLaspHubApiKey()
      setHubApiKey(next.api_key ?? null)
      setHubPreview(next.api_key_preview)
      onHubSettingsSaved(next)
      setInfoMsg("已轮换本机 LASP 注册中心 API Key。")
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "轮换 API Key 失败")
    }
  }

  async function handleSave(event: FormEvent) {
    event.preventDefault()
    setErrorMsg(null)
    setInfoMsg(null)
    setSaving(true)
    try {
      const [savedHub, savedCli, nextCliStatus] = await Promise.all([
        updateLaspHubSettings({
          router_llm_policy_group_id: hubPolicyId || null,
          require_api_key_on_loopback: requireLoopbackKey,
        }),
        updateLaspClientSettings({
          enabled: clientEnabled,
          use_local_hub: useLocalHub,
          registry_url: useLocalHub ? "" : remoteUrl.trim(),
          api_key: !useLocalHub && remoteApiKey.trim() ? remoteApiKey.trim() : undefined,
        }),
        fetchLaspClientStatus(),
      ])
      onHubSettingsSaved(savedHub)
      setClientSettings(savedCli)
      setClientStatus(nextCliStatus)
      setInfoMsg("设置已保存并立即生效。")
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "保存失败")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className={cn(
        "fixed inset-0 z-50 flex items-center justify-center p-4",
        themeClassNames.layout.modalOverlay,
      )}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        className={cn(themeClassNames.surface.panel, "w-full max-w-2xl overflow-hidden")}
        role="dialog"
        aria-modal="true"
        aria-label="LASP 注册中心与客户端设置"
      >
        <div className="flex items-center justify-between border-b border-app-border/80 px-5 py-3.5">
          <div>
            <h2 className="text-sm font-semibold text-app-primary">LASP 中心与客户端设置</h2>
            <p className="mt-0.5 text-xs text-app-muted">
              配置全局消息路由策略组、Hub 访问凭据，以及本机受管客户端接入目标。
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭设置弹窗"
            className={cn(themeClassNames.button.icon, "h-7 w-7")}
          >
            <X size={15} />
          </button>
        </div>

        <form onSubmit={handleSave} className="max-h-[75vh] space-y-5 overflow-y-auto px-5 py-4 text-xs">
          {errorMsg && <div className={themeClassNames.state.dangerAlert}>{errorMsg}</div>}
          {infoMsg && (
            <div className="rounded border border-app-success-border bg-app-success-surface px-3 py-2 text-xs text-app-success">
              {infoMsg}
            </div>
          )}

          <section className="space-y-3 rounded-xl border border-app-border/80 bg-app-surface-muted/40 p-4">
            <h3 className="font-semibold text-app-primary">内置 LASP 注册中心（Hub）</h3>

            <div>
              <label className="mb-1 block font-medium text-app-secondary">
                全局消息路由管家 LLM 策略组
              </label>
              <DarkSelect
                value={hubPolicyId}
                onChange={setHubPolicyId}
                options={[
                  { value: "", label: "暂未选择" },
                  ...policies.map((p) => ({
                    value: p.policy_group_id,
                    label: p.name ? `${p.name} (${p.policy_group_id})` : p.policy_group_id,
                  })),
                ]}
                placeholder="请选择 LLM 策略组"
                mono
              />
            </div>

            <div className="flex items-center justify-between gap-3 rounded-lg border border-app-border/70 bg-app-surface/75 px-3 py-2.5">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 font-medium text-app-secondary">
                  <KeyRound size={13} />
                  <span>Hub API Key（非本机回环访问强校验）</span>
                </div>
                <div className="mt-1 truncate font-mono text-[11px] text-app-muted">
                  {loading ? "加载中..." : hubApiKey || hubPreview || "未生成"}
                </div>
              </div>
              <button
                type="button"
                onClick={handleRotateKey}
                className={cn(themeClassNames.button.secondary, "shrink-0 gap-1 text-xs")}
              >
                <RefreshCw size={12} />
                <span>轮换密钥</span>
              </button>
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-app-secondary">
              <input
                type="checkbox"
                checked={requireLoopbackKey}
                onChange={(e) => setRequireLoopbackKey(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-app-border"
              />
              <span>本机回环（127.0.0.1）连接也强制验证 API Key</span>
            </label>
          </section>

          <section className="space-y-3 rounded-xl border border-app-border/80 bg-app-surface-muted/40 p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-semibold text-app-primary">本机 Spread AI 受管客户端（LASP Client）</h3>
              {clientStatus && (
                <span className="tabular-nums text-[11px] text-app-muted">
                  {clientStatus.connected ? "已连入" : "未连接"} · 已暴露 {clientStatus.exposed_agent_count} 个定义 · 纳管 {clientStatus.managed_count} 个会话
                </span>
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-app-secondary">
              <input
                type="checkbox"
                checked={clientEnabled}
                onChange={(e) => setClientEnabled(e.target.checked)}
                className="h-3.5 w-3.5 rounded border-app-border"
              />
              <span>启用 LASP Client（允许外部或本机 Hub 按已公开 Agent 按需创建会话）</span>
            </label>

            <div className="flex items-center gap-4 pt-1">
              <label className="flex cursor-pointer items-center gap-1.5 text-app-secondary">
                <input
                  type="radio"
                  name="lasp-client-target"
                  checked={useLocalHub}
                  onChange={() => setUseLocalHub(true)}
                />
                <span>自动连入本机内置 Hub（推荐）</span>
              </label>
              <label className="flex cursor-pointer items-center gap-1.5 text-app-secondary">
                <input
                  type="radio"
                  name="lasp-client-target"
                  checked={!useLocalHub}
                  onChange={() => setUseLocalHub(false)}
                />
                <span>接入外部 LASP Registry</span>
              </label>
            </div>

            {!useLocalHub && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block font-medium text-app-secondary">
                    Registry URL（非回环必须 HTTPS）
                  </label>
                  <input
                    value={remoteUrl}
                    onChange={(e) => setRemoteUrl(e.target.value)}
                    placeholder="https://hub.example.com"
                    className={cn(themeClassNames.form.input, "w-full px-2.5 py-1.5 font-mono text-xs")}
                  />
                </div>
                <div>
                  <label className="mb-1 block font-medium text-app-secondary">
                    外部 Registry API Key（留空保留旧值）
                  </label>
                  <input
                    type="password"
                    value={remoteApiKey}
                    onChange={(e) => setRemoteApiKey(e.target.value)}
                    placeholder={clientSettings?.api_key_configured ? "已配置（留空不改）" : "Bearer API Key"}
                    className={cn(themeClassNames.form.input, "w-full px-2.5 py-1.5 font-mono text-xs")}
                  />
                </div>
              </div>
            )}

            {clientStatus?.last_error && (
              <div className={themeClassNames.state.warningAlert}>
                最近连接提示：{clientStatus.last_error}
              </div>
            )}
          </section>

          <div className="flex items-center justify-end gap-2 border-t border-app-border/80 pt-3">
            <button type="button" onClick={onClose} className={themeClassNames.button.secondary}>
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className={themeClassNames.button.primary}
            >
              {saving ? "保存中..." : "保存设置"}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
