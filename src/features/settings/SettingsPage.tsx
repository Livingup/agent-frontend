import { useEffect, useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertCircle,
  Bot,
  Brain,
  CheckCircle2,
  Database,
  FileText,
  FolderOpen,
  HardDrive,
  Loader2,
  MessageSquareText,
  Plug,
  Save,
  Server,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react"

import {
  disableConnectionChannelRemoteAccess,
  enableConnectionChannelRemoteAccess,
  getConnectionChannelSettings,
  getConnectionChannelStatus,
  getObjectStorageSettings,
  getSystemSettings,
  updateConnectionChannelSettings,
  updateObjectStorageSettings,
  type ConnectionChannelSettings,
  type ConnectionChannelSettingsBody,
  type ConnectionChannelStatus,
  type ObjectStorageSettings,
  type ObjectStorageSettingsBody,
  type PersistenceInventoryItem,
  type SystemSettingsSnapshot,
} from "@/features/settings/settingsApi"

type ConfigRecord = Record<string, unknown>
type FieldKind = "text" | "number" | "path" | "url" | "provider" | "secret"

type FieldDefinition = {
  path: string[]
  label: string
  hint: string
  kind?: FieldKind
}

type ModuleDefinition = {
  section: string
  title: string
  purpose: string
  icon: LucideIcon
  fields: FieldDefinition[]
  nestedGroups?: Array<{
    path: string[]
    title: string
    purpose: string
    fields: FieldDefinition[]
  }>
}

type ServiceDomainDefinition = {
  title: string
  description: string
  modules: ModuleDefinition[]
}

const SERVICE_DOMAINS: ServiceDomainDefinition[] = [
  {
    title: "基础运行服务",
    description: "配置后端 REST API 服务从哪里接收请求。",
    modules: [
      {
        section: "agent_runtime_service",
        title: "REST API 服务入口",
        purpose: "这组配置决定后端 REST API 服务默认监听在哪个地址和端口。",
        icon: Server,
        fields: [
          { path: ["service_host"], label: "API 监听地址", hint: "监听地址：只给本机前端使用填 127.0.0.1；需要局域网电脑、手机、Docker 容器等访问这台电脑上的后端时填 0.0.0.0。" },
          { path: ["service_port"], label: "API 端口", hint: "后端服务端口", kind: "number" },
        ],
      },
    ],
  },
  {
    title: "多模态文件资源服务",
    description: "统一管理 Agent 运行中产生或上传的图片、PDF、附件等多模态文件资源，负责本地缓存、对象存储和公共访问地址。",
    modules: [
      {
        section: "file_resource_service",
        title: "统一文件资源服务",
        purpose: "这组配置控制文件资源如何批量处理、存放到哪里、以及生成什么公共 URL 给前端或模型访问。",
        icon: HardDrive,
        fields: [
          { path: ["file_resource_batch_limit"], label: "单次批量处理上限", hint: "限制一次接口调用最多接收多少个文件。调大可以一次上传更多文件，调小可以减少单次请求占用的内存和 I/O。", kind: "number" },
          { path: ["local_resource_storage_root_path"], label: "本地文件缓存目录", hint: "后端把上传的图片、PDF 等文件先保存到这个本机目录。需要迁移数据盘或清理缓存位置时改这里。", kind: "path" },
        ],
      },
    ],
  },
  {
    title: "Agent 运行与会话",
    description: "保存 Agent 对话消息、任务实例运行态、父子关系和执行 Trace。",
    modules: [
      {
        section: "conversation_repository",
        title: "会话消息存储",
        purpose: "这组配置决定历史对话消息保存在哪里。SQLite 保存会话索引和元数据，JSONL 保存消息正文。",
        icon: MessageSquareText,
        fields: [{ path: ["data_dir"], label: "会话数据目录", hint: "保存聊天线程、消息索引和消息正文的目录。换目录后，旧目录里的历史会话不会自动出现在新目录中。", kind: "path" }],
      },
      {
        section: "agent_runtime",
        title: "Agent 运行态仓储",
        purpose: "这组配置保存 Agent task、instance、父子关系和执行轨迹，用于支撑多 Agent 并发运行和追踪。",
        icon: Bot,
        fields: [
          { path: ["repository_type"], label: "运行态仓储类型", hint: "决定 Agent 任务状态保存在哪里。当前服务配置使用 sqlite，会落盘并支持本机多进程共享运行态。", kind: "provider" },
          { path: ["data_dir"], label: "运行态数据库目录", hint: "保存 Agent task、instance、父子关系数据库的目录。迁移这个目录会影响运行中的任务状态能否被继续读取。", kind: "path" },
          { path: ["trace_dir"], label: "执行 Trace 目录", hint: "每个 Agent 实例会将自己的对话执行过程保存为 Markdown trace 文件", kind: "path" },
        ],
      },

    ],
  },
  {
    title: "Agent 能力与定义仓储",
    description: "配置 Prompt 片段、Skill 仓库、MCP 服务配置和 Agent 静态定义文件的位置，是 Agent 能力装配的数据来源。",
    modules: [
      {
        section: "prompt_template",
        title: "提示词模板仓储",
        purpose: "这组配置告诉系统从哪里读取可复用 Prompt snippets。",
        icon: FileText,
        fields: [{ path: ["snippets_dir"], label: "Prompt 片段目录", hint: "系统从这里读取可复用提示词片段。Agent 定义引用 template_id 时，会到这个目录查找对应片段。", kind: "path" }],
      },
      {
        section: "skill_service",
        title: "Skill 仓库",
        purpose: "这组配置提供 Skill 仓库根目录默认值；实际用户目录可在上方用户设置中修改。",
        icon: Brain,
        fields: [
          { path: ["skills_dir"], label: "Skill 根目录默认值", hint: "没有用户设置时使用的 Skill 仓库根目录。", kind: "path" },
          { path: ["settings_dir"], label: "Skill 设置数据库目录", hint: "保存用户配置的 Skill 根目录。", kind: "path" },
        ],
      },
      {
        section: "mcp_client",
        title: "MCP 服务配置仓储",
        purpose: "这组配置告诉 MCP 客户端从哪里读取 MCP 服务配置 YAML。",
        icon: Plug,
        fields: [{ path: ["config_dir"], label: "MCP 服务配置目录", hint: "系统从这里读取 MCP 服务配置。目录中的每个 YAML 文件对应一个可连接的 MCP 服务。", kind: "path" }],
      },
      {
        section: "agent_definition",
        title: "Agent 定义仓储",
        purpose: "这组配置告诉系统从哪里读取 Agent 静态定义文件。",
        icon: ShieldCheck,
        fields: [{ path: ["definitions_dir"], label: "Agent 定义目录", hint: "系统从这里读取 Agent 静态定义。每个 YAML 文件定义一个 Agent，文件名就是 agent_id。", kind: "path" }],
      },
    ],
  },
  {
    title: "LLM 模型注册表",
    description: "配置模型元数据、服务商定义和执行策略 SQLite 数据库的存储根目录。",
    modules: [
      {
        section: "llm_model_registry",
        title: "LLM Registry SQLite 仓储",
        purpose: "这组配置告诉系统从哪里读取和保存模型元数据、服务商定义和执行策略。运行期权威数据是 SQLite，legacy YAML 只作为一次性迁移输入。",
        icon: Database,
        fields: [{ path: ["registry_dir"], label: "注册表根目录", hint: "系统在这里维护 llm_model_registry.sqlite3 和图像生成专用注册表数据库；模型、服务商和策略以 SQLite 为运行期权威数据。", kind: "path" }],
      },
    ],
  },
]

export function SettingsPage() {
  const queryClient = useQueryClient()
  const systemSettingsQuery = useQuery({ queryKey: ["settings", "system-settings"], queryFn: getSystemSettings })
  const connectionChannelQuery = useQuery({ queryKey: ["settings", "connection-channel"], queryFn: getConnectionChannelSettings })
  const connectionChannelStatusQuery = useQuery({ queryKey: ["settings", "connection-channel", "status"], queryFn: getConnectionChannelStatus })
  const objectStorageQuery = useQuery({ queryKey: ["settings", "object-storage"], queryFn: getObjectStorageSettings })

  const cacheConnectionChannelStatus = (next: ConnectionChannelStatus) => {
    queryClient.setQueryData(["settings", "connection-channel", "status"], next)
    queryClient.setQueryData(["settings", "connection-channel"], settingsFromConnectionChannelStatus(next))
  }

  const connectionChannelMutation = useMutation({
    mutationFn: updateConnectionChannelSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(["settings", "connection-channel"], next)
      void queryClient.invalidateQueries({ queryKey: ["settings", "connection-channel", "status"] })
      void queryClient.invalidateQueries({ queryKey: ["settings", "system-settings"] })
    },
  })
  const enableConnectionChannelMutation = useMutation({
    mutationFn: enableConnectionChannelRemoteAccess,
    onSuccess: (next) => {
      cacheConnectionChannelStatus(next)
      void queryClient.invalidateQueries({ queryKey: ["settings", "system-settings"] })
    },
  })
  const disableConnectionChannelMutation = useMutation({
    mutationFn: disableConnectionChannelRemoteAccess,
    onSuccess: (next) => {
      cacheConnectionChannelStatus(next)
      void queryClient.invalidateQueries({ queryKey: ["settings", "system-settings"] })
    },
  })
  const objectStorageMutation = useMutation({
    mutationFn: updateObjectStorageSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(["settings", "object-storage"], next)
    },
  })

  return (
    <div className="h-full overflow-auto px-8 py-7">
      <header className="mb-7">
        <h1 className="text-3xl font-semibold tracking-tight">系统服务配置</h1>
      </header>

      <UserSettingsPanel
        connectionChannelSettings={connectionChannelQuery.data}
        connectionChannelStatus={connectionChannelStatusQuery.data}
        connectionChannelLoading={connectionChannelQuery.isLoading}
        connectionChannelStatusLoading={connectionChannelStatusQuery.isLoading}
        connectionChannelError={connectionChannelQuery.error}
        connectionChannelStatusError={connectionChannelStatusQuery.error}
        connectionChannelSaving={connectionChannelMutation.isPending}
        connectionChannelSaveError={connectionChannelMutation.error}
        connectionChannelActionPending={enableConnectionChannelMutation.isPending || disableConnectionChannelMutation.isPending}
        connectionChannelActionError={enableConnectionChannelMutation.error ?? disableConnectionChannelMutation.error}
        onSaveConnectionChannel={(body) => connectionChannelMutation.mutate(body)}
        onEnableConnectionChannel={() => enableConnectionChannelMutation.mutate()}
        onDisableConnectionChannel={() => disableConnectionChannelMutation.mutate()}
        objectStorageSettings={objectStorageQuery.data}
        objectStorageLoading={objectStorageQuery.isLoading}
        objectStorageError={objectStorageQuery.error}
        objectStorageSaving={objectStorageMutation.isPending}
        objectStorageSaveError={objectStorageMutation.error}
        onSaveObjectStorage={(body) => objectStorageMutation.mutate(body)}
      />

      <SystemSettingsPanel
        data={systemSettingsQuery.data}
        isLoading={systemSettingsQuery.isLoading}
        error={systemSettingsQuery.error}
      />
    </div>
  )
}

