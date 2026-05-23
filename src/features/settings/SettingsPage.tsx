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
  getObjectStorageSettings,
  getSkillSettings,
  getSystemSettings,
  updateObjectStorageSettings,
  updateSkillSettings,
  type ObjectStorageSettings,
  type ObjectStorageSettingsBody,
  type SkillSettings,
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
    description: "配置模型元数据和服务商定义文件的存储根目录。",
    modules: [
      {
        section: "llm_model_registry",
        title: "LLM Registry 文件仓储",
        purpose: "这组配置告诉系统从哪里读取和保存模型元数据与服务商定义。",
        icon: Database,
        fields: [{ path: ["registry_dir"], label: "注册表根目录", hint: "系统从这里读取和保存 LLM 模型与服务商配置。模型文件在 models/ 下，服务商文件在 providers/ 下。", kind: "path" }],
      },
    ],
  },
]

export function SettingsPage() {
  const queryClient = useQueryClient()
  const systemSettingsQuery = useQuery({ queryKey: ["settings", "system-settings"], queryFn: getSystemSettings })
  const objectStorageQuery = useQuery({ queryKey: ["settings", "object-storage"], queryFn: getObjectStorageSettings })
  const skillSettingsQuery = useQuery({ queryKey: ["settings", "skill"], queryFn: getSkillSettings })
  const objectStorageMutation = useMutation({
    mutationFn: updateObjectStorageSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(["settings", "object-storage"], next)
    },
  })
  const skillSettingsMutation = useMutation({
    mutationFn: updateSkillSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(["settings", "skill"], next)
      queryClient.invalidateQueries({ queryKey: ["skills"] })
    },
  })

  return (
    <div className="h-full overflow-auto px-8 py-7">
      <header className="mb-7">
        <h1 className="text-3xl font-semibold tracking-tight">系统服务配置</h1>
      </header>

      <UserSettingsPanel
        objectStorageSettings={objectStorageQuery.data}
        objectStorageLoading={objectStorageQuery.isLoading}
        objectStorageError={objectStorageQuery.error}
        objectStorageSaving={objectStorageMutation.isPending}
        objectStorageSaveError={objectStorageMutation.error}
        onSaveObjectStorage={(body) => objectStorageMutation.mutate(body)}
        skillSettings={skillSettingsQuery.data}
        skillLoading={skillSettingsQuery.isLoading}
        skillError={skillSettingsQuery.error}
        skillSaving={skillSettingsMutation.isPending}
        skillSaveError={skillSettingsMutation.error}
        onSaveSkill={(skillsDir) => skillSettingsMutation.mutate({ skills_dir: skillsDir })}
      />

      <SystemSettingsPanel
        data={systemSettingsQuery.data}
        isLoading={systemSettingsQuery.isLoading}
        error={systemSettingsQuery.error}
      />
    </div>
  )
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
      <div className="flex h-40 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] text-sm text-slate-400">
        <Loader2 size={18} className="animate-spin" />
        加载中
      </div>
    )
  }

  if (error) {
    return (
      <div className="rounded-2xl border border-red-400/20 bg-red-500/10 p-4 text-sm text-red-100">
        <div className="mb-2 flex items-center gap-2 font-medium">
          <AlertCircle size={16} />
          加载失败
        </div>
        <div className="break-words text-red-100/80">{error instanceof Error ? error.message : "请求失败"}</div>
      </div>
    )
  }

  return data ? <SystemSettingsContent data={data} /> : null
}

