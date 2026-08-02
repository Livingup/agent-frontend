import { useCallback, useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronDown, ChevronUp, RefreshCw, ShieldCheck, Trash2 } from "lucide-react"

import {
  cancelCodexAuthAttempt,
  deleteCodexAccount,
  disableCodexAccount,
  enableCodexAccount,
  getCodexAuthAttempt,
  getCodexOperation,
  getCodexRouting,
  listCodexAccounts,
  pollCodexDeviceAuth,
  recoverCodexAccount,
  refreshCodexQuota,
  reorderCodexAccounts,
  startCodexBrowserAuth,
  startCodexDeviceAuth,
  submitCodexBrowserCallback,
  setCodexRouting,
  updateCodexAccount,
  type CodexAccount,
  type CodexDeviceAuthStart,
  type CodexDevicePoll,
  type CodexOperation,
} from "@/features/settings/settingsApi"
import { DarkSelect } from "@/shared/components/DarkSelect"
import { useAppConfirm, useAppNotification } from "@/shared/interaction/AppInteractionProvider"

const ACCOUNT_QUERY_KEY = ["codex-oauth", "accounts"] as const
const ROUTING_QUERY_KEY = ["codex-oauth", "routing"] as const

type AuthMode = "browser" | "device"
type ProxyEditMode = "keep" | "replace" | "clear"

