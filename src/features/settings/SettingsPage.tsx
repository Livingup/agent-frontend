import { useQuery } from "@tanstack/react-query"
import { AlertCircle, Loader2 } from "lucide-react"

import { getSystemSettings, type SystemSettingsSnapshot } from "@/features/settings/settingsApi"
import { Panel, PanelHeader } from "@/shared/components/Panel"

export function SettingsPage() {
  const systemSettingsQuery = useQuery({ queryKey: ["settings", "system-settings"], queryFn: getSystemSettings })

  return (
    <div className="h-full overflow-auto px-8 py-7">
      <header className="mb-7">
        <h1 className="text-3xl font-semibold tracking-tight">设置</h1>
      </header>

      <div className="space-y-5">
        <SystemSettingsPanel
          data={systemSettingsQuery.data}
          isLoading={systemSettingsQuery.isLoading}
          error={systemSettingsQuery.error}
        />
      </div>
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
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
              <InfoTile label="配置文件" value={data.config_path} mono className="xl:col-span-2" />
              <InfoTile label=".env 文件" value={data.env_file_path || "未设置"} mono />
              <InfoTile label="配置段" value={String(data.section_names.length)} />
              <InfoTile label="监听" value={data.watch_enabled ? "已开启" : "未开启"} />
            </div>

            <div className="grid gap-4 xl:grid-cols-2">
              {data.section_names.map((sectionName) => (
                <ConfigSectionCard
                  key={sectionName}
                  name={sectionName}
                  value={data.raw_config[sectionName]}
                  loaded={data.loaded_section_names.includes(sectionName)}
                />
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </Panel>
  )
}

function ConfigSectionCard({ name, value, loaded }: { name: string; value: unknown; loaded: boolean }) {
  return (
    <section className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.03]">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
        <h3 className="truncate font-mono text-sm font-medium text-slate-100">{name}</h3>
        <span className={loaded ? "text-xs text-emerald-300" : "text-xs text-slate-500"}>{loaded ? "已解析" : "未解析"}</span>
      </div>
      <div className="max-h-[22rem] overflow-auto p-4">
        <ConfigValue value={value} />
      </div>
    </section>
  )
}

function ConfigValue({ value, depth = 0 }: { value: unknown; depth?: number }) {
  if (Array.isArray(value)) {
    if (value.length === 0) return <span className="font-mono text-xs text-slate-500">[]</span>

    return (
      <div className="space-y-2">
        {value.map((item, index) => (
          <div key={index} className="rounded-lg border border-white/10 bg-black/10 p-2">
            <div className="mb-1 font-mono text-[11px] text-slate-500">[{index}]</div>
            <ConfigValue value={item} depth={depth + 1} />
          </div>
        ))}
      </div>
    )
  }

  if (isRecord(value)) {
    const entries = Object.entries(value)
    if (entries.length === 0) return <span className="font-mono text-xs text-slate-500">{"{}"}</span>

    return (
      <dl className="space-y-2">
        {entries.map(([key, item]) => (
          <div key={key} className={depth === 0 ? "grid gap-1 md:grid-cols-[11rem_minmax(0,1fr)]" : "space-y-1"}>
            <dt className="break-all font-mono text-xs text-slate-500">{key}</dt>
            <dd className="min-w-0">
              <ConfigValue value={item} depth={depth + 1} />
            </dd>
          </div>
        ))}
      </dl>
    )
  }

  return <span className="break-all font-mono text-xs text-slate-300">{formatValue(value)}</span>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null
}

function formatValue(value: unknown) {
  if (value === null || value === undefined) return "null"
  if (typeof value === "string") return value || "\"\""
  if (typeof value === "boolean") return value ? "true" : "false"
  return String(value)
}

function InfoTile({
  label,
  value,
  mono = false,
  className = "",
}: {
  label: string
  value: string
  mono?: boolean
  className?: string
}) {
  return (
    <div className={`min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] p-4 ${className}`}>
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-2 truncate text-sm text-slate-200 ${mono ? "font-mono" : ""}`}>{value}</div>
    </div>
  )
}
