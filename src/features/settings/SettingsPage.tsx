import { useQuery } from "@tanstack/react-query"
import {
  AlertCircle,
  Bot,
  Brain,
  Database,
  FileText,
  FolderOpen,
  HardDrive,
  Loader2,
  MessageSquareText,
  Plug,
  Server,
  ShieldCheck,
  type LucideIcon,
} from "lucide-react"

import { getSystemSettings, type SystemSettingsSnapshot } from "@/features/settings/settingsApi"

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
    description: "定义 spread-ai 后端 REST API 服务在本机绑定的默认监听入口。",
    modules: [
      {
        section: "agent_runtime_service",
        title: "REST API 服务入口",
        purpose: "这组配置决定后端 REST API 服务默认监听在哪个地址和端口。",
        icon: Server,
        fields: [
          { path: ["service_host"], label: "本机绑定地址", hint: "后端进程绑定的本机网卡地址，不是远端机器地址；0.0.0.0 表示绑定本机所有网卡，127.0.0.1 表示只允许本机访问。" },
          { path: ["service_port"], label: "HTTP 监听端口", hint: "前端和外部客户端访问后端 REST API 时使用的端口。", kind: "number" },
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
          { path: ["file_resource_batch_limit"], label: "单次批量处理上限", hint: "限制一次请求最多处理多少个文件资源，避免批量上传或处理过载。", kind: "number" },
          { path: ["local_resource_storage_root_path"], label: "本地热存储根目录", hint: "文件先落到本机的缓存/热存储目录，便于服务本地读取和兜底访问。", kind: "path" },
          { path: ["file_resource_public_base_url"], label: "文件资源公共访问前缀", hint: "前端或外部调用方访问文件资源时使用的 HTTP URL 前缀。", kind: "url" },
          { path: ["object_storage_gateway_provider"], label: "对象存储网关实现", hint: "选择当前使用哪一种对象存储后端，例如 memory 或 aliyun_oss。", kind: "provider" },
        ],
        nestedGroups: [
          {
            path: ["object_storage_gateway"],
            title: "对象存储网关",
            purpose: "这组配置描述文件资源同步到云端对象存储时使用的服务商、桶、访问地址和凭据来源。",
            fields: [
              { path: ["gateway_provider"], label: "对象存储服务商", hint: "指定对象存储网关类型，决定运行时使用哪个南向适配器。", kind: "provider" },
              { path: ["object_storage_endpoint"], label: "对象存储 Endpoint", hint: "对象存储 API 的服务地址，SDK 连接云存储时使用。", kind: "url" },
              { path: ["object_storage_region"], label: "对象存储区域", hint: "Bucket 所在地域，用于对象存储请求路由和区域约束。" },
              { path: ["object_storage_bucket_name"], label: "Bucket 名称", hint: "文件资源最终写入的对象存储桶。" },
              { path: ["object_storage_public_base_url"], label: "对象公共访问地址", hint: "对象上传后生成可访问 URL 时使用的公网前缀。", kind: "url" },
              { path: ["object_storage_object_key_prefix"], label: "对象 Key 前缀", hint: "桶内的业务隔离目录，所有文件资源对象键都会放在此前缀下。", kind: "path" },
              { path: ["object_storage_access_key_id"], label: "AccessKey ID 来源", hint: "对象存储访问身份，从环境变量读取；页面只展示脱敏或变量名。", kind: "secret" },
              { path: ["object_storage_access_key_secret"], label: "AccessKey Secret 来源", hint: "对象存储访问密钥，从环境变量读取；页面只展示脱敏或变量名。", kind: "secret" },
              { path: ["connect_timeout_seconds"], label: "对象存储连接超时", hint: "连接对象存储服务时的超时时间，单位为秒。", kind: "number" },
            ],
          },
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
        fields: [{ path: ["data_dir"], label: "会话数据目录", hint: "会话 SQLite 元数据和 JSONL 消息文件的存储根目录。", kind: "path" }],
      },
      {
        section: "agent_runtime",
        title: "Agent 运行态仓储",
        purpose: "这组配置保存 Agent task、instance、父子关系和执行轨迹，用于支撑多 Agent 并发运行和追踪。",
        icon: Bot,
        fields: [
          { path: ["repository_type"], label: "运行态仓储类型", hint: "memory 适合临时运行；sqlite 支持本机多 worker / 多进程共享运行态。", kind: "provider" },
          { path: ["data_dir"], label: "运行态数据库目录", hint: "Agent 任务、实例和父子关系 SQLite 数据库所在目录。", kind: "path" },
          { path: ["trace_dir"], label: "执行 Trace 目录", hint: "Agent 实例执行过程的 Markdown Trace 文件输出目录。", kind: "path" },
        ],
      },

    ],
  },
  {
    title: "Agent 能力与定义仓储",
    description: "配置 Prompt 片段、Skill 仓库、MCP 服务定义和 Agent 静态定义文件的位置，是 Agent 能力装配的数据来源。",
    modules: [
      {
        section: "prompt_template",
        title: "提示词模板仓储",
        purpose: "这组配置告诉系统从哪里读取可复用 Prompt snippets。",
        icon: FileText,
        fields: [{ path: ["snippets_dir"], label: "Prompt 片段目录", hint: "提示词片段 YAML 文件的存储目录。", kind: "path" }],
      },
      {
        section: "skill_service",
        title: "Skill 仓库",
        purpose: "这组配置告诉系统从哪里扫描符合 Agent Skills Open Standard 的 Skill 子目录。",
        icon: Brain,
        fields: [{ path: ["skills_dir"], label: "Skill 根目录", hint: "包含各个 Skill 子目录的仓库根路径。", kind: "path" }],
      },
      {
        section: "mcp_client",
        title: "MCP 服务定义仓储",
        purpose: "这组配置告诉 MCP 客户端从哪里读取 MCP 服务定义 YAML。",
        icon: Plug,
        fields: [{ path: ["config_dir"], label: "MCP 服务配置目录", hint: "每个 MCP 服务一个 YAML 文件，存放在这个目录下。", kind: "path" }],
      },
      {
        section: "agent_definition",
        title: "Agent 定义仓储",
        purpose: "这组配置告诉系统从哪里读取 Agent 静态定义文件。",
        icon: ShieldCheck,
        fields: [{ path: ["definitions_dir"], label: "Agent 定义目录", hint: "每个 Agent 定义一个 YAML 文件，文件名即 agent_id。", kind: "path" }],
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
        fields: [{ path: ["registry_dir"], label: "注册表根目录", hint: "models/{model_id}.yaml 和 providers/{provider_id}.yaml 的共同根目录。", kind: "path" }],
      },
    ],
  },
]

export function SettingsPage() {
  const systemSettingsQuery = useQuery({ queryKey: ["settings", "system-settings"], queryFn: getSystemSettings })

  return (
    <div className="h-full overflow-auto px-8 py-7">
      <header className="mb-7">
        <h1 className="text-3xl font-semibold tracking-tight">系统服务配置</h1>
      </header>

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
