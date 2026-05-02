import { useQuery } from "@tanstack/react-query"

import { listMcpServices } from "@/features/studio/studioApi"
import { Badge } from "@/shared/components/Badge"

export function McpPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["mcp"], queryFn: listMcpServices })

  return (
    <div className="h-full overflow-auto bg-[#101112] px-6 py-5">
      <header className="mb-5 flex items-center justify-between">
        <h1 className="text-lg font-semibold text-slate-100">MCP 服务管理</h1>
        <span className="text-xs text-slate-500">{data ? `${data.length} 个` : ""}</span>
      </header>

      {isLoading && <div className="text-sm text-slate-500">加载中…</div>}
      {error && <div className="text-sm text-red-400">加载失败</div>}

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2 xl:grid-cols-3">
        {data?.map((service) => (
          <div key={service.service_id} className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-medium text-slate-100">{service.name}</div>
                <div className="mt-1 truncate font-mono text-xs text-slate-500">{service.service_id}</div>
              </div>
              <Badge tone={service.connected ? "green" : service.enabled ? "amber" : "slate"}>
                {service.connected ? "已连接" : service.enabled ? "已启用" : "已禁用"}
              </Badge>
            </div>
            <div className="mt-3 text-xs text-slate-400">{service.transport_type}</div>
          </div>
        ))}
      </div>
    </div>
  )
}