function UserSettingsPanel({
  objectStorageSettings,
  objectStorageLoading,
  objectStorageError,
  objectStorageSaving,
  objectStorageSaveError,
  onSaveObjectStorage,
  skillSettings,
  skillLoading,
  skillError,
  skillSaving,
  skillSaveError,
  onSaveSkill,
}: {
  objectStorageSettings: ObjectStorageSettings | undefined
  objectStorageLoading: boolean
  objectStorageError: unknown
  objectStorageSaving: boolean
  objectStorageSaveError: unknown
  onSaveObjectStorage: (body: ObjectStorageSettingsBody) => void
  skillSettings: SkillSettings | undefined
  skillLoading: boolean
  skillError: unknown
  skillSaving: boolean
  skillSaveError: unknown
  onSaveSkill: (skillsDir: string) => void
}) {
  return (
    <section className="mb-7 grid gap-5 xl:grid-cols-[minmax(0,1.4fr)_minmax(22rem,0.8fr)]">
      <ObjectStorageSettingsCard
        settings={objectStorageSettings}
        isLoading={objectStorageLoading}
        error={objectStorageError}
        saving={objectStorageSaving}
        saveError={objectStorageSaveError}
        onSave={onSaveObjectStorage}
      />
      <SkillSettingsCard
        settings={skillSettings}
        isLoading={skillLoading}
        error={skillError}
        saving={skillSaving}
        saveError={skillSaveError}
        onSave={onSaveSkill}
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
  const [gatewayProvider, setGatewayProvider] = useState("aliyun_oss")
  const [endpoint, setEndpoint] = useState("")
  const [region, setRegion] = useState("")
  const [bucketName, setBucketName] = useState("")
  const [publicBaseUrl, setPublicBaseUrl] = useState("")
  const [objectKeyPrefix, setObjectKeyPrefix] = useState("")
  const [accessKeyId, setAccessKeyId] = useState("")
  const [accessKeySecret, setAccessKeySecret] = useState("")
  const [connectTimeoutSeconds, setConnectTimeoutSeconds] = useState("10")

  useEffect(() => {
    if (!settings) return
    setGatewayProvider(settings.gateway_provider)
    setEndpoint(settings.object_storage_endpoint)
    setRegion(settings.object_storage_region)
    setBucketName(settings.object_storage_bucket_name)
    setPublicBaseUrl(settings.object_storage_public_base_url)
    setObjectKeyPrefix(settings.object_storage_object_key_prefix)
    setAccessKeyId(settings.object_storage_access_key_id ?? "")
    setAccessKeySecret(settings.object_storage_access_key_secret ?? "")
    setConnectTimeoutSeconds(String(settings.connect_timeout_seconds))
  }, [settings])

  const dirty = settings
    ? gatewayProvider !== settings.gateway_provider ||
      endpoint !== settings.object_storage_endpoint ||
      region !== settings.object_storage_region ||
      bucketName !== settings.object_storage_bucket_name ||
      publicBaseUrl !== settings.object_storage_public_base_url ||
      objectKeyPrefix !== settings.object_storage_object_key_prefix ||
      accessKeyId !== (settings.object_storage_access_key_id ?? "") ||
      accessKeySecret !== (settings.object_storage_access_key_secret ?? "") ||
      Number(connectTimeoutSeconds) !== settings.connect_timeout_seconds
    : false
  const timeoutValue = Number(connectTimeoutSeconds)
  const validationError = !gatewayProvider.trim()
    ? "对象存储服务商不能为空。"
    : gatewayProvider !== "aliyun_oss" && gatewayProvider !== "memory"
      ? "当前仅支持 aliyun_oss 或 memory。"
      : !Number.isFinite(timeoutValue) || timeoutValue <= 0
        ? "连接超时时间必须大于 0。"
        : null
  const configured = Boolean(
    settings?.object_storage_endpoint &&
    settings.object_storage_region &&
    settings.object_storage_bucket_name &&
    settings.object_storage_public_base_url &&
    settings.object_storage_access_key_id_configured &&
    settings.object_storage_access_key_secret_configured,
  )

  if (isLoading) return <LoadingCard label="正在加载 OSS 用户设置" />
  if (error || !settings) return <ErrorCard title="OSS 设置加载失败" error={error} />

  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.03]">
      <div className="flex items-start justify-between gap-4 border-b border-white/10 px-5 py-4">
        <div>
          <h2 className="text-lg font-semibold text-slate-100">对象存储用户设置</h2>
          <p className="mt-1 text-sm leading-6 text-slate-400">图片/PDF 上传使用这里的共享用户配置，不再读取 release 环境变量。</p>
        </div>
        <StatusPill ok={configured} okLabel="已配置" failLabel="未完整配置" />
      </div>
      <div className="grid gap-4 p-5 md:grid-cols-2">
        <SettingsField label="服务商" hint="正式上传使用 aliyun_oss；memory 仅用于本地调试。">
          <input value={gatewayProvider} onChange={(event) => setGatewayProvider(event.target.value)} className={inputClassName} />
        </SettingsField>
        <SettingsField label="连接超时秒数" hint="后端连接 OSS 的超时时间。">
          <input value={connectTimeoutSeconds} onChange={(event) => setConnectTimeoutSeconds(event.target.value)} className={inputClassName} />
        </SettingsField>
        <SettingsField label="Endpoint" hint="例如 https://oss-cn-hongkong.aliyuncs.com">
          <input value={endpoint} onChange={(event) => setEndpoint(event.target.value)} className={inputClassName} />
        </SettingsField>
        <SettingsField label="Region" hint="例如 cn-hongkong">
          <input value={region} onChange={(event) => setRegion(event.target.value)} className={inputClassName} />
        </SettingsField>
        <SettingsField label="Bucket" hint="对象存储桶名称。">
          <input value={bucketName} onChange={(event) => setBucketName(event.target.value)} className={inputClassName} />
        </SettingsField>
        <SettingsField label="对象 Key 前缀" hint="例如 agent-runtime/file-resource">
          <input value={objectKeyPrefix} onChange={(event) => setObjectKeyPrefix(event.target.value)} className={inputClassName} />
        </SettingsField>
        <div className="md:col-span-2">
          <SettingsField label="公共访问 URL 前缀" hint="上传成功后返回给模型/前端访问文件的 URL 前缀。">
            <input value={publicBaseUrl} onChange={(event) => setPublicBaseUrl(event.target.value)} className={inputClassName} />
          </SettingsField>
        </div>
        <SettingsField label="AccessKey ID" hint={settings.object_storage_access_key_id_configured ? "已配置，可直接编辑覆盖。" : "尚未配置。"}>
          <input value={accessKeyId} onChange={(event) => setAccessKeyId(event.target.value)} className={inputClassName} />
        </SettingsField>
        <SettingsField label="AccessKey Secret" hint={settings.object_storage_access_key_secret_configured ? "已配置，可直接编辑覆盖。" : "尚未配置。"}>
          <input value={accessKeySecret} onChange={(event) => setAccessKeySecret(event.target.value)} className={inputClassName} />
        </SettingsField>
      </div>
      <SettingsFooter
        dbPath={settings.db_path}
        dirty={dirty}
        saving={saving}
        validationError={validationError}
        saveError={saveError}
        onSave={() => onSave({
          gateway_provider: gatewayProvider.trim(),
          object_storage_endpoint: endpoint.trim(),
          object_storage_region: region.trim(),
          object_storage_bucket_name: bucketName.trim(),
          object_storage_public_base_url: publicBaseUrl.trim(),
          object_storage_object_key_prefix: objectKeyPrefix.trim(),
          object_storage_access_key_id: accessKeyId,
          object_storage_access_key_secret: accessKeySecret,
          connect_timeout_seconds: timeoutValue,
        })}
      />
    </section>
  )
}

