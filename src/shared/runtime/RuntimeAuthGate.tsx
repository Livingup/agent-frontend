import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"

import {
  getRuntimeAuthMe,
  getRuntimeAuthStatus,
  runtimeAuthBootstrap,
  runtimeAuthLogin,
  runtimeAuthLogout,
  type RuntimeAuthMeResponse,
  type RuntimeAuthStatusResponse,
} from "@/features/chat/api/agentRuntimeApi"
import {
  getRuntimeAccessToken,
  getRuntimeApiBaseUrl,
  normalizeRuntimeApiBaseUrl,
  setRuntimeAccessToken,
  setRuntimeApiBaseUrl,
} from "@/shared/api/runtimeAccess"

type RuntimeAuthMode = "loading" | "ready" | "login" | "bootstrap" | "offline"

export function RuntimeAuthGate({ children }: { children: ReactNode }) {
  const [runtimeBaseVersion, setRuntimeBaseVersion] = useState(0)
  const [runtimeBaseInput, setRuntimeBaseInput] = useState(() => getRuntimeApiBaseUrl() ?? "")
  const [status, setStatus] = useState<RuntimeAuthStatusResponse | null>(null)
  const [me, setMe] = useState<RuntimeAuthMeResponse | null>(null)
  const [mode, setMode] = useState<RuntimeAuthMode>("loading")
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [submitPending, setSubmitPending] = useState(false)

  const runtimeLabel = useMemo(() => {
    const baseUrl = getRuntimeApiBaseUrl()
    return baseUrl || "同源 Runtime"
  }, [runtimeBaseVersion])

  const refreshRuntimeAuth = useCallback(async () => {
    setMode("loading")
    setErrorMessage(null)
    try {
      const nextStatus = await getRuntimeAuthStatus()
      setStatus(nextStatus)

      if (!nextStatus.auth_required) {
        setMe(null)
        setMode("ready")
        return
      }

      if (nextStatus.bootstrap_required) {
        setMe(null)
        setMode("bootstrap")
        return
      }

      if (getRuntimeAccessToken()) {
        try {
          const nextMe = await getRuntimeAuthMe()
          if (nextMe.authenticated) {
            setMe(nextMe)
            setMode("ready")
            return
          }
        } catch {
          setRuntimeAccessToken(null)
        }
      }

      setMe(null)
      setMode("login")
    } catch (error) {
      setMe(null)
      setStatus(null)
      setMode("offline")
      setErrorMessage(error instanceof Error ? error.message : "无法连接 Runtime")
    }
  }, [])

  useEffect(() => {
    void refreshRuntimeAuth()
  }, [refreshRuntimeAuth, runtimeBaseVersion])

  const applyRuntimeBase = () => {
    const normalized = normalizeRuntimeApiBaseUrl(runtimeBaseInput)
    if (runtimeBaseInput.trim() && !normalized) {
      setErrorMessage("Runtime 地址必须是合法的 http(s) URL，或留空使用同源 Runtime。")
      return
    }
    setRuntimeApiBaseUrl(normalized)
    setRuntimeAccessToken(null)
    setMe(null)
    setRuntimeBaseInput(normalized ?? "")
    setRuntimeBaseVersion((value) => value + 1)
  }

  const submitCredentials = async () => {
    const trimmedUsername = username.trim()
    if (!trimmedUsername || !password) {
      setErrorMessage("请输入用户名和密码。")
      return
    }
    setSubmitPending(true)
    setErrorMessage(null)
    try {
      const response = mode === "bootstrap"
        ? await runtimeAuthBootstrap({ username: trimmedUsername, password })
        : await runtimeAuthLogin({ username: trimmedUsername, password })
      setRuntimeAccessToken(response.access_token)
      setMe({ authenticated: true, account: response.account, session: response.session })
      setStatus((current) => current ? { ...current, bootstrap_required: false, auth_required: true, configured: true } : current)
      setPassword("")
      setMode("ready")
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "认证失败")
    } finally {
      setSubmitPending(false)
    }
  }

  const logout = async () => {
    setSubmitPending(true)
    setErrorMessage(null)
    try {
      await runtimeAuthLogout()
    } catch (error) {
      console.warn("[runtime-auth] logout failed:", error)
    } finally {
      setRuntimeAccessToken(null)
      setMe(null)
      setSubmitPending(false)
      void refreshRuntimeAuth()
    }
  }

  if (mode === "ready") {
    return (
      <div className="fixed inset-0 overflow-hidden bg-app-bg text-app-primary">
        {children}
        {status?.auth_required && me?.authenticated ? (
          <div className="pointer-events-none fixed bottom-2 left-3 z-50 flex max-w-[calc(100vw-1.5rem)] items-center gap-2 rounded-full border border-slate-200/80 bg-white/90 px-3 py-1 text-[11px] text-slate-500 shadow-[0_8px_22px_rgba(15,23,42,0.08)] backdrop-blur">
            <span className="truncate">Runtime：{runtimeLabel}</span>
            <span>·</span>
            <span className="truncate">{me.account?.username ?? "已登录"}</span>
            <button
              type="button"
              onClick={logout}
              disabled={submitPending}
              className="pointer-events-auto rounded-full px-1.5 py-0.5 text-slate-600 transition hover:bg-slate-100 hover:text-slate-950 disabled:opacity-50"
            >
              退出
            </button>
          </div>
        ) : null}
      </div>
    )
  }

  const isBootstrap = mode === "bootstrap"
  const isLoading = mode === "loading"

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-[#f6f8fb] p-6 text-slate-900">
      <section className="w-full max-w-md rounded-3xl border border-slate-200/80 bg-white/90 p-6 shadow-[0_24px_70px_rgba(15,23,42,0.12)] backdrop-blur">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Runtime Access</div>
        <h1 className="mt-2 text-xl font-semibold text-slate-950">{isBootstrap ? "初始化本地 Runtime 账号" : "连接 Runtime"}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          阶段 1 使用 Runtime 本地账号和设备会话。远程或移动端访问同一个运行中的 Runtime 时，请填写该 Runtime 的 API 地址并登录。
        </p>

        <label className="mt-5 block text-xs font-medium text-slate-600">
          Runtime API 地址（可选）
          <div className="mt-1 flex gap-2">
            <input
              value={runtimeBaseInput}
              onChange={(event) => setRuntimeBaseInput(event.target.value)}
              placeholder="留空使用同源，例如 http://192.168.1.20:8000"
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-[#4f6f96]/55 focus:ring-2 focus:ring-[#4f6f96]/10"
            />
            <button
              type="button"
              onClick={applyRuntimeBase}
              disabled={isLoading || submitPending}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-[#4f6f96]/45 hover:text-slate-950 disabled:cursor-wait disabled:opacity-60"
            >
              应用
            </button>
          </div>
        </label>

        {isLoading ? (
          <div className="mt-5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">正在检查 Runtime 认证状态...</div>
        ) : (
          <>
            <label className="mt-5 block text-xs font-medium text-slate-600">
              用户名
              <input
                value={username}
                onChange={(event) => setUsername(event.target.value)}
                autoComplete="username"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-[#4f6f96]/55 focus:ring-2 focus:ring-[#4f6f96]/10"
              />
            </label>
            <label className="mt-3 block text-xs font-medium text-slate-600">
              密码
              <input
                value={password}
                type="password"
                onChange={(event) => setPassword(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") void submitCredentials()
                }}
                autoComplete={isBootstrap ? "new-password" : "current-password"}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-[#4f6f96]/55 focus:ring-2 focus:ring-[#4f6f96]/10"
              />
            </label>
            <button
              type="button"
              onClick={() => void submitCredentials()}
              disabled={submitPending}
              className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-[#263a63] px-4 py-2.5 text-sm font-medium text-white shadow-[0_12px_28px_rgba(38,58,99,0.18)] transition hover:bg-[#304875] disabled:cursor-wait disabled:bg-slate-300 disabled:shadow-none"
            >
              {submitPending ? "提交中..." : isBootstrap ? "创建账号并登录" : "登录 Runtime"}
            </button>
          </>
        )}

        {errorMessage ? (
          <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-700">{errorMessage}</div>
        ) : null}

        <div className="mt-4 text-xs leading-5 text-slate-500">
          当前目标：{runtimeLabel}。如果 Runtime 尚未配置账号，将显示初始化表单；登录成功后 token 会保存在本浏览器本地。
        </div>
      </section>
    </div>
  )
}