export function CodexAccountPanel() {
  const queryClient = useQueryClient()
  const accountsQuery = useQuery({ queryKey: ACCOUNT_QUERY_KEY, queryFn: () => listCodexAccounts(true) })
  const routingQuery = useQuery({ queryKey: ROUTING_QUERY_KEY, queryFn: getCodexRouting })
  const [authMode, setAuthMode] = useState<AuthMode>("browser")
  const [proxyUrl, setProxyUrl] = useState("")
  const [attemptId, setAttemptId] = useState("")
  const [callbackUrl, setCallbackUrl] = useState("")
  const [authNotice, setAuthNotice] = useState("")
  const [authError, setAuthError] = useState("")
  const [deviceStart, setDeviceStart] = useState<CodexDeviceAuthStart | null>(null)
  const [devicePoll, setDevicePoll] = useState<CodexDevicePoll | null>(null)
  const [browserAuthorizationUrl, setBrowserAuthorizationUrl] = useState("")
  const clearSensitiveAuthState = useCallback(() => {
    setAttemptId("")
    setProxyUrl("")
    setCallbackUrl("")
    setBrowserAuthorizationUrl("")
    setDeviceStart(null)
    setDevicePoll(null)
  }, [])

  const browserStartMutation = useMutation({
    mutationFn: () => startCodexBrowserAuth(proxyUrl),
    onSuccess: (result) => {
      setAttemptId(result.attempt_id)
      setBrowserAuthorizationUrl(result.authorization_url)
      setCallbackUrl("")
      setAuthError("")
      setAuthNotice("Browser PKCE 已启动。授权页由浏览器访问；若回调无法回到本机，可将完整回调 URL 粘贴到下方提交。")
    },
    onError: (error) => {
      setAuthError(errorMessage(error))
      clearSensitiveAuthState()
    },
  })
  const deviceStartMutation = useMutation({
    mutationFn: () => startCodexDeviceAuth(proxyUrl),
    onSuccess: (result) => {
      setAttemptId(result.attempt_id)
      setDeviceStart(result)
      setDevicePoll(null)
      setAuthError("")
      setAuthNotice("Device Code 已启动。请在验证页完成授权，Runtime 会按照 SDK 返回的 next_poll_at 调度下一次轮询。")
    },
    onError: (error) => {
      setAuthError(errorMessage(error))
      clearSensitiveAuthState()
    },
  })
  const attemptQuery = useQuery({
    queryKey: ["codex-oauth", "attempt", attemptId],
    queryFn: () => getCodexAuthAttempt(attemptId),
    enabled: Boolean(attemptId),
    refetchInterval: (query) => {
      const status = query.state.data?.status
      return authMode === "browser" && attemptId && !isTerminalAuthStatus(status) ? 1000 : false
    },
    refetchIntervalInBackground: true,
  })
  const callbackMutation = useMutation({
    mutationFn: () => submitCodexBrowserCallback(attemptId, callbackUrl.trim()),
    onSuccess: (result) => {
      setAuthNotice(`Browser 授权完成：${result.account.display_label}`)
      setAuthError("")
      clearSensitiveAuthState()
      void queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY })
    },
    onError: (error) => {
      setAuthError(errorMessage(error))
      if (isTerminalAuthError(error)) clearSensitiveAuthState()
    },
  })
  const pollMutation = useMutation({
    mutationFn: () => pollCodexDeviceAuth(attemptId),
    onSuccess: (result) => {
      if (result.auth_result) {
        setAuthNotice(`Device Code 授权完成：${result.auth_result.account.display_label}`)
        setAuthError("")
        clearSensitiveAuthState()
        void queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY })
      } else if (isTerminalAuthStatus(result.status)) {
        if (result.status === "cancelled") {
          setAuthNotice("授权尝试已取消。")
          setAuthError("")
        } else {
          setAuthNotice("")
          setAuthError(result.error ? `${result.error.code}: ${result.error.message}` : `Device Code 授权${formatAuthStatus(result.status)}。`)
        }
        clearSensitiveAuthState()
      } else {
        setDevicePoll(result)
        if (result.error) setAuthError(`${result.error.code}: ${result.error.message}`)
      }
    },
    onError: (error) => {
      setAuthError(errorMessage(error))
      if (isTerminalAuthError(error)) clearSensitiveAuthState()
    },
  })
  const cancelMutation = useMutation({
    mutationFn: () => cancelCodexAuthAttempt(attemptId),
    onSuccess: () => {
      setAuthNotice("授权尝试已取消。")
      setAuthError("")
      clearSensitiveAuthState()
    },
    onError: (error) => {
      setAuthError(errorMessage(error))
      if (isTerminalAuthError(error)) clearSensitiveAuthState()
    },
  })
  const routingMutation = useMutation({
    mutationFn: (strategy: string) => setCodexRouting(strategy),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ROUTING_QUERY_KEY }),
  })
  const reorderMutation = useMutation({
    mutationFn: (payload: { accountIds: string[]; versions: Record<string, number> }) => reorderCodexAccounts(payload.accountIds, payload.versions),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY }),
  })

  useEffect(() => {
    const attempt = attemptQuery.data
    if (authMode !== "browser" || !attempt || !isTerminalAuthStatus(attempt.status)) return
    if (attempt.status === "completed" && attempt.result) {
      setAuthNotice(`Browser 授权完成：${attempt.result.account.display_label}`)
      setAuthError("")
      void queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY })
    } else if (attempt.status === "cancelled") {
      setAuthNotice("授权尝试已取消。")
      setAuthError("")
    } else {
      setAuthNotice("")
      setAuthError(attempt.last_error ? `${attempt.last_error.code}: ${attempt.last_error.message}` : `Browser 授权${formatAuthStatus(attempt.status)}。`)
    }
    clearSensitiveAuthState()
  }, [attemptQuery.data, authMode, clearSensitiveAuthState, queryClient])

  useEffect(() => {
    if (!attemptQuery.error || !isTerminalAuthError(attemptQuery.error)) return
    setAuthNotice("")
    setAuthError(errorMessage(attemptQuery.error))
    clearSensitiveAuthState()
  }, [attemptQuery.error, clearSensitiveAuthState])

  useEffect(() => {
    if (authMode !== "device" || !attemptId || !deviceStart || pollMutation.isPending || devicePoll?.auth_result) return
    if (isTerminalAuthStatus(devicePoll?.status)) return
    const nextAt = devicePoll?.next_poll_at ? Date.parse(devicePoll.next_poll_at) : Date.now() + deviceStart.interval_seconds * 1000
    const delay = Math.max(250, Number.isFinite(nextAt) ? nextAt - Date.now() : deviceStart.interval_seconds * 1000)
    const timer = window.setTimeout(() => pollMutation.mutate(), delay)
    return () => window.clearTimeout(timer)
  }, [authMode, attemptId, devicePoll?.auth_result, devicePoll?.next_poll_at, devicePoll?.status, deviceStart, pollMutation.isPending])

  const accounts = useMemo(() => [...(accountsQuery.data ?? [])].sort((left, right) => left.order - right.order), [accountsQuery.data])
  const authBusy = browserStartMutation.isPending || deviceStartMutation.isPending || callbackMutation.isPending || pollMutation.isPending || cancelMutation.isPending
  const currentAttempt = attemptQuery.data
  const displayedAuthError = authError
    || (currentAttempt?.last_error ? `${currentAttempt.last_error.code}: ${currentAttempt.last_error.message}` : "")
    || errorMessage(attemptQuery.error)

  function startAuth() {
    setAuthError("")
    setAuthNotice("")
    setAttemptId("")
    setCallbackUrl("")
    setBrowserAuthorizationUrl("")
    setDeviceStart(null)
    setDevicePoll(null)
    if (authMode === "browser") {
      browserStartMutation.mutate()
    } else {
      deviceStartMutation.mutate()
    }
  }

  function moveAccount(account: CodexAccount, direction: -1 | 1) {
    const index = accounts.findIndex((item) => item.account_id === account.account_id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= accounts.length || reorderMutation.isPending) return
    const next = [...accounts]
    const [moved] = next.splice(index, 1)
    next.splice(target, 0, moved)
    reorderMutation.mutate({
      accountIds: next.map((item) => item.account_id),
      versions: Object.fromEntries(accounts.map((item) => [item.account_id, item.version])),
    })
  }

  return (
    <section className="space-y-4 rounded-lg border border-app-accent-muted/25 bg-app-selected/20 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-sm font-medium text-app-accent"><ShieldCheck size={15} />louyi-codex 账号与 OAuth</div>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-app-secondary">SDK 的 louyi.sqlite3 是账号、凭证、代理、额度、路由和会话绑定的唯一权威。Browser PKCE 的授权页由浏览器/系统代理访问；账号 OAuth exchange、refresh、quota、recover 和 Responses 流量始终使用该账号配置的代理，不会静默直连。</p>
        </div>
        <button type="button" onClick={() => void accountsQuery.refetch()} disabled={accountsQuery.isFetching} className="inline-flex items-center gap-1 rounded border border-app-border/80 px-2.5 py-1.5 text-xs text-app-secondary hover:bg-app-selected disabled:opacity-40"><RefreshCw size={13} className={accountsQuery.isFetching ? "animate-spin" : ""} />刷新</button>
      </div>

      <div className="grid grid-cols-1 gap-3 rounded border border-app-border/80 bg-app-surface/60 p-3 xl:grid-cols-[12rem_minmax(0,1fr)_auto]">
        <label className="block">
          <span className="mb-1.5 block text-xs text-app-muted">授权方式</span>
          <DarkSelect
            value={authMode}
            onChange={(value) => setAuthMode(value as AuthMode)}
            disabled={Boolean(attemptId) || authBusy}
            options={[
              { value: "browser", label: "Browser PKCE" },
              { value: "device", label: "Device Code" },
            ]}
          />
        </label>
        <label className="block"><span className="mb-1.5 block text-xs text-app-muted">新账号代理（可选）</span><input value={proxyUrl} onChange={(event) => setProxyUrl(event.target.value)} placeholder="http://host:port 或 socks5://host:port" className={inputClass(true)} /></label>
        <div className="flex items-end"><button type="button" onClick={startAuth} disabled={authBusy} className="rounded bg-app-accent px-3 py-2 text-xs font-medium text-white hover:bg-app-accent-hover disabled:opacity-40">启动授权</button></div>
      </div>
      {(authNotice || displayedAuthError) && <div className={displayedAuthError ? "rounded border border-red-300/40 bg-red-50 px-3 py-2 text-xs text-red-700" : "rounded border border-app-accent-muted/25 bg-app-selected/50 px-3 py-2 text-xs text-app-accent"}>{displayedAuthError || authNotice}</div>}

      {attemptId && (
        <div className="space-y-3 rounded border border-app-border/80 bg-app-surface-muted/65 p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><div className="text-xs text-app-secondary">授权尝试 <code className="font-mono text-app-primary">{shortId(attemptId)}</code> · {formatAuthStatus(currentAttempt?.status)}</div><button type="button" onClick={() => cancelMutation.mutate()} disabled={authBusy || isTerminalAuthStatus(currentAttempt?.status)} className="rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 disabled:opacity-40">取消尝试</button></div>
          {browserAuthorizationUrl && <div className="space-y-2"><div className="text-xs text-app-muted">授权链接</div><div className="break-all rounded border border-app-border/80 bg-app-surface/80 px-3 py-2 font-mono text-[11px] text-app-secondary">{browserAuthorizationUrl}</div><div className="flex flex-wrap gap-2"><a href={browserAuthorizationUrl} target="_blank" rel="noreferrer" className="rounded bg-app-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-app-accent-hover">打开授权页</a><button type="button" onClick={() => void navigator.clipboard.writeText(browserAuthorizationUrl)} className="rounded border border-app-border/80 px-3 py-1.5 text-xs text-app-secondary hover:bg-app-selected">复制链接</button></div><label className="block"><span className="mb-1.5 block text-xs text-app-muted">完整回调 URL（远程浏览器可手工提交）</span><input value={callbackUrl} onChange={(event) => setCallbackUrl(event.target.value)} placeholder="http://localhost:1455/auth/callback?..." className={inputClass(true)} /></label><button type="button" onClick={() => callbackMutation.mutate()} disabled={!callbackUrl.trim() || authBusy} className="rounded border border-app-accent-muted/35 px-3 py-1.5 text-xs text-app-accent hover:bg-app-selected disabled:opacity-40">提交回调</button></div>}
          {deviceStart && <div className="space-y-2"><div className="text-xs text-app-muted">Device Code 验证</div><div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><div className="rounded border border-app-border/80 bg-app-surface/80 p-2"><div className="text-[11px] text-app-muted">验证地址</div><a href={deviceStart.verification_url} target="_blank" rel="noreferrer" className="break-all font-mono text-xs text-app-accent hover:text-app-accent-hover">{deviceStart.verification_url}</a></div><div className="rounded border border-app-border/80 bg-app-surface/80 p-2"><div className="text-[11px] text-app-muted">用户代码</div><code className="font-mono text-lg text-app-primary">{deviceStart.user_code}</code></div></div><div className="text-xs text-app-muted">下次轮询：{devicePoll?.next_poll_at ? new Date(devicePoll.next_poll_at).toLocaleString() : "等待 SDK 调度"} · 当前状态：{formatAuthStatus(devicePoll?.status)}</div><button type="button" onClick={() => pollMutation.mutate()} disabled={authBusy} className="rounded border border-app-border/80 px-3 py-1.5 text-xs text-app-secondary hover:bg-app-selected disabled:opacity-40">立即轮询一次</button></div>}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-app-border/80 bg-app-surface/60 p-3">
        <div>
          <div className="text-xs font-medium text-app-primary">账号路由</div>
          <div className="mt-1 text-[11px] text-app-muted">enabled 与 health 独立展示；排序/优先级由 SDK 持久化。</div>
        </div>
        <DarkSelect
          value={routingQuery.data?.strategy ?? "priority_drain"}
          onChange={(value) => routingMutation.mutate(value)}
          disabled={routingMutation.isPending || routingQuery.isLoading}
          containerClassName="w-44"
          className="py-1.5 text-xs"
          mono
          options={[
            { value: "priority_drain", label: "priority_drain" },
            { value: "round_robin", label: "round_robin" },
          ]}
        />
      </div>

      {accountsQuery.isLoading && <div className="text-xs text-app-muted">正在读取 SDK 账号...</div>}
      {accountsQuery.error && <div className="rounded border border-red-300/40 bg-red-50 px-3 py-2 text-xs text-red-700">{errorMessage(accountsQuery.error)}</div>}
      {!accountsQuery.isLoading && !accountsQuery.error && accounts.length === 0 && <div className="rounded border border-dashed border-app-border/80 p-4 text-xs text-app-muted">暂无账号。可选择 Browser PKCE 或 Device Code 开始授权。</div>}
      <div className="space-y-3">{accounts.map((account, index) => <CodexAccountRow key={account.account_id} account={account} index={index} total={accounts.length} onMove={moveAccount} />)}</div>
      {reorderMutation.error && <div className="text-xs text-red-400">排序失败：{errorMessage(reorderMutation.error)}</div>}
      {routingMutation.error && <div className="text-xs text-red-400">路由更新失败：{errorMessage(routingMutation.error)}</div>}
    </section>
  )
}

function CodexAccountRow({ account, index, total, onMove }: { account: CodexAccount; index: number; total: number; onMove: (account: CodexAccount, direction: -1 | 1) => void }) {
  const queryClient = useQueryClient()
  const confirm = useAppConfirm()
  const { notify } = useAppNotification()
  const [expanded, setExpanded] = useState(false)
  const [alias, setAlias] = useState(account.alias ?? "")
  const [priority, setPriority] = useState(String(account.priority))
  const [proxyMode, setProxyMode] = useState<ProxyEditMode>("keep")
  const [proxyUrl, setProxyUrl] = useState("")
  const [operation, setOperation] = useState<CodexOperation | null>(null)
  useEffect(() => {
    setAlias(account.alias ?? "")
    setPriority(String(account.priority))
  }, [account.alias, account.priority, account.version])
  const updateMutation = useMutation({
    mutationFn: () => updateCodexAccount(account.account_id, {
      expected_version: account.version,
      alias: alias.trim() || null,
      priority: Number(priority),
      ...(proxyMode === "replace" ? { proxy: { action: "replace" as const, proxy_url: proxyUrl.trim() } } : proxyMode === "clear" ? { proxy: { action: "clear" as const } } : {}),
    }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY })
      notify({ title: "账号已更新", message: account.display_label, tone: "success" })
      setProxyMode("keep")
      setProxyUrl("")
    },
  })
  const enableMutation = useMutation({
    mutationFn: () => enableCodexAccount(account.account_id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY }),
  })
  const recoverMutation = useMutation({
    mutationFn: () => recoverCodexAccount(account.account_id),
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY })
      notify({ title: result.recovered ? "账号已恢复" : "账号恢复未完成", message: result.checks.map((check) => `${check.kind}:${check.passed ? "ok" : "failed"}`).join(" · "), tone: result.recovered ? "success" : "warning" })
    },
  })
  const quotaMutation = useMutation({
    mutationFn: () => refreshCodexQuota(account.account_id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY })
      notify({ title: "额度已刷新", message: account.display_label, tone: "success" })
    },
  })
  const disableMutation = useMutation({
    mutationFn: (force: boolean) => disableCodexAccount(account.account_id, force),
    onSuccess: (result) => setOperation(result),
  })
  const deleteMutation = useMutation({
    mutationFn: (force: boolean) => deleteCodexAccount(account.account_id, force),
    onSuccess: (result) => setOperation(result),
  })
  const operationQuery = useQuery({
    queryKey: ["codex-oauth", "operation", operation?.operation_id],
    queryFn: () => getCodexOperation(operation!.operation_id),
    enabled: Boolean(operation?.operation_id),
    refetchInterval: (query) => query.state.data?.status === "pending" ? 1000 : false,
    refetchIntervalInBackground: true,
  })
  useEffect(() => {
    if (operationQuery.data && operationQuery.data.status !== "pending") {
      setOperation(operationQuery.data)
      void queryClient.invalidateQueries({ queryKey: ACCOUNT_QUERY_KEY })
    }
  }, [operationQuery.data, queryClient])

  async function requestDisable(force: boolean) {
    if (force && !(await confirm({ title: "强制停用 Codex 账号", description: "强制操作会取消该账号的活动请求。确认继续？", confirmLabel: "强制停用", cancelLabel: "取消", tone: "danger" }))) return
    disableMutation.mutate(force)
  }
  async function requestDelete(force: boolean) {
    if (!(await confirm({ title: force ? "强制删除 Codex 账号" : "删除 Codex 账号", description: force ? "强制删除会取消活动请求且不可恢复。确认继续？" : "删除后 SDK 将清理该账号及其会话绑定。确认继续？", confirmLabel: force ? "强制删除" : "删除", cancelLabel: "取消", tone: "danger" }))) return
    deleteMutation.mutate(force)
  }
  const busy = updateMutation.isPending || enableMutation.isPending || recoverMutation.isPending || quotaMutation.isPending || disableMutation.isPending || deleteMutation.isPending
  const health = account.status.health
  const errorText = updateMutation.error || enableMutation.error || recoverMutation.error || quotaMutation.error || disableMutation.error || deleteMutation.error || operationQuery.error

  return (
    <article className="rounded-lg border border-app-border/80 bg-app-surface/65 p-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex items-center gap-1 pt-1"><button type="button" onClick={() => onMove(account, -1)} disabled={index === 0} className="rounded p-1 text-app-muted hover:bg-app-selected hover:text-app-primary disabled:opacity-30" title="上移"><ChevronUp size={14} /></button><button type="button" onClick={() => onMove(account, 1)} disabled={index === total - 1} className="rounded p-1 text-app-muted hover:bg-app-selected hover:text-app-primary disabled:opacity-30" title="下移"><ChevronDown size={14} /></button></div>
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><span className="font-medium text-app-primary">{account.display_label}</span><span className={account.enabled ? "rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] text-emerald-700" : "rounded bg-slate-500/15 px-1.5 py-0.5 text-[11px] text-slate-600"}>enabled: {String(account.enabled)}</span><span className={health === "available" ? "rounded bg-emerald-500/15 px-1.5 py-0.5 text-[11px] text-emerald-700" : "rounded bg-amber-500/15 px-1.5 py-0.5 text-[11px] text-amber-700"}>health: {health}</span><span className="rounded bg-app-surface/80 px-1.5 py-0.5 text-[11px] text-app-muted">plan: {account.plan_type ?? "unknown"}</span></div><div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-app-muted"><span className="font-mono">{maskAccountId(account.account_id)}</span><span>priority {account.priority}</span><span>order {account.order}</span><span>active {account.active_requests}</span><span>version {account.version}</span></div></div>
        <div className="flex flex-wrap items-center gap-1.5"><button type="button" onClick={() => setExpanded((value) => !value)} className="rounded border border-app-border/80 px-2 py-1 text-xs text-app-secondary hover:bg-app-selected">{expanded ? "收起" : "编辑"}</button>{account.enabled ? <button type="button" onClick={() => void requestDisable(false)} disabled={busy} className="rounded px-2 py-1 text-xs text-amber-700 hover:bg-amber-500/10 disabled:opacity-40">停用</button> : <button type="button" onClick={() => enableMutation.mutate()} disabled={busy} className="rounded px-2 py-1 text-xs text-emerald-700 hover:bg-emerald-500/10 disabled:opacity-40">启用</button>}<button type="button" onClick={() => recoverMutation.mutate()} disabled={busy} className="rounded px-2 py-1 text-xs text-app-accent hover:bg-app-selected disabled:opacity-40">恢复</button><button type="button" onClick={() => quotaMutation.mutate()} disabled={busy} className="rounded px-2 py-1 text-xs text-app-accent hover:bg-app-selected disabled:opacity-40">刷新额度</button><button type="button" onClick={() => void requestDelete(false)} disabled={busy} className="rounded px-2 py-1 text-xs text-red-500 hover:bg-red-500/10 disabled:opacity-40"><Trash2 size={13} /></button></div>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-app-muted"><span>代理：{proxyLabel(account.proxy)}</span>{account.quota && <span>5h {formatQuota(account.quota.five_hour)} · weekly {formatQuota(account.quota.weekly)}</span>}{account.status.reason_message && <span className="text-amber-700">{account.status.reason_message}</span>}</div>
      {operation && <div className="mt-2 flex flex-wrap items-center gap-2 rounded border border-amber-300/40 bg-amber-50 px-2 py-1.5 text-xs text-amber-800"><span>操作 {operation.kind}: {operation.status}{operation.remaining_active_requests ? ` · active ${operation.remaining_active_requests}` : ""}{operation.error ? ` · ${operation.error.message}` : ""}</span>{operation.status === "pending" && <><button type="button" onClick={() => void requestDisable(true)} disabled={busy || operation.kind !== "disable"} className="rounded px-2 py-1 text-[11px] text-amber-800 hover:bg-amber-100 disabled:opacity-40">强制停用</button><button type="button" onClick={() => void requestDelete(true)} disabled={busy || operation.kind !== "delete"} className="rounded px-2 py-1 text-[11px] text-red-700 hover:bg-red-100 disabled:opacity-40">强制删除</button></>}</div>}
      {expanded && (
        <div className="mt-3 grid grid-cols-1 gap-3 border-t border-app-border/80 pt-3 lg:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-xs text-app-muted">alias</span>
            <input value={alias} onChange={(event) => setAlias(event.target.value)} placeholder="可选显示名称" className={inputClass(false)} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs text-app-muted">priority</span>
            <input type="number" value={priority} onChange={(event) => setPriority(event.target.value)} className={inputClass(true)} />
          </label>
          <label className="block lg:col-span-2">
            <span className="mb-1.5 block text-xs text-app-muted">账号代理（保持/替换/清空）</span>
            <div className="flex flex-wrap gap-2">
              <DarkSelect
                value={proxyMode}
                onChange={(value) => setProxyMode(value as ProxyEditMode)}
                containerClassName="min-w-[12rem]"
                options={[
                  { value: "keep", label: "保持当前代理" },
                  { value: "replace", label: "替换代理" },
                  { value: "clear", label: "清空代理" },
                ]}
              />
              {proxyMode === "replace" && (
                <input value={proxyUrl} onChange={(event) => setProxyUrl(event.target.value)} placeholder="http://host:port 或 socks5://host:port" className={`${inputClass(true)} min-w-[18rem] flex-1`} />
              )}
            </div>
          </label>
          <div className="flex items-end gap-2">
            <button type="button" onClick={() => updateMutation.mutate()} disabled={busy || !priority.trim() || (proxyMode === "replace" && !proxyUrl.trim()) || !Number.isFinite(Number(priority))} className="rounded bg-app-accent px-3 py-2 text-xs font-medium text-white hover:bg-app-accent-hover disabled:opacity-40">{updateMutation.isPending ? "保存中" : "保存账号"}</button>
            <span className="text-[11px] text-app-muted">乐观锁 expected_version={account.version}</span>
          </div>
        </div>
      )}
      {errorText && <div className="mt-2 text-xs text-red-400">{errorMessage(errorText)}</div>}
    </article>
  )
}

