import { useQuery } from "@tanstack/react-query"

import { listTools } from "@/features/studio/studioApi"
import { Badge } from "@/shared/components/Badge"

export function ToolsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["tools"], queryFn: listTools })

  return (
    <div className="h-full overflow-auto bg-[#101112] px-6 py-5">
      <header className="mb-5 flex items-center justify-between">
        <h1 className="text-lg font-semibold text-slate-100">本地工具</h1>
        <span className="text-xs text-slate-500">{data ? `${data.length} 个` : ""}</span>
      </header>

      {isLoading && <div className="text-sm text-slate-500">加载中…</div>}
      {error && <div className="text-sm text-red-400">加载失败</div>}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {data?.map((tool) => (
          <div key={tool.tool_name} className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate font-mono text-sm font-medium text-slate-100">{tool.tool_name}</div>
                <div className="mt-1 truncate text-xs text-slate-500">{tool.group}</div>
              </div>
              <Badge tone={tool.category === "lifecycle" ? "amber" : tool.category === "system" ? "purple" : "blue"}>
                {tool.category}
              </Badge>
            </div>
            {tool.description && (
              <div className="mt-2 line-clamp-2 text-xs text-slate-400">{tool.description}</div>
            )}
          </div>
        ))}
      </div>
    </div>
  )
}
