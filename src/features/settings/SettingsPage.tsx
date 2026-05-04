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
    description: "配置后端 REST API 服务从哪里接收请求。",
    modules: [
      {
        section: "agent_runtime_service",
        title: "REST API 服务入口",
        purpose: "这组配置决定后端 REST API 服务默认监听在哪个地址和端口。",
        icon: Server,
        fields: [
          { path: ["service_host"], label: "API 暴露范围", hint: "决定这台电脑上的后端 API 可以从哪些网络入口访问。只给本机前端使用填 127.0.0.1；需要局域网电脑、手机、Docker 容器等访问这台电脑上的后端时填 0.0.0.0。它不填写远端机器地址，也不是权限白名单。" },
          { path: ["service_port"], label: "API 端口", hint: "决定后端 API URL 中冒号后面的端口号。例如端口为 8000 时，前端访问 http://127.0.0.1:8000 或 http://本机局域网IP:8000。", kind: "number" },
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
          { path: ["object_storage_gateway_provider"], label: "对象存储类型", hint: "决定文件是否上传到哪类远端存储。memory 适合临时开发；aliyun_oss 表示把文件上传到阿里云 OSS 并返回 OSS 外链。", kind: "provider" },
        ],
        nestedGroups: [
          {
            path: ["object_storage_gateway"],
            title: "对象存储网关",
            purpose: "这组配置描述文件资源同步到云端对象存储时使用的服务商、桶、访问地址和凭据来源。",
            fields: [
              { path: ["gateway_provider"], label: "对象存储服务商", hint: "必须和上面的对象存储类型保持一致。选择 aliyun_oss 时，下面的 Endpoint、Region、Bucket 和 AccessKey 会用于连接阿里云 OSS。", kind: "provider" },
              { path: ["object_storage_endpoint"], label: "对象存储 Endpoint", hint: "后端上传文件时连接的 OSS API 地址。不同地域的 Bucket 要填写对应地域的 Endpoint。", kind: "url" },
              { path: ["object_storage_region"], label: "对象存储区域", hint: "Bucket 所在地域。它通常要和 Endpoint、Bucket 的实际地域一致，否则上传文件可能失败。" },
              { path: ["object_storage_bucket_name"], label: "Bucket 名称", hint: "文件最终上传到这个 OSS Bucket。换 Bucket 就会把新文件写入另一个存储桶。" },
              { path: ["object_storage_public_base_url"], label: "资源访问 URL 前缀", hint: "后端上传文件后会用这个前缀拼出资源外链并返回给前端或模型。这个地址必须是访问文件对象的地址，不是后端 API 地址。", kind: "url" },
              { path: ["object_storage_object_key_prefix"], label: "对象 Key 前缀", hint: "文件在 Bucket 内保存到这个目录前缀下，用来把本项目文件和桶里的其他文件隔离开。", kind: "path" },
              { path: ["object_storage_access_key_id"], label: "AccessKey ID 来源", hint: "后端连接 OSS 使用的账号 ID。这里通常写环境变量占位符，真实密钥放在 .env 或系统环境变量中，不写进 YAML。", kind: "secret" },
              { path: ["object_storage_access_key_secret"], label: "AccessKey Secret 来源", hint: "后端连接 OSS 使用的账号密钥。这里通常写环境变量占位符，页面只显示变量名或脱敏值。", kind: "secret" },
              { path: ["connect_timeout_seconds"], label: "对象存储连接超时", hint: "后端连接 OSS 超过这个秒数还没响应就失败。网络慢可以调大，想更快失败可以调小。", kind: "number" },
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
        fields: [{ path: ["data_dir"], label: "会话数据目录", hint: "保存聊天线程、消息索引和消息正文的目录。换目录后，旧目录里的历史会话不会自动出现在新目录中。", kind: "path" }],
      },
      {
        section: "agent_runtime",
        title: "Agent 运行态仓储",
        purpose: "这组配置保存 Agent task、instance、父子关系和执行轨迹，用于支撑多 Agent 并发运行和追踪。",
        icon: Bot,
        fields: [
          { path: ["repository_type"], label: "运行态仓储类型", hint: "决定 Agent 任务状态保存在哪里。sqlite 会落盘并支持多进程共享；memory 只适合临时开发，进程退出后状态丢失。", kind: "provider" },
          { path: ["data_dir"], label: "运行态数据库目录", hint: "保存 Agent task、instance、父子关系数据库的目录。迁移这个目录会影响运行中的任务状态能否被继续读取。", kind: "path" },
          { path: ["trace_dir"], label: "执行 Trace 目录", hint: "每次 Agent 执行过程会在这里输出 Markdown trace，便于排查模型调用、工具调用和生命周期决策。", kind: "path" },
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
        fields: [{ path: ["snippets_dir"], label: "Prompt 片段目录", hint: "系统从这里读取可复用提示词片段。Agent 定义引用 template_id 时，会到这个目录查找对应片段。", kind: "path" }],
      },
      {
        section: "skill_service",
        title: "Skill 仓库",
        purpose: "这组配置告诉系统从哪里扫描符合 Agent Skills Open Standard 的 Skill 子目录。",
        icon: Brain,
        fields: [{ path: ["skills_dir"], label: "Skill 根目录", hint: "系统扫描这个目录下的 Skill 子目录。新增、删除或移动 Skill 仓库时改这里。", kind: "path" }],
      },
      {
        section: "mcp_client",
        title: "MCP 服务定义仓储",
        purpose: "这组配置告诉 MCP 客户端从哪里读取 MCP 服务定义 YAML。",
        icon: Plug,
        fields: [{ path: ["config_dir"], label: "MCP 服务配置目录", hint: "系统从这里读取 MCP 服务定义。目录中的每个 YAML 文件对应一个可连接的 MCP 服务配置。", kind: "path" }],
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