function inputClass(mono: boolean) {
  return ["w-full rounded border border-app-border/80 bg-app-surface/70 px-3 py-2 text-sm text-app-primary outline-none placeholder:text-app-subtle focus:border-app-border-strong", mono ? "font-mono" : ""].join(" ")
}

function formatQuota(window: NonNullable<CodexAccount["quota"]>["five_hour"]) {
  if (!window) return "n/a"
  return `${window.remaining_percent.toFixed(1)}% remaining${window.exhausted ? " (exhausted)" : ""}`
}

function proxyLabel(proxy: CodexAccount["proxy"]) {
  if (!proxy.configured) return "未配置"
  return `${proxy.scheme ?? "proxy"}://${proxy.host ?? "?"}${proxy.port ? `:${proxy.port}` : ""}`
}

function maskAccountId(value: string) {
  if (value.length <= 4) return "••••"
  if (value.length <= 8) return `${value.slice(0, 2)}…${value.slice(-2)}`
  return `${value.slice(0, 6)}…${value.slice(-4)}`
}

function shortId(value: string) {
  if (value.length <= 4) return "••••"
  if (value.length <= 8) return `${value.slice(0, 2)}…${value.slice(-2)}`
  if (value.length <= 12) return `${value.slice(0, 3)}…${value.slice(-3)}`
  return `${value.slice(0, 6)}…${value.slice(-4)}`
}