function SkillSettingsCard({
  settings,
  isLoading,
  error,
  saving,
  saveError,
  onSave,
}: {
  settings: SkillSettings | undefined
  isLoading: boolean
  error: unknown
  saving: boolean
  saveError: unknown
  onSave: (skillsDir: string) => void
}) {
  const [skillsDir, setSkillsDir] = useState("")

  useEffect(() => {
    if (!settings) return
    setSkillsDir(settings.skills_dir)
  }, [settings])

  if (isLoading) return <LoadingCard label="正在加载 Skill 用户设置" />
  if (error || !settings) return <ErrorCard title="Skill 设置加载失败" error={error} />

  const dirty = skillsDir !== settings.skills_dir
  const validationError = !skillsDir.trim() ? "Skill 根目录不能为空。" : null

  return (
    <section className="rounded-2xl border border-white/10 bg-white/[0.03]">
      <div className="border-b border-white/10 px-5 py-4">
        <h2 className="text-lg font-semibold text-slate-100">Skill 用户设置</h2>
        <p className="mt-1 text-sm leading-6 text-slate-400">Skill 根目录保存到共享用户数据库，dev 和 release 共同使用。</p>
      </div>
      <div className="p-5">
        <SettingsField label="Skill 根目录" hint="包含各个 Skill 子目录，每个子目录内应有 SKILL.md。">
          <input value={skillsDir} onChange={(event) => setSkillsDir(event.target.value)} className={inputClassName} />
        </SettingsField>
      </div>
      <SettingsFooter
        dbPath={settings.db_path}
        dirty={dirty}
        saving={saving}
        validationError={validationError}
        saveError={saveError}
        onSave={() => onSave(skillsDir.trim())}
      />
    </section>
  )
}

const inputClassName = "h-10 w-full rounded-lg border border-white/10 bg-white/[0.04] px-3 font-mono text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-sky-400/50"

