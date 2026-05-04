import { useQuery } from "@tanstack/react-query"
import { AlertCircle, Loader2 } from "lucide-react"

import { getSystemSettings, listLlmModels, listLlmProviders, type SystemSettingsSnapshot } from "@/features/settings/settingsApi"
import { Panel, PanelHeader } from "@/shared/components/Panel"
import { ResourceCard } from "@/shared/components/ResourceCard"

export function SettingsPage() {
  const systemSettingsQuery = useQuery({ queryKey: ["settings", "system-settings"], queryFn: getSystemSettings })
  const modelsQuery = useQuery({ queryKey: ["settings", "llm-models"], queryFn: listLlmModels })
  const providersQuery = useQuery({ queryKey: ["settings", "llm-providers"], queryFn: listLlmProviders })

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

        <div className="grid grid-cols-2 gap-5">
          <ResourceCard
            title="模型"
            items={modelsQuery.data}
            isLoading={modelsQuery.isLoading}
            error={modelsQuery.error}
            emptyText="暂无模型"
            getItemKey={(model) => model.model_id}
            renderItem={(model) => (
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-sm font-medium text-slate-100">{model.model_id}</div>
                  </div>
                  <span className="text-xs text-slate-400">{model.supports_tool_calling ? "tool" : "text"}</span>
                </div>
                <div className="mt-3 flex gap-4 text-xs text-slate-400">
                  <span>上下文 {formatNumber(model.context_window)}</span>
                  <span>输出 {formatNumber(model.max_output_tokens)}</span>
                </div>
              </div>
            )}
          />

          <ResourceCard
            title="服务商"
            items={providersQuery.data}
            isLoading={providersQuery.isLoading}
            error={providersQuery.error}
            emptyText="暂无服务商"
            getItemKey={(provider) => provider.provider_id}
            renderItem={(provider) => (
              <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-sm font-medium text-slate-100">{provider.provider_id}</div>
                    <div className="mt-1 truncate font-mono text-xs text-slate-500">{provider.group || "default"}</div>
                  </div>
                </div>
                <div className="mt-3 truncate text-xs text-slate-400">{provider.api_base_url}</div>
              </div>
            )}
          />
        </div>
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
          <div className="grid gap-4 xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
            <div className="space-y-4">
              <div className="grid gap-3 md:grid-cols-2">
                <InfoTile label="配置文件" value={data.config_path} mono />
                <InfoTile label=".env 文件" value={data.env_file_path || "未设置"} mono />
                <InfoTile label="配置段" value={String(data.section_names.length)} />
                <InfoTile label="已解析" value={String(data.loaded_section_names.length)} />
              </div>

              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
                <div className="mb-3 flex items-center justify-between text-xs text-slate-500">
                  <span>Sections</span>
                  <span>{data.watch_enabled ? "watch on" : "watch off"}</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {data.section_names.map((section) => {
                    const loaded = data.loaded_section_names.includes(section)
                    return (
                      <span
                        key={section}
                        className={[
                          "rounded-full border px-2.5 py-1 font-mono text-xs",
                          loaded ? "border-emerald-400/30 bg-emerald-500/10 text-emerald-200" : "border-white/10 bg-white/[0.03] text-slate-400",
                        ].join(" ")}
                      >
                        {section}
                      </span>
                    )
                  })}
                </div>
              </div>

              <pre className="max-h-[24rem] overflow-auto rounded-2xl border border-white/10 bg-black/20 p-4 font-mono text-xs leading-6 text-slate-300">{JSON.stringify(data.raw_config, null, 2)}</pre>
            </div>

            <pre className="max-h-[38rem] overflow-auto rounded-2xl border border-white/10 bg-black/30 p-4 font-mono text-xs leading-6 text-slate-300">{data.raw_yaml}</pre>
          </div>
        ) : null}
      </div>
    </Panel>
  )
}

function InfoTile({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="min-w-0 rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <div className="text-xs text-slate-500">{label}</div>
      <div className={`mt-2 truncate text-sm text-slate-200 ${mono ? "font-mono" : ""}`}>{value}</div>
    </div>
  )
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("zh-CN").format(value)
}