function formatAuthStatus(value: string | undefined) {
  return value ? value.replaceAll("_", " ") : "未开始"
}

function isTerminalAuthStatus(value: string | undefined) {
  return value === "completed" || value === "cancelled" || value === "expired" || value === "failed"
}

function isTerminalAuthError(error: unknown) {
  const code = codexErrorCode(error)
  return code === "auth_attempt_expired"
    || code === "auth_attempt_cancelled"
    || code === "auth_attempt_already_completed"
    || code === "auth_attempt_not_found"
    || code === "oauth_state_mismatch"
}

function codexErrorCode(error: unknown) {
  if (typeof error !== "object" || error === null || !("body" in error)) return ""
  const body = (error as { body?: unknown }).body
  if (!body || typeof body !== "object" || !("detail" in body)) return ""
  const detail = (body as { detail?: unknown }).detail
  if (!detail || typeof detail !== "object" || !("code" in detail)) return ""
  const code = (detail as { code?: unknown }).code
  return typeof code === "string" ? code : ""
}

function errorMessage(error: unknown) {
  if (!error) return ""
  if (typeof error === "object" && error !== null && "body" in error) {
    const body = (error as { body?: unknown }).body
    if (body && typeof body === "object" && "detail" in body) {
      const detail = (body as { detail?: unknown }).detail
      if (typeof detail === "object" && detail !== null && "message" in detail) return String((detail as { message?: unknown }).message)
      if (typeof detail === "string") return detail
    }
  }
  if (error instanceof Error) return error.message
  return String(error)
}