function SettingsField({ label, hint, children }: { label: string; hint: string; children: ReactNode }) {
  return (
    <label className="block">
      <div className="mb-1.5 flex flex-wrap items-baseline gap-2">
        <span className="text-sm font-medium text-slate-100">{label}</span>
        <span className="text-xs text-slate-500">{hint}</span>
      </div>
      {children}
    </label>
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
    <div className="border-t border-white/10 px-5 py-4">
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
        <span className="min-w-0 truncate text-xs text-slate-500">设置数据库：<span className="font-mono">{dbPath}</span></span>
      </div>
    </div>
  )
}

function InlineMessage({ tone, text }: { tone: "warn" | "error"; text: string }) {
  const className = tone === "warn"
    ? "mb-2 flex items-start gap-2 rounded-lg border border-amber-400/20 bg-amber-500/10 p-3 text-xs text-amber-100"
    : "mb-2 flex items-start gap-2 rounded-lg border border-red-400/20 bg-red-500/10 p-3 text-xs text-red-100"
  return (
    <div className={className}>
      <AlertCircle size={13} className="mt-0.5 shrink-0" />
      {text}
    </div>
  )
}

function StatusPill({ ok, okLabel, failLabel }: { ok: boolean; okLabel: string; failLabel: string }) {
  return (
    <div className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs ${ok ? "border-emerald-400/20 bg-emerald-500/10 text-emerald-200" : "border-amber-400/20 bg-amber-500/10 text-amber-100"}`}>
      {ok ? <CheckCircle2 size={13} /> : <AlertCircle size={13} />}
      {ok ? okLabel : failLabel}
    </div>
  )
}

function LoadingCard({ label }: { label: string }) {
  return (
    <div className="flex h-48 items-center justify-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] text-sm text-slate-400">
      <Loader2 size={16} className="animate-spin" />
      {label}
    </div>
  )
}

function ErrorCard({ title, error }: { title: string; error: unknown }) {
  return (
    <div className="rounded-2xl border border-red-400/20 bg-red-500/10 p-4 text-sm text-red-100">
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
      <div className="flex min-w-0 items-center gap-2 rounded-2xl border border-white/10 bg-white/[0.03] px-5 py-4 text-sm text-slate-300">
        <FolderOpen size={15} className="shrink-0 text-slate-500" />
        <span className="shrink-0 text-slate-500">配置文件</span>
        <span className="truncate font-mono text-slate-100">{data.config_path}</span>
      </div>

      <div className="space-y-5">
        {SERVICE_DOMAINS.map((domain) => (
          <ServiceDomainSection key={domain.title} domain={domain} config={config} sectionNames={data.section_names} homeDir={homeDir} />
        ))}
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
    <section className="overflow-hidden rounded-2xl border border-white/10 bg-white/[0.02]">
      <div className="border-b border-white/10 px-5 py-3">
        <h2 className="text-lg font-semibold text-slate-100">{domain.title}</h2>
        <p className="mt-1 text-sm leading-6 text-slate-400">{domain.description}</p>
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
        <Icon size={15} className="shrink-0 text-sky-200" />
        <h3 className="text-sm font-semibold text-slate-100">{module.title}</h3>
        <span className="truncate font-mono text-xs text-slate-500">{module.section}</span>
      </div>

      <div>
        {present ? (
          <div className="overflow-hidden rounded-xl border border-white/10">
            <div className="hidden grid-cols-[15rem_minmax(14rem,1fr)_minmax(24rem,1.5fr)] gap-4 border-b border-white/10 bg-white/[0.03] px-4 py-2 text-xs text-slate-500 xl:grid">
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
                      <div className="text-xs font-medium text-slate-400">{group.title}</div>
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
          <div className="rounded-xl border border-amber-400/20 bg-amber-500/10 p-3 text-sm text-amber-100">当前 YAML 文件中没有这个配置段。</div>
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
          <span className="font-medium text-slate-200">{field.label}</span>
          {field.kind ? <KindBadge kind={field.kind} /> : null}
        </div>
        <div className="mt-1 break-all font-mono text-[11px] leading-5 text-slate-600">{key}</div>
      </div>
      <div className={`break-all font-mono text-xs leading-5 ${valueColor(field.kind)}`}>
        <span className="mr-2 text-slate-600 xl:hidden">值</span>
        {text}
      </div>
      <div className="text-xs leading-5 text-slate-400">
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

  return <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-[10px] text-slate-500">{labelByKind[kind]}</span>
}

function valueColor(kind: FieldKind | undefined) {
  if (kind === "secret") return "text-amber-200"
  if (kind === "url") return "text-sky-200"
  if (kind === "path") return "text-emerald-200"
  if (kind === "provider") return "text-violet-200"
  return "text-slate-200"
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