function settingsFromConnectionChannelStatus(status: ConnectionChannelStatus): ConnectionChannelSettings {
  return {
    cloud_service_host: status.cloud_service_host,
    cloud_service_port: status.cloud_service_port,
    configured: status.configured,
    remote_access_enabled: status.remote_access_enabled,
    authority: status.authority,
    updated_at: status.updated_at,
    db_path: status.db_path,
    warning_message: status.warning_message,
  }
}

function SystemSettingsPanel({
  data,
  isLoading,
  error,
}: {
  data: SystemSettingsSnapshot | undefined
  isLoading: boolean
  error: unknown
}) {
  if (isLoading) {
    return (
      <div className="flex h-40 items-center justify-center gap-2 rounded-2xl border border-app-border/80 bg-app-surface/80 text-sm text-app-secondary">
        <Loader2 size={18} className="animate-spin" />
        加载中
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
        <div className="mb-2 flex items-center gap-2 font-medium">
          <AlertCircle size={16} />
          加载失败
        </div>
        <div className="break-words text-red-700/80">{error instanceof Error ? error.message : "请求失败"}</div>
      </div>
    )
  }

  return data ? <SystemSettingsContent data={data} /> : null
}

function UserSettingsPanel({
  connectionChannelSettings,
  connectionChannelStatus,
  connectionChannelLoading,
  connectionChannelStatusLoading,
  connectionChannelError,
  connectionChannelStatusError,
  connectionChannelSaving,
  connectionChannelSaveError,
  connectionChannelActionPending,
  connectionChannelActionError,
  onSaveConnectionChannel,
  onEnableConnectionChannel,
  onDisableConnectionChannel,
  objectStorageSettings,
  objectStorageLoading,
  objectStorageError,
  objectStorageSaving,
  objectStorageSaveError,
  onSaveObjectStorage,
}: {
  connectionChannelSettings: ConnectionChannelSettings | undefined
  connectionChannelStatus: ConnectionChannelStatus | undefined
  connectionChannelLoading: boolean
  connectionChannelStatusLoading: boolean
  connectionChannelError: unknown
  connectionChannelStatusError: unknown
  connectionChannelSaving: boolean
  connectionChannelSaveError: unknown
  connectionChannelActionPending: boolean
  connectionChannelActionError: unknown
  onSaveConnectionChannel: (body: ConnectionChannelSettingsBody) => void
  onEnableConnectionChannel: () => void
  onDisableConnectionChannel: () => void
  objectStorageSettings: ObjectStorageSettings | undefined
  objectStorageLoading: boolean
  objectStorageError: unknown
  objectStorageSaving: boolean
  objectStorageSaveError: unknown
  onSaveObjectStorage: (body: ObjectStorageSettingsBody) => void
}) {
  return (
    <section className="mb-7 space-y-5">
      <ConnectionChannelSettingsCard
        settings={connectionChannelSettings}
        status={connectionChannelStatus}
        isLoading={connectionChannelLoading}
        statusLoading={connectionChannelStatusLoading}
        error={connectionChannelError}
        statusError={connectionChannelStatusError}
        saving={connectionChannelSaving}
        saveError={connectionChannelSaveError}
        actionPending={connectionChannelActionPending}
        actionError={connectionChannelActionError}
        onSave={onSaveConnectionChannel}
        onEnable={onEnableConnectionChannel}
        onDisable={onDisableConnectionChannel}
      />
      <ObjectStorageSettingsCard
        settings={objectStorageSettings}
        isLoading={objectStorageLoading}
        error={objectStorageError}
        saving={objectStorageSaving}
        saveError={objectStorageSaveError}
        onSave={onSaveObjectStorage}
      />
    </section>
  )
}

