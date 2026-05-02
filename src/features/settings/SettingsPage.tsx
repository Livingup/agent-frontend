import { useQuery } from "@tanstack/react-query"

import { listLlmModels, listLlmProviders } from "@/features/settings/settingsApi"
import { ResourceCard } from "@/shared/components/ResourceCard"

export function SettingsPage() {
  const modelsQuery = useQuery({ queryKey: ["settings", "llm-models"], queryFn: listLlmModels })
  const providersQuery = useQuery({ queryKey: ["settings", "llm-providers"], queryFn: listLlmProviders })

  return (
    <div className="h-full overflow-auto px-8 py-7">
      <header className="mb-7">
        <h1 className="text-3xl font-semibold tracking-tight">设置</h1>
      </header>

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
                  <div className="truncate text-sm font-medium text-slate-100">{model.name}</div>
                  <div className="mt-1 truncate font-mono text-xs text-slate-500">{model.model_id}</div>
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
                  <div className="truncate text-sm font-medium text-slate-100">{provider.name ?? provider.provider_id}</div>
                  <div className="mt-1 truncate font-mono text-xs text-slate-500">{provider.provider_id}</div>
                </div>
                <span className="text-xs text-slate-400">{provider.models.length} models</span>
              </div>
              <div className="mt-3 truncate text-xs text-slate-400">{provider.api_base_url}</div>
              <div className="mt-2 text-xs text-slate-500">Key {provider.api_keys.length}</div>
            </div>
          )}
        />
      </div>
    </div>
  )
}

function formatNumber(value: number) {
  return new Intl.NumberFormat("zh-CN").format(value)
}
