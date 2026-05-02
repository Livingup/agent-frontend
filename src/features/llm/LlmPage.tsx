import { useQuery } from "@tanstack/react-query"

import { listLlmModels, listLlmProviders } from "@/features/settings/settingsApi"

export function LlmPage() {
  const modelsQuery = useQuery({ queryKey: ["llm", "models"], queryFn: listLlmModels })
  const providersQuery = useQuery({ queryKey: ["llm", "providers"], queryFn: listLlmProviders })

  return (
    <div className="h-full overflow-auto bg-[#101112] px-6 py-5">
      <header className="mb-5">
        <h1 className="text-lg font-semibold text-slate-100">LLM 服务商与模型</h1>
      </header>

      <section className="mb-6">
        <h2 className="mb-3 text-sm font-medium text-slate-300">
          服务商 <span className="text-slate-500">{providersQuery.data ? `${providersQuery.data.length} 个` : ""}</span>
        </h2>
        {providersQuery.isLoading && <div className="text-sm text-slate-500">加载中…</div>}
        {providersQuery.error && <div className="text-sm text-red-400">加载失败</div>}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {providersQuery.data?.map((provider) => (
            <div key={provider.provider_id} className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-100">{provider.name ?? provider.provider_id}</div>
                  <div className="mt-1 truncate font-mono text-xs text-slate-500">{provider.provider_id}</div>
                </div>
                <span className="text-xs text-slate-400">{provider.models.length} 模型</span>
              </div>
              <div className="mt-3 truncate text-xs text-slate-400">{provider.api_base_url}</div>
              <div className="mt-1 text-xs text-slate-500">Key {provider.api_keys.length} 个</div>
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2 className="mb-3 text-sm font-medium text-slate-300">
          模型元数据 <span className="text-slate-500">{modelsQuery.data ? `${modelsQuery.data.length} 个` : ""}</span>
        </h2>
        {modelsQuery.isLoading && <div className="text-sm text-slate-500">加载中…</div>}
        {modelsQuery.error && <div className="text-sm text-red-400">加载失败</div>}
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
          {modelsQuery.data?.map((model) => (
            <div key={model.model_id} className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-100">{model.name}</div>
                  <div className="mt-1 truncate font-mono text-xs text-slate-500">{model.model_id}</div>
                </div>
                <span className="text-xs text-slate-400">{model.supports_tool_calling ? "tool" : "text"}</span>
              </div>
              <div className="mt-3 flex gap-4 text-xs text-slate-400">
                <span>上下文 {fmt(model.context_window)}</span>
                <span>输出 {fmt(model.max_output_tokens)}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}

function fmt(n: number) {
  return new Intl.NumberFormat("zh-CN").format(n)
}