function ConnectionChannelSettingsCard({
  settings,
  status,
  isLoading,
  statusLoading,
  error,
  statusError,
  saving,
  saveError,
  actionPending,
  actionError,
  onSave,
  onEnable,
  onDisable,
}: {
  settings: ConnectionChannelSettings | undefined
  status: ConnectionChannelStatus | undefined
  isLoading: boolean
  statusLoading: boolean
  error: unknown
  statusError: unknown
  saving: boolean
  saveError: unknown
  actionPending: boolean
  actionError: unknown
  onSave: (body: ConnectionChannelSettingsBody) => void
  onEnable: () => void
  onDisable: () => void
}) {
  const [host, setHost] = useState("")
  const [port, setPort] = useState("")

  useEffect(() => {
    if (!settings) return
    setHost(settings.cloud_service_host ?? "")
    setPort(settings.cloud_service_port === null || settings.cloud_service_port === undefined ? "" : String(settings.cloud_service_port))
  }, [settings])

  if (isLoading) return <LoadingCard label="正在加载当前电脑远程访问设置" />
  if (error || !settings) return <ErrorCard title="当前电脑远程访问设置加载失败" error={error} />

  const trimmedHost = host.trim()
  const trimmedPort = port.trim()
  const dirty =
    trimmedHost !== (settings.cloud_service_host ?? "") ||
    trimmedPort !== (settings.cloud_service_port === null || settings.cloud_service_port === undefined ? "" : String(settings.cloud_service_port))
  const validationError = validateConnectionChannelFields(trimmedHost, trimmedPort)
  const configured = status?.configured ?? settings.configured
  const remoteAccessEnabled = status?.remote_access_enabled ?? settings.remote_access_enabled
  const effectiveAuthority = status?.authority ?? settings.authority ?? (trimmedHost && trimmedPort ? `${trimmedHost}:${trimmedPort}` : "未配置")
  const tunnelState = status?.tunnel_state ?? (statusLoading ? "loading" : configured ? remoteAccessEnabled ? "unknown" : "disabled" : "not_configured")
  const tunnelStateMessage = status?.tunnel_state_message ?? (statusLoading ? "正在读取当前电脑远程访问通道状态。" : "尚未读取到当前电脑远程访问通道状态。")
  const enableDisabled = !configured || dirty || Boolean(validationError) || saving || actionPending
  const disableDisabled = !remoteAccessEnabled || saving || actionPending
  const endpointVersionChanged = Boolean(status?.applied_config_version && status.current_config_version && status.applied_config_version !== status.current_config_version)

  return (
    <section className="rounded-2xl border border-app-border/80 bg-app-surface/80">
      <div className="flex items-start justify-between gap-4 border-b border-app-border/80 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold text-app-primary">当前电脑远程浏览器访问</h2>
          <p className="mt-1 text-sm leading-6 text-app-secondary">
            这里只配置当前这台电脑 / 本机 Runtime 的远程浏览器访问入口。Host、端口、开启状态和 FRP controller 元数据只保存到本机 Runtime，不写入 cloud PostgreSQL 或跨设备同步配置。
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <StatusPill ok={configured} okLabel="入口已配置" failLabel="入口未配置" />
          <StatusPill ok={remoteAccessEnabled} okLabel="远程访问已开启" failLabel="远程访问已关闭" />
        </div>
      </div>
      <div className="grid gap-4 p-5 md:grid-cols-2">
        <SettingsField label="当前电脑云服务 Host / 域名" hint="只填写 IPv4、域名或 localhost；不要包含协议、路径或端口。">
          <input value={host} onChange={(event) => setHost(event.target.value)} placeholder="例如 agent.example.com" className={inputClassName} />
        </SettingsField>
        <SettingsField label="当前电脑云服务端口" hint="1 到 65535 的整数；端口不要混写到 Host 中。">
          <input value={port} onChange={(event) => setPort(event.target.value)} placeholder="例如 443" className={inputClassName} />
        </SettingsField>
        <div className="md:col-span-2">
          <ReadonlySettingsValue label="当前电脑远程入口 Authority" value={effectiveAuthority} valueHint="保存 Host/端口后由后端权威生成" />
        </div>
      </div>
      <div className="space-y-3 px-5 pb-4">
        <InlineMessage tone="info" text="安全默认值：仅保存 Host/端口不会自动开启远程访问，也不会自动启动或重启 FRP；必须点击“开启当前电脑远程访问”才会记录开启意图。" />
        {!configured ? <InlineMessage tone="warn" text="远程浏览器入口当前不可用：请先保存有效的 Host 和端口；未配置时只禁用远程浏览器入口，不影响本机桌面或本机浏览器继续使用。" /> : null}
        {dirty && remoteAccessEnabled ? <InlineMessage tone="warn" text="远程访问已开启时修改 Host/端口不会静默重启通道；保存后需要关闭并重新开启，或等待状态提示 restart_required 后显式处理。" /> : null}
        {settings.warning_message ? <InlineMessage tone="warn" text={settings.warning_message} /> : null}
        {statusError ? <InlineMessage tone="warn" text={`状态读取失败：${errorToMessage(statusError, "请求失败。")}`} /> : null}
      </div>
      <div className="border-t border-app-border/80 px-5 py-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <StatusBadge state={tunnelState} />
          {statusLoading ? <Loader2 size={14} className="animate-spin text-app-muted" /> : null}
          <span className="text-sm leading-6 text-app-secondary">{tunnelStateMessage}</span>
        </div>
        {endpointVersionChanged ? <InlineMessage tone="warn" text="已应用配置版本与当前 Host/端口不一致；请关闭后重新开启当前电脑远程访问，使通道显式采用新入口。" /> : null}
        {status?.controller === "unsupported" ? <InlineMessage tone="warn" text="当前后端使用 unsupported / safe no-op FRP controller：只记录本机开启/关闭意图和状态，不会启动、停止、接管任何 frpc 进程、计划任务或外部 FRP 配置。" /> : null}
        {actionError ? <InlineMessage tone="error" text={errorToMessage(actionError, "远程访问操作失败。")} /> : null}
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          <ReadonlySettingsValue label="FRP controller" value={status?.controller ?? "未读取"} valueHint="后端 south gateway 状态" />
          <ReadonlySettingsValue label="当前配置版本" value={status?.current_config_version ?? "未配置"} valueHint="Host:Port" />
          <ReadonlySettingsValue label="已应用配置版本" value={status?.applied_config_version ?? "尚未应用"} valueHint="上次开启时记录" />
          <ReadonlySettingsValue label="托管任务/进程" value={managedRuntimeValue(status)} valueHint="仅 app-owned controller 可写" />
          <ReadonlySettingsValue label="owner / tunnel" value={ownerTunnelValue(status)} valueHint="本机 controller 元数据" />
          <ReadonlySettingsValue label="最后错误" value={status?.last_error_message ?? "无"} valueHint="后端记录" />
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={enableDisabled}
            onClick={onEnable}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-xs font-medium text-white transition hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
            title={dirty ? "请先保存 Host/端口后再开启" : undefined}
          >
            {actionPending && !remoteAccessEnabled ? <Loader2 size={13} className="animate-spin" /> : <CheckCircle2 size={13} />}
            开启当前电脑远程访问
          </button>
          <button
            type="button"
            disabled={disableDisabled}
            onClick={onDisable}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-app-border/80 bg-app-surface px-3 text-xs font-medium text-app-secondary transition hover:border-amber-300 hover:text-amber-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {actionPending && remoteAccessEnabled ? <Loader2 size={13} className="animate-spin" /> : <AlertCircle size={13} />}
            关闭远程访问（保留 Host/端口）
          </button>
          {enableDisabled && !remoteAccessEnabled && configured && dirty ? <span className="text-xs text-app-muted">请先保存当前 Host/端口修改后再开启。</span> : null}
        </div>
      </div>
      <SettingsFooter
        dbPath={settings.db_path}
        dirty={dirty}
        saving={saving}
        validationError={validationError}
        saveError={saveError}
        onSave={() => onSave({
          cloud_service_host: trimmedHost || null,
          cloud_service_port: trimmedPort || null,
        })}
      />
    </section>
  )
}

