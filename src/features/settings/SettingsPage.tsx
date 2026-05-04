import { useQuery } from "@tanstack/react-query"
import {
  AlertCircle,
  Bot,
  Brain,
  Database,
  FileText,
  FolderOpen,
  Globe2,
  HardDrive,
  Loader2,
  MessageSquareText,
  Network,
  Plug,
  Server,
  ShieldCheck,
  Wrench,
  type LucideIcon,
} from "lucide-react"

import { getSystemSettings, type SystemSettingsSnapshot } from "@/features/settings/settingsApi"
import { Panel, PanelHeader } from "@/shared/components/Panel"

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
  domain: string
  icon: LucideIcon
  fields: FieldDefinition[]
  nestedGroups?: Array<{
    path: string[]
    title: string
    fields: FieldDefinition[]
  }>
}

const MODULES: ModuleDefinition[] = [
  {
    section: "agent_runtime_service",
    title: "运行时服务",
    domain: "REST API 服务入口",
    icon: Server,
    fields: [
      { path: ["service_instance_name"], label: "实例名称", hint: "区分不同部署环境或节点" },
      { path: ["service_environment"], label: "环境", hint: "local / dev / test / prod 等环境标识", kind: "provider" },
      { path: ["service_host"], label: "监听地址", hint: "后端服务绑定地址" },
      { path: ["service_port"], label: "监听端口", hint: "后端 REST API 端口", kind: "number" },
    ],
  },
  {
    section: "file_resource_service",
    title: "文件资源服务",
    domain: "上传文件、图片、PDF 等资源的统一存储与访问",
    icon: HardDrive,
    fields: [
      { path: ["file_resource_batch_limit"], label: "批量处理上限", hint: "单次文件资源批处理数量", kind: "number" },
      { path: ["local_resource_storage_root_path"], label: "本地热存储", hint: "本地文件缓存根目录", kind: "path" },
      { path: ["file_resource_public_base_url"], label: "资源访问前缀", hint: "对外访问文件资源的 URL 前缀", kind: "url" },
      { path: ["object_storage_gateway_provider"], label: "对象存储实现", hint: "当前启用的南向对象存储网关", kind: "provider" },
    ],
    nestedGroups: [
      {
        path: ["object_storage_gateway"],
        title: "对象存储网关",
        fields: [
          { path: ["gateway_provider"], label: "网关类型", hint: "对象存储服务提供商", kind: "provider" },
          { path: ["object_storage_endpoint"], label: "Endpoint", hint: "对象存储服务地址", kind: "url" },
          { path: ["object_storage_region"], label: "区域", hint: "对象存储区域" },
          { path: ["object_storage_bucket_name"], label: "Bucket", hint: "对象存储桶名称" },
          { path: ["object_storage_public_base_url"], label: "公共访问地址", hint: "对象的公开访问 URL 前缀", kind: "url" },
          { path: ["object_storage_object_key_prefix"], label: "对象键前缀", hint: "桶内业务隔离目录", kind: "path" },
          { path: ["object_storage_access_key_id"], label: "AccessKey ID", hint: "从环境变量读取，后端返回时脱敏", kind: "secret" },
          { path: ["object_storage_access_key_secret"], label: "AccessKey Secret", hint: "从环境变量读取，后端返回时脱敏", kind: "secret" },
          { path: ["connect_timeout_seconds"], label: "连接超时", hint: "对象存储连接超时时间，单位秒", kind: "number" },
        ],
      },
    ],
  },
  {
    section: "conversation_repository",
    title: "会话存储",
    domain: "SQLite 元数据 + JSONL 消息文件",
    icon: MessageSquareText,
    fields: [{ path: ["data_dir"], label: "数据目录", hint: "会话数据存储根目录", kind: "path" }],
  },
  {
    section: "agent_runtime",
    title: "Agent 运行态",
    domain: "任务、实例、父子关系与 Trace",
    icon: Bot,
    fields: [
      { path: ["repository_type"], label: "仓储类型", hint: "memory 或 sqlite；sqlite 支持本机多进程共享", kind: "provider" },
      { path: ["data_dir"], label: "运行态数据目录", hint: "Agent 任务与实例 SQLite 数据目录", kind: "path" },
      { path: ["trace_dir"], label: "Trace 目录", hint: "Agent 执行过程 Markdown Trace 文件目录", kind: "path" },
    ],
  },
  {
    section: "agent_execution",
    title: "Agent 执行控制",
    domain: "执行循环保护参数",
    icon: Wrench,
    fields: [{ path: ["max_tool_rounds"], label: "最大工具轮次", hint: "单个 Agent 实例一次执行中允许的最大工具调用轮次", kind: "number" }],
  },
  {
    section: "prompt_template",
    title: "提示词模板",
    domain: "Prompt snippets 文件仓储",
    icon: FileText,
    fields: [{ path: ["snippets_dir"], label: "片段目录", hint: "提示词片段 YAML 文件存储根目录", kind: "path" }],
  },
  {
    section: "skill_service",
    title: "Skill 服务",
    domain: "Agent Skills Open Standard 仓库",
    icon: Brain,
    fields: [{ path: ["skills_dir"], label: "Skill 仓库", hint: "包含各 Skill 子目录的根目录", kind: "path" }],
  },
  {
    section: "mcp_client",
    title: "MCP 客户端",
    domain: "MCP 服务定义仓储",
    icon: Plug,
    fields: [{ path: ["config_dir"], label: "服务配置目录", hint: "MCP 服务定义 YAML 文件存放目录", kind: "path" }],
  },
  {
    section: "agent_definition",
    title: "Agent 定义",
    domain: "Agent 静态模板仓储",
    icon: ShieldCheck,
    fields: [{ path: ["definitions_dir"], label: "定义目录", hint: "Agent 定义 YAML 文件存放目录", kind: "path" }],
  },
  {
    section: "llm_model_registry",
    title: "LLM 注册表",
    domain: "模型元数据与服务商定义仓储",
    icon: Database,
    fields: [{ path: ["registry_dir"], label: "注册表目录", hint: "models/{model_id}.yaml 与 providers/{provider_id}.yaml 的根目录", kind: "path" }],
  },
]

