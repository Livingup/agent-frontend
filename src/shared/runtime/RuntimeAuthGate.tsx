import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react"

import {
  configureRuntimeBootstrap,
  getRuntimeAuthMe,
  getRuntimeAuthStatus,
  getRuntimeBootstrapStatus,
  runtimeAuthBootstrap,
  runtimeAuthLogin,
  runtimeAuthLogout,
  type RuntimeAuthMeResponse,
  type RuntimeAuthStatusResponse,
  type RuntimeBootstrapStatusResponse,
} from "@/features/chat/api/agentRuntimeApi"
import {
  getRuntimeAccessToken,
  getRuntimeApiBaseUrl,
  isRuntimeApiBaseUrlManagedByDesktop,
  normalizeRuntimeApiBaseUrl,
  setRuntimeAccessToken,
  setRuntimeApiBaseUrl,
} from "@/shared/api/runtimeAccess"

type RuntimeAuthMode = "loading" | "ready" | "login" | "auth-bootstrap" | "runtime-bootstrap" | "offline"

type CloudDatabaseBootstrapForm = {
  host: string
  port: string
  database: string
  username: string
  password: string
  sslmode: string
  connectTimeoutSeconds: string
}

type ObjectStorageBootstrapForm = {
  accessKeyId: string
  accessKeySecret: string
}

const DEFAULT_CLOUD_DATABASE_FORM: CloudDatabaseBootstrapForm = {
  host: "db.mindloop.chat",
  port: "25432",
  database: "agent_runtime",
  username: "agent_runtime_client",
  password: "",
  sslmode: "require",
  connectTimeoutSeconds: "10",
}

const DEFAULT_OBJECT_STORAGE_FORM: ObjectStorageBootstrapForm = {
  accessKeyId: "",
  accessKeySecret: "",
}