function ObjectStorageSettingsCard({
  settings,
  isLoading,
  error,
  saving,
  saveError,
  onSave,
}: {
  settings: ObjectStorageSettings | undefined
  isLoading: boolean
  error: unknown
  saving: boolean
  saveError: unknown
  onSave: (body: ObjectStorageSettingsBody) => void
}) {
  const [accessKeyId, setAccessKeyId] = useState("")
  const [accessKeySecret, setAccessKeySecret] = useState("")

  useEffect(() => {
    if (!settings) return
    setAccessKeyId(settings.object_storage_access_key_id ?? "")
    setAccessKeySecret(settings.object_storage_access_key_secret ?? "")
  }, [settings])

  const dirty = settings
    ? accessKeyId !== (settings.object_storage_access_key_id ?? "") ||
      accessKeySecret !== (settings.object_storage_access_key_secret ?? "")
    : false
  const configured = Boolean(
    settings?.object_storage_access_key_id_configured &&
    settings.object_storage_access_key_secret_configured,
  )

  if (isLoading) return <LoadingCard label="正在加载 OSS 用户设置" />
  if (error || !settings) return <ErrorCard title="OSS 设置加载失败" error={error} />

  return (
    <section className="rounded-2xl border border-app-border/80 bg-app-surface/80">
      <div className="flex items-start justify-between gap-4 border-b border-app-border/80 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold text-app-primary">对象存储用户设置</h2>
          <p className="mt-1 text-sm leading-6 text-app-secondary">OSS 服务商、Endpoint、Region、Bucket 和对象路径使用产品内置默认值；用户只需要配置访问密钥。</p>
        </div>
        <StatusPill ok={configured} okLabel="已配置" failLabel="未完整配置" />
      </div>
      <div className="grid gap-4 p-5 md:grid-cols-2">
        <ReadonlySettingsValue label="服务商" value={settings.gateway_provider} />
        <ReadonlySettingsValue label="Region" value={settings.object_storage_region} />
        <ReadonlySettingsValue label="Endpoint" value={settings.object_storage_endpoint} />
        <ReadonlySettingsValue label="Bucket" value={settings.object_storage_bucket_name} />
        <ReadonlySettingsValue label="对象 Key 前缀" value={settings.object_storage_object_key_prefix} />
        <ReadonlySettingsValue label="连接超时秒数" value={String(settings.connect_timeout_seconds)} />
        <div className="md:col-span-2">
          <ReadonlySettingsValue label="公共访问 URL 前缀" value={settings.object_storage_public_base_url} />
        </div>
        <SettingsField label="AccessKey ID" hint={settings.object_storage_access_key_id_configured ? "已配置；留空表示不覆盖。" : "尚未配置。"}>
          <input value={accessKeyId} onChange={(event) => setAccessKeyId(event.target.value)} placeholder={settings.object_storage_access_key_id_configured ? "已配置，输入新值可覆盖" : ""} className={inputClassName} />
        </SettingsField>
        <SettingsField label="AccessKey Secret" hint={settings.object_storage_access_key_secret_configured ? "已配置；留空表示不覆盖。" : "尚未配置。"}>
          <input value={accessKeySecret} onChange={(event) => setAccessKeySecret(event.target.value)} placeholder={settings.object_storage_access_key_secret_configured ? "已配置，输入新值可覆盖" : ""} className={inputClassName} />
        </SettingsField>
      </div>
      <SettingsFooter
        dbPath={settings.db_path}
        dirty={dirty}
        saving={saving}
        validationError={null}
        saveError={saveError}
        onSave={() => onSave({
          gateway_provider: settings.gateway_provider,
          object_storage_endpoint: settings.object_storage_endpoint,
          object_storage_region: settings.object_storage_region,
          object_storage_bucket_name: settings.object_storage_bucket_name,
          object_storage_public_base_url: settings.object_storage_public_base_url,
          object_storage_object_key_prefix: settings.object_storage_object_key_prefix,
          object_storage_access_key_id: accessKeyId.trim() ? accessKeyId : undefined,
          object_storage_access_key_secret: accessKeySecret.trim() ? accessKeySecret : undefined,
          connect_timeout_seconds: settings.connect_timeout_seconds,
        })}
      />
    </section>
  )
}