export function SettingsPage() {
  const systemSettingsQuery = useQuery({ queryKey: ["settings", "system-settings"], queryFn: getSystemSettings })

  return (
    <div className="h-full overflow-auto px-8 py-7">
      <header className="mb-7">
        <h1 className="text-3xl font-semibold tracking-tight">设置</h1>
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
  return (
    <Panel className="overflow-hidden">
      <PanelHeader
        title="系统配置"
        action={<span className="text-xs text-slate-400">{error ? "error" : isLoading ? "loading" : `${data?.section_names.length ?? 0}`}</span>}
      />
      <div className="p-4">
        {isLoading ? (
          <div className="flex h-32 items-center justify-center gap-2 text-sm text-slate-400">
            <Loader2 size={18} className="animate-spin" />
            加载中
          </div>
        ) : error ? (
          <div className="rounded-2xl border border-red-400/20 bg-red-500/10 p-4 text-sm text-red-100">
            <div className="mb-2 flex items-center gap-2 font-medium">
              <AlertCircle size={16} />
              加载失败
            </div>
            <div className="break-words text-red-100/80">{error instanceof Error ? error.message : "请求失败"}</div>
          </div>
        ) : data ? (
          <SystemSettingsContent data={data} />
        ) : null}
      </div>
    </Panel>
  )
}

function SystemSettingsContent({ data }: { data: SystemSettingsSnapshot }) {
  const config = data.raw_config
  const runtimeService = sectionRecord(config, "agent_runtime_service")
  const fileResource = sectionRecord(config, "file_resource_service")
  const agentRuntime = sectionRecord(config, "agent_runtime")

  return (
    <div className="space-y-5">
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <OverviewTile
          icon={FolderOpen}
          label="配置文件"
          value={data.config_path}
          meta={data.env_file_path ? `.env ${data.env_file_path}` : ".env 未设置"}
          mono
        />
        <OverviewTile
          icon={Network}
          label="服务入口"
          value={`${stringValue(runtimeService.service_host)}:${stringValue(runtimeService.service_port)}`}
          meta={stringValue(runtimeService.service_environment) || "environment 未设置"}
          mono
        />
        <OverviewTile
          icon={Globe2}
          label="文件资源"
          value={stringValue(fileResource.object_storage_gateway_provider) || "未设置"}
          meta={stringValue(fileResource.file_resource_public_base_url) || "public base URL 未设置"}
        />
        <OverviewTile
          icon={Database}
          label="运行态仓储"
          value={stringValue(agentRuntime.repository_type) || "未设置"}
          meta={`${data.loaded_section_names.length}/${data.section_names.length} 配置段已解析 · ${data.watch_enabled ? "监听已开启" : "监听未开启"}`}
        />
      </div>

      <div className="grid gap-4 xl:grid-cols-2">
        {MODULES.map((module) => (
          <ModuleCard
            key={module.section}
            module={module}
            config={config}
            loaded={data.loaded_section_names.includes(module.section)}
            present={data.section_names.includes(module.section)}
          />
        ))}
      </div>
    </div>
  )
}

function ModuleCard({
  module,
  config,
  loaded,
  present,
}: {
  module: ModuleDefinition
  config: ConfigRecord
  loaded: boolean
  present: boolean
}) {
  const Icon = module.icon
  const section = sectionRecord(config, module.section)

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03]">
      <div className="flex items-start justify-between gap-4 border-b border-white/10 px-4 py-3">
        <div className="flex min-w-0 gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-sky-200">
            <Icon size={18} />
          </div>
          <div className="min-w-0">
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="truncate text-sm font-semibold text-slate-100">{module.title}</h3>
              <span className="truncate font-mono text-xs text-slate-500">{module.section}</span>
            </div>
            <div className="mt-1 text-xs text-slate-400">{module.domain}</div>
          </div>
        </div>
        <StatusBadge present={present} loaded={loaded} />
      </div>

      <div className="space-y-4 p-4">
        {present ? (
          <>
            <div className="grid gap-3 md:grid-cols-2">
              {module.fields.map((field) => (
                <FieldTile key={field.path.join(".")} field={field} value={readPath(section, field.path)} />
              ))}
            </div>

            {module.nestedGroups?.map((group) => {
              const groupValue = readPath(section, group.path)
              if (!isRecord(groupValue)) return null

              return (
                <div key={group.path.join(".")} className="rounded-xl border border-white/10 bg-black/10 p-3">
                  <div className="mb-3 text-xs font-medium text-slate-300">{group.title}</div>
                  <div className="grid gap-3 md:grid-cols-2">
                    {group.fields.map((field) => (
                      <FieldTile key={field.path.join(".")} field={field} value={readPath(groupValue, field.path)} compact />
                    ))}
                  </div>
                </div>
              )
            })}
          </>
        ) : (
          <div className="rounded-xl border border-amber-400/20 bg-amber-500/10 p-3 text-sm text-amber-100">当前运行配置中没有这个配置段。</div>
        )}
      </div>
    </section>
  )
}