export function RuntimeAuthGate({ children }: { children: ReactNode }) {
  const [runtimeBaseVersion, setRuntimeBaseVersion] = useState(0)
  const [runtimeBaseInput, setRuntimeBaseInput] = useState(() => getRuntimeApiBaseUrl() ?? "")
  const [status, setStatus] = useState<RuntimeAuthStatusResponse | null>(null)
  const [bootstrapStatus, setBootstrapStatus] = useState<RuntimeBootstrapStatusResponse | null>(null)
  const [me, setMe] = useState<RuntimeAuthMeResponse | null>(null)
  const [mode, setMode] = useState<RuntimeAuthMode>("loading")
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [cloudDatabaseForm, setCloudDatabaseForm] = useState<CloudDatabaseBootstrapForm>(DEFAULT_CLOUD_DATABASE_FORM)
  const [objectStorageForm, setObjectStorageForm] = useState<ObjectStorageBootstrapForm>(DEFAULT_OBJECT_STORAGE_FORM)
  const [submitPending, setSubmitPending] = useState(false)
  const runtimeBaseLocked = isRuntimeApiBaseUrlManagedByDesktop()

  const runtimeLabel = useMemo(() => {
    const baseUrl = getRuntimeApiBaseUrl()
    return baseUrl || "同源 Runtime"
  }, [runtimeBaseVersion])

  const applyBootstrapDefaults = useCallback((nextStatus: RuntimeBootstrapStatusResponse) => {
    setBootstrapStatus(nextStatus)
    setCloudDatabaseForm((current) => ({
      host: current.host || nextStatus.cloud_user_config_database.host || DEFAULT_CLOUD_DATABASE_FORM.host,
      port: current.port || String(nextStatus.cloud_user_config_database.port || DEFAULT_CLOUD_DATABASE_FORM.port),
      database: current.database || nextStatus.cloud_user_config_database.database || DEFAULT_CLOUD_DATABASE_FORM.database,
      username: current.username || nextStatus.cloud_user_config_database.username || DEFAULT_CLOUD_DATABASE_FORM.username,
      password: current.password,
      sslmode: current.sslmode || nextStatus.cloud_user_config_database.sslmode || DEFAULT_CLOUD_DATABASE_FORM.sslmode,
      connectTimeoutSeconds: current.connectTimeoutSeconds || DEFAULT_CLOUD_DATABASE_FORM.connectTimeoutSeconds,
    }))
  }, [])

  const refreshRuntimeBootstrap = useCallback(async (): Promise<boolean> => {
    const nextBootstrapStatus = await getRuntimeBootstrapStatus()
    applyBootstrapDefaults(nextBootstrapStatus)
    if (nextBootstrapStatus.ready) {
      return true
    }
    setMode("runtime-bootstrap")
    return false
  }, [applyBootstrapDefaults])

  const refreshRuntimeAuth = useCallback(async () => {
    setMode("loading")
    setErrorMessage(null)
    try {
      const nextStatus = await getRuntimeAuthStatus()
      setStatus(nextStatus)

      if (nextStatus.bootstrap_required) {
        setMe(null)
        setMode("auth-bootstrap")
        return
      }

      if (!nextStatus.auth_required) {
        setMe(null)
        const bootstrapReady = await refreshRuntimeBootstrap()
        if (bootstrapReady) setMode("ready")
        return
      }

      if (getRuntimeAccessToken()) {
        try {
          const nextMe = await getRuntimeAuthMe()
          if (nextMe.authenticated) {
            setMe(nextMe)
            const bootstrapReady = await refreshRuntimeBootstrap()
            if (bootstrapReady) setMode("ready")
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
      setBootstrapStatus(null)
      setMode("offline")
      setErrorMessage(error instanceof Error ? error.message : "无法连接 Runtime")
    }
  }, [refreshRuntimeBootstrap])

  useEffect(() => {
    void refreshRuntimeAuth()
  }, [refreshRuntimeAuth, runtimeBaseVersion])

  useEffect(() => {
    if (runtimeBaseLocked) setRuntimeBaseInput(getRuntimeApiBaseUrl() ?? "")
  }, [runtimeBaseLocked, runtimeBaseVersion])

  const applyRuntimeBase = () => {
    if (runtimeBaseLocked) {
      setRuntimeBaseInput(getRuntimeApiBaseUrl() ?? "")
      setErrorMessage("正式桌面版 Runtime 地址由 agent_runtime.yaml 启动元数据管理，不能在前端覆盖。")
      return
    }
    const normalized = normalizeRuntimeApiBaseUrl(runtimeBaseInput)
    if (runtimeBaseInput.trim() && !normalized) {
      setErrorMessage("Runtime 地址必须是合法的 http(s) URL，或留空使用同源 Runtime。")
      return
    }
    setRuntimeApiBaseUrl(normalized)
    setRuntimeAccessToken(null)
    setMe(null)
    setBootstrapStatus(null)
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
      const response = mode === "auth-bootstrap"
        ? await runtimeAuthBootstrap({ username: trimmedUsername, password })
        : await runtimeAuthLogin({ username: trimmedUsername, password })
      setRuntimeAccessToken(response.access_token)
      setMe({ authenticated: true, account: response.account, session: response.session })
      setStatus((current) => current ? { ...current, bootstrap_required: false, auth_required: true, configured: true } : current)
      setPassword("")
      const bootstrapReady = await refreshRuntimeBootstrap()
      if (bootstrapReady) setMode("ready")
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "认证失败")
    } finally {
      setSubmitPending(false)
    }
  }

  const submitRuntimeBootstrap = async () => {
    const port = Number.parseInt(cloudDatabaseForm.port, 10)
    const connectTimeoutSeconds = Number.parseInt(cloudDatabaseForm.connectTimeoutSeconds, 10)
    if (!cloudDatabaseForm.host.trim() || !cloudDatabaseForm.database.trim() || !cloudDatabaseForm.username.trim() || !cloudDatabaseForm.password.trim()) {
      setErrorMessage("请填写 PostgreSQL Host、Database、Username 和 Password。")
      return
    }
    if (!Number.isFinite(port) || port <= 0) {
      setErrorMessage("PostgreSQL Port 必须是大于 0 的数字。")
      return
    }
    if (!Number.isFinite(connectTimeoutSeconds) || connectTimeoutSeconds <= 0) {
      setErrorMessage("连接超时时间必须是大于 0 的数字。")
      return
    }
    setSubmitPending(true)
    setErrorMessage(null)
    try {
      const includeObjectStorage = objectStorageForm.accessKeyId.trim() || objectStorageForm.accessKeySecret.trim()
      const nextBootstrapStatus = await configureRuntimeBootstrap({
        cloud_user_config_database: {
          enabled: true,
          backend: "postgresql",
          host: cloudDatabaseForm.host.trim(),
          port,
          database: cloudDatabaseForm.database.trim(),
          username: cloudDatabaseForm.username.trim(),
          password: cloudDatabaseForm.password.trim(),
          sslmode: cloudDatabaseForm.sslmode.trim() || "require",
          connect_timeout_seconds: connectTimeoutSeconds,
        },
        object_storage_settings: includeObjectStorage ? {
          gateway_provider: "aliyun_oss",
          object_storage_endpoint: "https://oss-cn-hongkong.aliyuncs.com",
          object_storage_region: "cn-hongkong",
          object_storage_bucket_name: "agent-runtime-resources",
          object_storage_public_base_url: "https://agent-runtime-resources.oss-cn-hongkong.aliyuncs.com/agent-runtime/file-resource",
          object_storage_object_key_prefix: "agent-runtime/file-resource",
          object_storage_access_key_id: objectStorageForm.accessKeyId.trim() || null,
          object_storage_access_key_secret: objectStorageForm.accessKeySecret.trim() || null,
          connect_timeout_seconds: 120,
        } : null,
      })
      applyBootstrapDefaults(nextBootstrapStatus)
      setCloudDatabaseForm((current) => ({ ...current, password: "" }))
      setObjectStorageForm(DEFAULT_OBJECT_STORAGE_FORM)
      if (nextBootstrapStatus.ready) {
        setMode("ready")
      } else {
        setMode("runtime-bootstrap")
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Runtime 初始化失败")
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

  if (mode === "runtime-bootstrap") {
    return (
      <RuntimeBootstrapPanel
        runtimeLabel={runtimeLabel}
        runtimeBaseInput={runtimeBaseInput}
        setRuntimeBaseInput={setRuntimeBaseInput}
        applyRuntimeBase={applyRuntimeBase}
        runtimeBaseLocked={runtimeBaseLocked}
        bootstrapStatus={bootstrapStatus}
        cloudDatabaseForm={cloudDatabaseForm}
        setCloudDatabaseForm={setCloudDatabaseForm}
        objectStorageForm={objectStorageForm}
        setObjectStorageForm={setObjectStorageForm}
        submitPending={submitPending}
        errorMessage={errorMessage}
        submitRuntimeBootstrap={submitRuntimeBootstrap}
        refreshRuntimeAuth={refreshRuntimeAuth}
      />
    )
  }

  const isAuthBootstrap = mode === "auth-bootstrap"
  const isLoading = mode === "loading"

  return (
    <div className="fixed inset-0 flex items-center justify-center bg-[#f6f8fb] p-6 text-slate-900">
      <section className="w-full max-w-md rounded-3xl border border-slate-200/80 bg-white/90 p-6 shadow-[0_24px_70px_rgba(15,23,42,0.12)] backdrop-blur">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Runtime Access</div>
        <h1 className="mt-2 text-xl font-semibold text-slate-950">{isAuthBootstrap ? "初始化本地 Runtime 账号" : "连接 Runtime"}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          先使用 Runtime 本地账号和设备会话保护当前后端；登录后再完成云端共享配置库初始化。
        </p>

        <RuntimeBaseSelector
          runtimeBaseInput={runtimeBaseInput}
          setRuntimeBaseInput={setRuntimeBaseInput}
          applyRuntimeBase={applyRuntimeBase}
          disabled={isLoading || submitPending}
          runtimeBaseLocked={runtimeBaseLocked}
        />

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
                autoComplete={isAuthBootstrap ? "new-password" : "current-password"}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-[#4f6f96]/55 focus:ring-2 focus:ring-[#4f6f96]/10"
              />
            </label>
            <button
              type="button"
              onClick={() => void submitCredentials()}
              disabled={submitPending}
              className="mt-5 inline-flex w-full items-center justify-center rounded-xl bg-[#263a63] px-4 py-2.5 text-sm font-medium text-white shadow-[0_12px_28px_rgba(38,58,99,0.18)] transition hover:bg-[#304875] disabled:cursor-wait disabled:bg-slate-300 disabled:shadow-none"
            >
              {submitPending ? "提交中..." : isAuthBootstrap ? "创建账号并继续初始化" : "登录 Runtime"}
            </button>
          </>
        )}

        {errorMessage ? (
          <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-700">{errorMessage}</div>
        ) : null}

        <div className="mt-4 text-xs leading-5 text-slate-500">
          当前目标：{runtimeLabel}。登录 token 会保存在本浏览器本地；云端 PostgreSQL bootstrap 凭据会保存到运行该后端的机器本地用户数据中。
        </div>
      </section>
    </div>
  )
}

function RuntimeBootstrapPanel(props: {
  runtimeLabel: string
  runtimeBaseInput: string
  setRuntimeBaseInput: (value: string) => void
  applyRuntimeBase: () => void
  runtimeBaseLocked: boolean
  bootstrapStatus: RuntimeBootstrapStatusResponse | null
  cloudDatabaseForm: CloudDatabaseBootstrapForm
  setCloudDatabaseForm: (value: CloudDatabaseBootstrapForm | ((current: CloudDatabaseBootstrapForm) => CloudDatabaseBootstrapForm)) => void
  objectStorageForm: ObjectStorageBootstrapForm
  setObjectStorageForm: (value: ObjectStorageBootstrapForm | ((current: ObjectStorageBootstrapForm) => ObjectStorageBootstrapForm)) => void
  submitPending: boolean
  errorMessage: string | null
  submitRuntimeBootstrap: () => Promise<void>
  refreshRuntimeAuth: () => Promise<void>
}) {
  const {
    runtimeLabel,
    runtimeBaseInput,
    setRuntimeBaseInput,
    applyRuntimeBase,
    runtimeBaseLocked,
    bootstrapStatus,
    cloudDatabaseForm,
    setCloudDatabaseForm,
    objectStorageForm,
    setObjectStorageForm,
    submitPending,
    errorMessage,
    submitRuntimeBootstrap,
    refreshRuntimeAuth,
  } = props

  return (
    <div className="fixed inset-0 overflow-auto bg-[#f6f8fb] p-6 text-slate-900">
      <section className="mx-auto w-full max-w-3xl rounded-3xl border border-slate-200/80 bg-white/90 p-6 shadow-[0_24px_70px_rgba(15,23,42,0.12)] backdrop-blur">
        <div className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-400">Runtime Bootstrap</div>
        <h1 className="mt-2 text-2xl font-semibold text-slate-950">初始化云端共享配置库</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          这一步只把连接云端 PostgreSQL 权威库所需的启动凭据保存到本机用户数据中。Prompt、Agent 定义、LLM Registry、OSS 设置等跨机器共享数据仍以云端库为权威。
        </p>

        <RuntimeBaseSelector
          runtimeBaseInput={runtimeBaseInput}
          setRuntimeBaseInput={setRuntimeBaseInput}
          applyRuntimeBase={applyRuntimeBase}
          disabled={submitPending}
          runtimeBaseLocked={runtimeBaseLocked}
        />

        {bootstrapStatus?.restart_required ? (
          <div className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-800">
            PostgreSQL 连接凭据已经保存到本机。请重启 Runtime 后再继续使用，重启后共享数据仓储会切换到 PostgreSQL。
          </div>
        ) : null}

        {bootstrapStatus?.warnings.length ? (
          <ul className="mt-5 space-y-2 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm leading-6 text-slate-600">
            {bootstrapStatus.warnings.map((warning) => <li key={warning}>· {warning}</li>)}
          </ul>
        ) : null}

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <TextField
            label="PostgreSQL Host"
            value={cloudDatabaseForm.host}
            onChange={(value) => setCloudDatabaseForm((current) => ({ ...current, host: value }))}
          />
          <TextField
            label="Port"
            value={cloudDatabaseForm.port}
            onChange={(value) => setCloudDatabaseForm((current) => ({ ...current, port: value }))}
          />
          <TextField
            label="Database"
            value={cloudDatabaseForm.database}
            onChange={(value) => setCloudDatabaseForm((current) => ({ ...current, database: value }))}
          />
          <TextField
            label="Username"
            value={cloudDatabaseForm.username}
            onChange={(value) => setCloudDatabaseForm((current) => ({ ...current, username: value }))}
          />
          <TextField
            label="Password"
            value={cloudDatabaseForm.password}
            type="password"
            onChange={(value) => setCloudDatabaseForm((current) => ({ ...current, password: value }))}
          />
          <TextField
            label="SSL Mode"
            value={cloudDatabaseForm.sslmode}
            onChange={(value) => setCloudDatabaseForm((current) => ({ ...current, sslmode: value }))}
          />
          <TextField
            label="Connect Timeout Seconds"
            value={cloudDatabaseForm.connectTimeoutSeconds}
            onChange={(value) => setCloudDatabaseForm((current) => ({ ...current, connectTimeoutSeconds: value }))}
          />
        </div>

        <div className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4">
          <h2 className="text-sm font-semibold text-slate-800">可选：OSS 对象存储密钥</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            如果暂时不填写，Runtime 仍可完成 PostgreSQL 初始化；文件上传等依赖 OSS 的能力会在后续设置页提示补充。
          </p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <TextField
              label="AccessKey ID"
              value={objectStorageForm.accessKeyId}
              onChange={(value) => setObjectStorageForm((current) => ({ ...current, accessKeyId: value }))}
            />
            <TextField
              label="AccessKey Secret"
              value={objectStorageForm.accessKeySecret}
              type="password"
              onChange={(value) => setObjectStorageForm((current) => ({ ...current, accessKeySecret: value }))}
            />
          </div>
        </div>

        {bootstrapStatus ? (
          <div className="mt-5 grid gap-3 text-xs text-slate-500 md:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
              <div className="font-medium text-slate-700">Bootstrap 本地存储</div>
              <div className="mt-1 break-all">{bootstrapStatus.cloud_user_config_database.bootstrap_storage_location}</div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3">
              <div className="font-medium text-slate-700">OSS 设置存储</div>
              <div className="mt-1 break-all">{bootstrapStatus.object_storage.storage_location}</div>
            </div>
          </div>
        ) : null}

        {errorMessage ? (
          <div className="mt-4 rounded-2xl border border-red-200 bg-red-50 px-4 py-3 text-sm leading-6 text-red-700">{errorMessage}</div>
        ) : null}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs leading-5 text-slate-500">当前目标：{runtimeLabel}</div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void refreshRuntimeAuth()}
              disabled={submitPending}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:border-[#4f6f96]/45 hover:text-slate-950 disabled:cursor-wait disabled:opacity-60"
            >
              重新检查
            </button>
            <button
              type="button"
              onClick={() => void submitRuntimeBootstrap()}
              disabled={submitPending || Boolean(bootstrapStatus?.restart_required)}
              className="rounded-xl bg-[#263a63] px-4 py-2 text-sm font-medium text-white shadow-[0_12px_28px_rgba(38,58,99,0.18)] transition hover:bg-[#304875] disabled:cursor-wait disabled:bg-slate-300 disabled:shadow-none"
            >
              {submitPending ? "正在校验并保存..." : "校验连接并保存"}
            </button>
          </div>
        </div>
      </section>
    </div>
  )
}

function RuntimeBaseSelector(props: {
  runtimeBaseInput: string
  setRuntimeBaseInput: (value: string) => void
  applyRuntimeBase: () => void
  disabled: boolean
  runtimeBaseLocked: boolean
}) {
  const { runtimeBaseInput, setRuntimeBaseInput, applyRuntimeBase, disabled, runtimeBaseLocked } = props
  if (runtimeBaseLocked) {
    return (
      <label className="mt-5 block text-xs font-medium text-slate-600">
        Runtime API 地址（桌面版由 agent_runtime.yaml 管理）
        <input
          value={runtimeBaseInput}
          readOnly
          disabled
          className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-500 outline-none"
        />
        <div className="mt-1 text-xs leading-5 text-slate-500">
          正式桌面版只能连接 Electron 启动的本机 Runtime；该地址来自安装包内 agent_runtime.yaml，不能在前端覆盖。
        </div>
      </label>
    )
  }
  return (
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
          disabled={disabled}
          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 transition hover:border-[#4f6f96]/45 hover:text-slate-950 disabled:cursor-wait disabled:opacity-60"
        >
          应用
        </button>
      </div>
    </label>
  )
}

function TextField(props: {
  label: string
  value: string
  onChange: (value: string) => void
  type?: "text" | "password"
}) {
  const { label, value, onChange, type = "text" } = props
  return (
    <label className="block text-xs font-medium text-slate-600">
      {label}
      <input
        value={value}
        type={type}
        onChange={(event) => onChange(event.target.value)}
        className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-[#4f6f96]/55 focus:ring-2 focus:ring-[#4f6f96]/10"
      />
    </label>
  )
}