const inputClassName = "h-10 w-full rounded-lg border border-app-border/80 bg-app-surface/85 px-3 font-mono text-sm text-app-primary outline-none placeholder:text-app-subtle focus:border-sky-400/50"

function SettingsField({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1.5 flex flex-wrap items-baseline gap-2">
        <span className="text-sm font-medium text-app-primary">{label}</span>
        <span className="text-xs text-app-muted">{hint}</span>
      </div>
      {children}
    </label>
  )
}

function ReadonlySettingsValue({ label, value, valueHint = "产品内置值" }: { label: string; value: string; valueHint?: string }) {
  return (
    <div className="block">
      <div className="mb-1.5 flex flex-wrap items-baseline gap-2">
        <span className="text-sm font-medium text-app-primary">{label}</span>
        <span className="text-xs text-app-muted">{valueHint}</span>
      </div>
      <div className="min-h-10 rounded-lg border border-app-border/80 bg-app-surface/70 px-3 py-2 font-mono text-sm text-app-secondary">
        {value || "未设置"}
      </div>
    </div>
  )
}

function SettingsFooter({
  dbPath,
  dirty,
  saving,
  validationError,
  saveError,
  onSave,
}: {
  dbPath: string
  dirty: boolean
  saving: boolean
  validationError: string | null
  saveError: unknown
  onSave: () => void
}) {
  return (
    <div className="border-t border-app-border/80 px-5 py-4">
      {validationError ? <InlineMessage tone="warn" text={validationError} /> : null}
      {saveError ? <InlineMessage tone="error" text={saveError instanceof Error ? saveError.message : "保存失败。"} /> : null}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={!dirty || saving || Boolean(validationError)}
          onClick={onSave}
          className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-sky-600 px-3 text-xs font-medium text-white transition hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? <Loader2 size={13} className="animate-spin" /> : <Save size={13} />}
          保存设置
        </button>
        <span className="min-w-0 truncate text-xs text-app-muted">设置数据库：<span className="font-mono">{dbPath}</span></span>
      </div>
    </div>
  )
}