function OverviewTile({
  icon: Icon,
  label,
  value,
  meta,
  mono = false,
}: {
  icon: LucideIcon
  label: string
  value: string
  meta: string
  mono?: boolean
}) {
  return (
    <div className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex items-center gap-2 text-xs text-slate-500">
        <Icon size={14} />
        {label}
      </div>
      <div className={`mt-3 truncate text-sm font-medium text-slate-100 ${mono ? "font-mono" : ""}`}>{value}</div>
      <div className="mt-1 truncate text-xs text-slate-500">{meta}</div>
    </div>
  )
}

function FieldTile({
  field,
  value,
  compact = false,
}: {
  field: FieldDefinition
  value: unknown
  compact?: boolean
}) {
  const text = displayValue(value, field.kind)

  return (
    <div className={`min-w-0 rounded-xl border border-white/10 bg-black/10 ${compact ? "p-3" : "p-4"}`}>
      <div className="flex items-center justify-between gap-3">
        <div className="text-xs font-medium text-slate-300">{field.label}</div>
        {field.kind ? <KindBadge kind={field.kind} /> : null}
      </div>
      <div className={`mt-2 break-all font-mono text-xs leading-5 ${valueColor(field.kind)}`}>{text}</div>
      <div className="mt-2 text-xs leading-5 text-slate-500">{field.hint}</div>
    </div>
  )
}

function StatusBadge({ present, loaded }: { present: boolean; loaded: boolean }) {
  if (!present) {
    return <span className="shrink-0 rounded-full border border-amber-400/30 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-200">缺失</span>
  }

  return (
    <span className={loaded ? "shrink-0 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-xs text-emerald-200" : "shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-xs text-slate-400"}>
      {loaded ? "已解析" : "未解析"}
    </span>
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

function stringValue(value: unknown) {
  if (value === null || value === undefined) return ""
  return String(value)
}

function displayValue(value: unknown, kind: FieldKind | undefined) {
  if (value === null || value === undefined || value === "") return "未设置"
  if (kind === "secret") return normalizeSecretValue(value)
  if (typeof value === "boolean") return value ? "true" : "false"
  return String(value)
}

function normalizeSecretValue(value: unknown) {
  const text = String(value)
  if (text.startsWith("${") && text.endsWith("}")) return `环境变量 ${text.slice(2, -1)}`
  return text
}
