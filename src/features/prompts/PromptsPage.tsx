import { useQuery } from "@tanstack/react-query"

import { listPromptSnippets } from "@/features/studio/studioApi"

export function PromptsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["prompts"], queryFn: listPromptSnippets })

  return (
    <div className="h-full overflow-auto bg-[#101112] px-6 py-5">
      <header className="mb-5 flex items-center justify-between">
        <h1 className="text-lg font-semibold text-slate-100">提示词模板</h1>
        <span className="text-xs text-slate-500">{data ? `${data.length} 个` : ""}</span>
      </header>

      {isLoading && <div className="text-sm text-slate-500">加载中…</div>}
      {error && <div className="text-sm text-red-400">加载失败</div>}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {data?.map((snippet) => (
          <div key={snippet.name} className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-slate-100">{snippet.name}</div>
                <div className="mt-1 text-xs text-slate-500">{snippet.category}</div>
              </div>
              <span className="text-xs text-slate-400">{snippet.text.length} 字</span>
            </div>
            <div className="mt-3 line-clamp-2 text-xs text-slate-400">{snippet.text}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