function InlineMessage({ tone, text }: { tone: "info" | "warn" | "error"; text: string }) {
  const className = tone === "info"
    ? "mb-2 flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 p-3 text-xs text-sky-800"
    : tone === "warn"
      ? "mb-2 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800"
      : "mb-2 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700"
  return (
    <div className={className}>
      {tone === "info" ? <CheckCircle2 size={13} className="mt-0.5 shrink-0" /> : <AlertCircle size={13} className="mt-0.5 shrink-0" />}
      {text}
    </div>
  )
}

function StatusBadge({ state }: { state: string }) {
  const stateLabel: Record<string, string> = {
    not_configured: "未配置",
    disabled: "已关闭",
    starting: "启动中",
    enabled: "已开启",
    start_failed: "启动失败",
    stopping: "关闭中",
    stop_failed: "关闭失败",
    unsupported: "暂不支持",
    unmanaged: "非本应用托管",
    restart_required: "需重启通道",
    loading: "读取中",
    unknown: "未知",
  }
  const stateClassName = state === "enabled"
    ? "border-emerald-200 bg-emerald-50 text-emerald-700"
    : state === "disabled" || state === "not_configured"
      ? "border-slate-200 bg-slate-50 text-slate-600"
      : state === "unsupported" || state === "restart_required" || state === "unmanaged"
        ? "border-amber-200 bg-amber-50 text-amber-700"
        : state.includes("failed")
          ? "border-red-200 bg-red-50 text-red-700"
          : "border-sky-200 bg-sky-50 text-sky-700"
  return <span className={`inline-flex shrink-0 rounded-full border px-2.5 py-1 text-xs ${stateClassName}`}>{stateLabel[state] ?? state}</span>
}

function managedRuntimeValue(status: ConnectionChannelStatus | undefined): string {
  if (!status) return "未读取"
  const parts = [
    status.managed_task_name ? `task=${status.managed_task_name}` : null,
    status.managed_pid !== null && status.managed_pid !== undefined ? `pid=${status.managed_pid}` : null,
    status.managed_config_path ? `config=${status.managed_config_path}` : null,
  ].filter((part): part is string => Boolean(part))
  return parts.length ? parts.join(" / ") : "无 app-owned 资源"
}

function ownerTunnelValue(status: ConnectionChannelStatus | undefined): string {
  if (!status) return "未读取"
  const parts = [
    status.owner_id ? `owner=${status.owner_id}` : null,
    status.managed_tunnel_id ? `tunnel=${status.managed_tunnel_id}` : null,
    status.controller_owner_marker ? `marker=${status.controller_owner_marker}` : null,
  ].filter((part): part is string => Boolean(part))
  return parts.length ? parts.join(" / ") : "无 owner 元数据"
}

function errorToMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback
}

function validateConnectionChannelFields(host: string, port: string): string | null {
  if (!host && !port) return null
  if (!host) return "当前电脑远程访问 Host 未配置时，端口也必须留空。"
  if (!port) return "当前电脑远程访问 Host 已配置时，必须填写端口。"
  if (host.includes("://")) return "Host 只填写 IP 或域名，不要包含 http/https/ws/wss 协议。"
  if (/[/?#]/.test(host)) return "Host 不能包含路径、查询参数或片段。"
  if (/\s|[\u0000-\u001f\u007f]/.test(host)) return "Host 不能包含空白字符或控制字符。"
  if (host.startsWith("[") || host.endsWith("]") || host.includes(":")) return "当前电脑远程访问 Host 暂不支持 IPv6，也不要把端口混写到 Host 中。"
  if (!/^\d+$/.test(port)) return "当前电脑远程访问端口必须是 1 到 65535 之间的整数。"
  const numericPort = Number.parseInt(port, 10)
  if (numericPort < 1 || numericPort > 65535) return "当前电脑远程访问端口必须是 1 到 65535 之间的整数。"
  return null
}

function StatusPill({ ok, okLabel, failLabel }: { ok: boolean; okLabel: string; failLabel: string }) {
  return (
    <div className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${ok ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}>
      {ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
      {ok ? okLabel : failLabel}
    </div>
  )
}

function LoadingCard({ label }: { label: string }) {
  return (
    <div className="flex h-48 items-center justify-center gap-2 rounded-2xl border border-app-border/80 bg-app-surface/80 text-sm text-app-secondary">
      <Loader2 size={16} className="animate-spin" />
      {label}
    </div>
  )
}

function ErrorCard({ title, error }: { title: string; error: unknown }) {
  return (
    <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
      <div className="mb-2 flex items-center gap-2 font-medium">
        <AlertCircle size={16} />
        {title}
      </div>
      <div>{error instanceof Error ? error.message : "请求失败。"}</div>
    </div>
  )
}

function SystemSettingsContent({ data }: { data: SystemSettingsSnapshot }) {
  const config = data.raw_config
  const homeDir = inferHomeDir(data.config_path)

  return (
    <article className="space-y-6">
      <div className="flex min-w-0 items-center gap-2 rounded-2xl border border-app-border/80 bg-app-surface/80 px-5 py-4 text-sm text-app-secondary">
        <FolderOpen size={15} className="shrink-0 text-app-muted" />
        <span className="shrink-0 text-app-muted">配置文件</span>
        <span className="truncate font-mono text-app-primary">{data.config_path}</span>
      </div>

      <PersistenceInventoryPanel items={data.persistence_inventory ?? []} />

      <div className="space-y-5">
        {SERVICE_DOMAINS.map((domain) => (
          <ServiceDomainSection key={domain.title} domain={domain} config={config} sectionNames={data.section_names} homeDir={homeDir} />
        ))}
      </div>
    </article>
  )
}

const PERSISTENCE_SCOPE_ORDER = [
  "user_global_reusable_config",
  "machine_local_config",
  "project_workspace_data",
  "runtime_history_diagnostic_state",
]

const PERSISTENCE_SCOPE_LABELS: Record<string, string> = {
  user_global_reusable_config: "用户级可复用配置",
  machine_local_config: "机器本地配置",
  project_workspace_data: "项目/工作区数据",
  runtime_history_diagnostic_state: "运行历史/诊断状态",
}

const SYNC_RECOMMENDATION_LABELS: Record<string, string> = {
  server_sync_candidate: "建议服务端同步",
  field_level_review: "需字段级评审",
  local_only: "仅本机保留",
  project_bound_local_state: "项目绑定本地状态",
  local_runtime_history: "本机运行历史",
  local_runtime_artifacts: "本机运行产物",
  security_local_or_dedicated_identity: "本地安全态/独立身份体系",
  diagnostic_local_only: "诊断本地保留",
  browser_local_only: "浏览器本地保留",
}

function PersistenceInventoryPanel({ items }: { items: PersistenceInventoryItem[] }) {
  if (items.length === 0) {
    return (
      <section className="rounded-2xl border border-app-border/80 bg-app-surface/80 p-5 text-sm text-app-secondary">
        当前后端没有返回持久化清单。
      </section>
    )
  }

  const candidateCount = items.filter((item) => item.server_sync_candidate).length
  const reviewCount = items.filter((item) => item.sync_recommendation === "field_level_review").length
  const localOnlyCount = items.length - candidateCount
  const groupedItems = PERSISTENCE_SCOPE_ORDER.map((scope) => ({
    scope,
    items: items.filter((item) => item.scope === scope),
  })).filter((group) => group.items.length > 0)

  return (
    <section className="overflow-hidden rounded-2xl border border-app-border/80 bg-app-surface/80">
      <div className="border-b border-app-border/80 px-5 py-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-app-primary">持久化与跨设备同步边界</h2>
            <p className="mt-1 text-sm leading-6 text-app-secondary">
              这份清单把当前本地 SQLite、YAML、JSON/JSONL、文件缓存和浏览器存储划分为用户级可复用配置、机器本地配置、项目/工作区数据，以及运行历史/诊断状态。
            </p>
          </div>
          <div className="grid min-w-52 grid-cols-3 gap-2 text-center text-xs">
            <InventoryMetric label="可同步候选" value={candidateCount} />
            <InventoryMetric label="需评审" value={reviewCount} />
            <InventoryMetric label="本地/项目态" value={localOnlyCount} />
          </div>
        </div>
      </div>
      <div className="divide-y divide-white/10">
        {groupedItems.map((group) => (
          <div key={group.scope} className="px-5 py-4">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-app-primary">{PERSISTENCE_SCOPE_LABELS[group.scope] ?? group.scope}</h3>
              <span className="rounded-full border border-app-border/80 bg-app-surface/85 px-2 py-0.5 text-[11px] text-app-muted">{group.items.length} 项</span>
            </div>
            <div className="grid gap-3 xl:grid-cols-2">
              {group.items.map((item) => (
                <PersistenceInventoryItemCard key={item.item_id} item={item} />
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function InventoryMetric({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-app-border/80 bg-app-surface/85 px-3 py-2">
      <div className="text-base font-semibold text-app-primary">{value}</div>
      <div className="text-app-muted">{label}</div>
    </div>
  )
}

function PersistenceInventoryItemCard({ item }: { item: PersistenceInventoryItem }) {
  return (
    <article className="min-w-0 rounded-xl border border-app-border/80 bg-app-surface/70 p-4">
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h4 className="truncate text-sm font-semibold text-app-primary">{item.title}</h4>
          <div className="mt-1 break-all font-mono text-[11px] text-app-muted">{item.storage_location}</div>
        </div>
        <span className="shrink-0 rounded-full border border-app-border/80 bg-app-surface/85 px-2 py-0.5 text-[11px] text-app-muted">
          {SYNC_RECOMMENDATION_LABELS[item.sync_recommendation] ?? item.sync_recommendation}
        </span>
      </div>
      <div className="mb-3 flex flex-wrap gap-2 text-[11px] text-app-muted">
        <span className="rounded-full border border-app-border/80 px-2 py-0.5">{item.storage_medium}</span>
        {item.server_sync_candidate ? <span className="rounded-full border border-app-border/80 px-2 py-0.5">服务端同步候选</span> : null}
        {item.config_sections.map((section) => (
          <span key={section} className="rounded-full border border-app-border/80 px-2 py-0.5 font-mono">{section}</span>
        ))}
      </div>
      <div className="space-y-3 text-xs leading-5 text-app-secondary">
        <div>
          <div className="mb-1 font-medium text-app-primary">实际持久化内容</div>
          <ul className="list-disc space-y-1 pl-4">
            {item.persisted_data.map((text) => <li key={text}>{text}</li>)}
          </ul>
        </div>
        <div>
          <div className="mb-1 font-medium text-app-primary">分类依据</div>
          <p>{item.rationale}</p>
        </div>
        {item.secret_handling ? (
          <div>
            <div className="mb-1 font-medium text-app-primary">敏感数据边界</div>
            <p>{item.secret_handling}</p>
          </div>
        ) : null}
        {item.migration_notes ? (
          <div>
            <div className="mb-1 font-medium text-app-primary">迁移提示</div>
            <p>{item.migration_notes}</p>
          </div>
        ) : null}
      </div>
    </article>
  )
}

function ServiceDomainSection({
  domain,
  config,
  sectionNames,
  homeDir,
}: {
  domain: ServiceDomainDefinition
  config: ConfigRecord
  sectionNames: string[]
  homeDir: string | undefined
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-app-border/80 bg-app-surface/70">
      <div className="border-b border-app-border/80 px-5 py-3">
        <h2 className="text-lg font-semibold text-app-primary">{domain.title}</h2>
        <p className="mt-1 text-sm leading-6 text-app-secondary">{domain.description}</p>
      </div>
      <div className="divide-y divide-white/10">
        {domain.modules.map((module) => (
          <ModuleCard key={module.section} module={module} config={config} present={sectionNames.includes(module.section)} homeDir={homeDir} />
        ))}
      </div>
    </section>
  )
}

function ModuleCard({
  module,
  config,
  present,
  homeDir,
}: {
  module: ModuleDefinition
  config: ConfigRecord
  present: boolean
  homeDir: string | undefined
}) {
  const Icon = module.icon
  const section = sectionRecord(config, module.section)

  return (
    <section className="min-w-0 px-5 py-4">
      <div className="mb-3 flex min-w-0 items-center gap-2">
        <Icon size={15} className="shrink-0 text-app-accent-muted" />
        <h3 className="text-sm font-semibold text-app-primary">{module.title}</h3>
        <span className="truncate font-mono text-xs text-app-muted">{module.section}</span>
      </div>

      <div>
        {present ? (
          <div className="overflow-hidden rounded-xl border border-app-border/80">
            <div className="hidden grid-cols-[15rem_minmax(14rem,1fr)_minmax(24rem,1.5fr)] gap-4 border-b border-app-border/80 bg-app-surface/80 px-4 py-2 text-xs text-app-muted xl:grid">
              <div>配置项</div>
              <div>当前值</div>
              <div>说明</div>
            </div>
            <div className="divide-y divide-white/10">
              {module.fields.map((field) => (
                <FieldRow key={field.path.join(".")} section={module.section} field={field} value={readPath(section, field.path)} homeDir={homeDir} />
              ))}

              {module.nestedGroups?.map((group) => {
                const groupValue = readPath(section, group.path)
                if (!isRecord(groupValue)) return null

                return (
                  <div key={group.path.join(".")}>
                    <div className="bg-white/[0.025] px-4 py-2">
                      <div className="text-xs font-medium text-app-secondary">{group.title}</div>
                    </div>
                    {group.fields.map((field) => (
                      <FieldRow
                        key={[...group.path, ...field.path].join(".")}
                        section={module.section}
                        parentPath={group.path}
                        field={field}
                        value={readPath(groupValue, field.path)}
                        homeDir={homeDir}
                      />
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
        ) : (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">当前 YAML 文件中没有这个配置段。</div>
        )}
      </div>
    </section>
  )
}

function FieldRow({
  section,
  parentPath = [],
  field,
  value,
  homeDir,
}: {
  section: string
  parentPath?: string[]
  field: FieldDefinition
  value: unknown
  homeDir: string | undefined
}) {
  const text = displayValue(value, field.kind, homeDir)
  const key = [section, ...parentPath, ...field.path].join(".")

  return (
    <div className="grid gap-2 px-4 py-3 text-sm xl:grid-cols-[15rem_minmax(14rem,1fr)_minmax(24rem,1.5fr)] xl:gap-4">
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          <span className="font-medium text-app-primary">{field.label}</span>
          {field.kind ? <KindBadge kind={field.kind} /> : null}
        </div>
        <div className="mt-1 break-all font-mono text-[11px] leading-5 text-slate-600">{key}</div>
      </div>
      <div className={`break-all font-mono text-xs leading-5 ${valueColor(field.kind)}`}>
        <span className="mr-2 text-slate-600 xl:hidden">值</span>
        {text}
      </div>
      <div className="text-xs leading-5 text-app-secondary">
        <span className="mr-2 text-slate-600 xl:hidden">说明</span>
        {field.hint}
      </div>
    </div>
  )
}

function KindBadge({ kind }: { kind: FieldKind }) {
  const labelByKind: Record<FieldKind, string> = {
    text: "text",
    number: "number",
    path: "path",
    url: "url",
    provider: "provider",
    secret: "secret",
  }

  return <span className="shrink-0 rounded-full border border-app-border/80 bg-app-surface/85 px-2 py-0.5 font-mono text-[10px] text-app-muted">{labelByKind[kind]}</span>
}

function valueColor(kind: FieldKind | undefined) {
  if (kind === "secret") return "text-amber-700"
  if (kind === "url") return "text-blue-700"
  if (kind === "path") return "text-emerald-700"
  if (kind === "provider") return "text-violet-700"
  return "text-app-primary"
}

function sectionRecord(config: ConfigRecord, sectionName: string): ConfigRecord {
  const value = config[sectionName]
  return isRecord(value) ? value : {}
}

function readPath(source: ConfigRecord, path: string[]) {
  return path.reduce<unknown>((current, key) => (isRecord(current) ? current[key] : undefined), source)
}

function isRecord(value: unknown): value is ConfigRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function displayValue(value: unknown, kind: FieldKind | undefined, homeDir: string | undefined) {
  if (value === null || value === undefined || value === "") return "未设置"
  if (kind === "secret") return normalizeSecretValue(value)
  if (typeof value === "boolean") return value ? "true" : "false"
  if (kind === "path") return expandTildePath(String(value), homeDir)
  return String(value)
}

function normalizeSecretValue(value: unknown) {
  const text = String(value)
  if (text.startsWith("${") && text.endsWith("}")) return `环境变量 ${text.slice(2, -1)}`
  return text
}

function inferHomeDir(configPath: string) {
  const normalizedPath = configPath.replaceAll("\\", "/")
  const marker = "/.spread-ai/"
  const markerIndex = normalizedPath.toLowerCase().indexOf(marker)
  if (markerIndex <= 0) return undefined

  const normalizedHomeDir = normalizedPath.slice(0, markerIndex)
  return configPath.includes("\\") ? normalizedHomeDir.replaceAll("/", "\\") : normalizedHomeDir
}

function expandTildePath(path: string, homeDir: string | undefined) {
  if (!homeDir) return path
  if (path === "~") return homeDir
  if (!path.startsWith("~/") && !path.startsWith("~\\")) return path

  const relativePath = path.slice(2)
  if (homeDir.includes("\\")) return `${homeDir}\\${relativePath.replace(/[\\/]+/g, "\\")}`
  return `${homeDir}/${relativePath.replace(/[\\/]+/g, "/")}`
}
