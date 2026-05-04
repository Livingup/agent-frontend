import { useQuery } from "@tanstack/react-query"
import { useEffect, useMemo, useState, type ReactNode } from "react"

import { listMcpTools, type McpServiceSummary, type McpToolBinding, type McpToolSummary2 } from "@/features/studio/studioApi"
import { matchesQuery } from "@/shared/components/ResourceManagement"

type BindingFilter = "all" | "bound" | "unbound"
type ConnectionFilter = "all" | "connected" | "unconnected"
type ToolStatusFilter = "all" | "selected" | "unselected"

export function McpBindingsWorkbench({
  bindings,
  services,
  activeServiceId,
  onActiveServiceChange,
  onChange,
}: {
  bindings: McpToolBinding[]
  services: McpServiceSummary[]
  activeServiceId: string | null
  onActiveServiceChange: (serviceId: string | null) => void
  onChange: (bindings: McpToolBinding[]) => void
}) {
  const serviceMap = useMemo(() => new Map(services.map((service) => [service.service_id, service])), [services])
  const activeBinding = bindings.find((binding) => binding.service_id === activeServiceId) ?? bindings[0]
  const activeService = activeBinding ? serviceMap.get(activeBinding.service_id) : undefined

  useEffect(() => {
    if (bindings.length === 0) {
      if (activeServiceId) onActiveServiceChange(null)
      return
    }
    if (!activeServiceId || !bindings.some((binding) => binding.service_id === activeServiceId)) {
      onActiveServiceChange(bindings[0].service_id)
    }
  }, [activeServiceId, bindings, onActiveServiceChange])

  function updateToolIds(serviceId: string, toolIds: string[]) {
    onChange(bindings.map((binding) => (binding.service_id === serviceId ? { ...binding, tool_ids: uniqueStrings(toolIds) } : binding)))
  }

  function removeBinding(serviceId: string) {
    const next = bindings.filter((binding) => binding.service_id !== serviceId)
    onChange(next)
    if (activeServiceId === serviceId) onActiveServiceChange(next[0]?.service_id ?? null)
  }

  if (bindings.length === 0) {
    return <div className="rounded border border-dashed border-white/10 bg-white/[0.02] px-3 py-2 text-xs text-slate-600">未绑定 MCP 服务，可从右侧 MCP 服务库添加。</div>
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {bindings.map((binding) => {
          const service = serviceMap.get(binding.service_id)
          const active = activeBinding?.service_id === binding.service_id
          return (
            <button
              key={binding.service_id}
              type="button"
              onClick={() => onActiveServiceChange(binding.service_id)}
              className={[
                "min-w-44 rounded border px-3 py-2 text-left transition",
                active ? "border-blue-400/50 bg-blue-500/10" : "border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]",
              ].join(" ")}
            >
              <div className="truncate text-xs font-medium text-slate-100">{service?.name || binding.service_id}</div>
              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                <span className="truncate font-mono">{binding.service_id}</span>
                <StatusBadge service={service} />
              </div>
              <div className="mt-1 font-mono text-[11px] text-slate-600">已授权 {binding.tool_ids.length}</div>
            </button>
          )
        })}
      </div>
      {activeBinding && (
        <section className="rounded-lg border border-white/10 bg-black/10">
          <div className="flex items-start justify-between gap-3 border-b border-white/10 px-3 py-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-slate-100">{activeService?.name || activeBinding.service_id}</div>
              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                <span className="font-mono">{activeBinding.service_id}</span>
                {activeService && <McpBadge>{activeService.group}</McpBadge>}
                <StatusBadge service={activeService} />
              </div>
            </div>
            <button type="button" onClick={() => removeBinding(activeBinding.service_id)} className="shrink-0 rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300">
              解绑服务
            </button>
          </div>
          <div className="p-3">
            <McpToolPermissionPanel binding={activeBinding} service={activeService} onChange={(toolIds) => updateToolIds(activeBinding.service_id, toolIds)} />
          </div>
        </section>
      )}
    </div>
  )
}

export function McpServiceLibraryPanel({
  services,
  bindings,
  activeServiceId,
  onActiveServiceChange,
  onChange,
}: {
  services: McpServiceSummary[]
  bindings: McpToolBinding[]
  activeServiceId: string | null
  onActiveServiceChange: (serviceId: string | null) => void
  onChange: (bindings: McpToolBinding[]) => void
}) {
  const [query, setQuery] = useState("")
  const [bindingFilter, setBindingFilter] = useState<BindingFilter>("all")
  const [connectionFilter, setConnectionFilter] = useState<ConnectionFilter>("all")
  const [activeGroup, setActiveGroup] = useState("__all")
  const bindingMap = useMemo(() => new Map(bindings.map((binding) => [binding.service_id, binding])), [bindings])
  const groups = useMemo(() => buildServiceGroups(services, bindingMap), [bindingMap, services])
  const knownBoundCount = useMemo(() => services.filter((service) => bindingMap.has(service.service_id)).length, [bindingMap, services])
  const filtered = useMemo(
    () =>
      services
        .filter((service) => activeGroup === "__all" || service.group === activeGroup)
        .filter((service) => {
          const bound = bindingMap.has(service.service_id)
          if (bindingFilter === "bound") return bound
          if (bindingFilter === "unbound") return !bound
          return true
        })
        .filter((service) => {
          if (connectionFilter === "connected") return service.connected
          if (connectionFilter === "unconnected") return !service.connected
          return true
        })
        .filter((service) => matchesQuery([service.name, service.service_id, service.group, service.description ?? "", service.connected ? "已连接 connected" : "未连接 disconnected"], query))
        .sort((left, right) => Number(bindingMap.has(right.service_id)) - Number(bindingMap.has(left.service_id)) || left.group.localeCompare(right.group) || left.name.localeCompare(right.name)),
    [activeGroup, bindingFilter, bindingMap, connectionFilter, query, services],
  )

  function selectService(serviceId: string) {
    if (!bindingMap.has(serviceId)) onChange([...bindings, { service_id: serviceId, tool_ids: [] }])
    onActiveServiceChange(serviceId)
  }

  return (
    <aside className="min-w-0 overflow-auto bg-[#0f1011] px-3 py-4">
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        <div className="text-xs font-medium text-slate-500">MCP 服务</div>
        <div className="font-mono text-[11px] text-slate-600">{bindings.length}/{services.length}</div>
      </div>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索服务..." className={inputClassName("h-8 text-xs")} />
      <div className="mt-2 grid grid-cols-3 gap-1 rounded bg-white/[0.03] p-1">
        <FilterButton active={bindingFilter === "all"} onClick={() => setBindingFilter("all")}>全部</FilterButton>
        <FilterButton active={bindingFilter === "unbound"} onClick={() => setBindingFilter("unbound")}>未绑定</FilterButton>
        <FilterButton active={bindingFilter === "bound"} onClick={() => setBindingFilter("bound")}>已绑定</FilterButton>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1 rounded bg-white/[0.03] p-1">
        <FilterButton active={connectionFilter === "all"} onClick={() => setConnectionFilter("all")}>全部</FilterButton>
        <FilterButton active={connectionFilter === "connected"} onClick={() => setConnectionFilter("connected")}>已连接</FilterButton>
        <FilterButton active={connectionFilter === "unconnected"} onClick={() => setConnectionFilter("unconnected")}>未连接</FilterButton>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <GroupFilterChip active={activeGroup === "__all"} label="全部" count={services.length} selectedCount={knownBoundCount} onClick={() => setActiveGroup("__all")} />
        {groups.map((group) => (
          <GroupFilterChip key={group.name} active={activeGroup === group.name} label={group.name} count={group.count} selectedCount={group.boundCount} onClick={() => setActiveGroup(group.name)} />
        ))}
      </div>
      <div className="mt-3 space-y-1.5">
        {filtered.length === 0 && <div className="rounded border border-dashed border-white/10 px-3 py-2 text-xs text-slate-600">没有匹配的 MCP 服务</div>}
        {filtered.map((service) => {
          const binding = bindingMap.get(service.service_id)
          const bound = Boolean(binding)
          const active = activeServiceId === service.service_id
          return (
            <button
              key={service.service_id}
              type="button"
              onClick={() => selectService(service.service_id)}
              className={[
                "w-full rounded border px-2.5 py-2 text-left transition",
                active ? "border-blue-400/60 bg-blue-500/15" : bound ? "border-blue-400/35 bg-blue-500/10" : "border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]",
              ].join(" ")}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-xs font-medium text-slate-100">{service.name}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <McpBadge>{service.group}</McpBadge>
                    <StatusBadge service={service} />
                    {bound && <McpBadge>{`已授权 ${binding?.tool_ids.length ?? 0}`}</McpBadge>}
                  </div>
                </div>
                <span className={["shrink-0 rounded px-1.5 py-0.5 text-[10px]", bound ? "bg-blue-500/20 text-blue-200" : "bg-white/5 text-slate-500"].join(" ")}>{bound ? "配置" : "绑定"}</span>
              </div>
              <div className="mt-1 truncate font-mono text-[11px] text-slate-600">{service.service_id}</div>
              {service.description && <div className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500">{service.description}</div>}
            </button>
          )
        })}
      </div>
    </aside>
  )
}

function McpToolPermissionPanel({ binding, service, onChange }: { binding: McpToolBinding; service?: McpServiceSummary; onChange: (toolIds: string[]) => void }) {
  const [query, setQuery] = useState("")
  const [statusFilter, setStatusFilter] = useState<ToolStatusFilter>("all")
  const toolsQuery = useQuery({
    queryKey: ["mcp-tools", binding.service_id],
    queryFn: () => listMcpTools(binding.service_id),
    enabled: Boolean(service?.connected),
    retry: false,
  })
  const tools = toolsQuery.data ?? []
  const selected = useMemo(() => new Set(binding.tool_ids), [binding.tool_ids])
  const knownToolNames = useMemo(() => new Set(tools.map((tool) => tool.name)), [tools])
  const unknownSelectedToolIds = useMemo(() => binding.tool_ids.filter((toolId) => !knownToolNames.has(toolId)), [binding.tool_ids, knownToolNames])
  const filtered = useMemo(() => filterMcpTools(tools, selected, query, statusFilter), [query, selected, statusFilter, tools])

  if (!service?.connected || toolsQuery.isError || tools.length === 0) {
    return <ManualMcpToolIdsField service={service} value={binding.tool_ids} onChange={onChange} />
  }

  function toggleTool(toolName: string) {
    onChange(toggleId(binding.tool_ids, toolName))
  }

  function selectAllKnownTools() {
    onChange(uniqueStrings([...unknownSelectedToolIds, ...tools.map((tool) => tool.name)]))
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-slate-500">
          已授权 <span className="font-mono text-slate-200">{binding.tool_ids.length}</span>/<span className="font-mono">{tools.length}</span>
          {unknownSelectedToolIds.length > 0 && <span className="text-amber-300">  {unknownSelectedToolIds.length} 个未在当前列表中</span>}
        </div>
        <div className="flex gap-1.5">
          <button type="button" onClick={selectAllKnownTools} className="rounded bg-white/5 px-2 py-1 text-xs text-slate-400 hover:bg-white/10 hover:text-slate-200">全选</button>
          <button type="button" onClick={() => onChange([])} className="rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300">清空</button>
        </div>
      </div>
      <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_12rem]">
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索工具..." className={inputClassName("h-8 text-xs")} />
        <div className="grid grid-cols-3 gap-1 rounded bg-white/[0.03] p-1">
          <FilterButton active={statusFilter === "all"} onClick={() => setStatusFilter("all")}>全部</FilterButton>
          <FilterButton active={statusFilter === "unselected"} onClick={() => setStatusFilter("unselected")}>未选</FilterButton>
          <FilterButton active={statusFilter === "selected"} onClick={() => setStatusFilter("selected")}>已选</FilterButton>
        </div>
      </div>
      {unknownSelectedToolIds.length > 0 && (
        <div className="flex flex-wrap gap-1.5 rounded border border-amber-400/20 bg-amber-500/5 px-2 py-2">
          {unknownSelectedToolIds.map((toolId) => (
            <button key={toolId} type="button" onClick={() => onChange(binding.tool_ids.filter((id) => id !== toolId))} className="rounded bg-amber-500/10 px-2 py-0.5 font-mono text-[11px] text-amber-300 hover:bg-amber-500/20">
              {toolId} 
            </button>
          ))}
        </div>
      )}
      <div className="grid grid-cols-1 gap-1.5 xl:grid-cols-2">
        {filtered.length === 0 && <div className="rounded border border-dashed border-white/10 px-3 py-2 text-xs text-slate-600 xl:col-span-2">没有匹配的工具</div>}
        {filtered.map((tool) => {
          const active = selected.has(tool.name)
          return (
            <button
              key={tool.name}
              type="button"
              onClick={() => toggleTool(tool.name)}
              className={[
                "rounded border px-2.5 py-2 text-left transition",
                active ? "border-blue-400/45 bg-blue-500/10" : "border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]",
              ].join(" ")}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 truncate font-mono text-xs text-slate-100">{tool.name}</div>
                <span className={["shrink-0 rounded px-1.5 py-0.5 text-[10px]", active ? "bg-blue-500/20 text-blue-200" : "bg-white/5 text-slate-500"].join(" ")}>{active ? "已选" : "添加"}</span>
              </div>
              {tool.description && <div className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500">{tool.description}</div>}
            </button>
          )
        })}
      </div>
    </div>
  )
}

function ManualMcpToolIdsField({ service, value, onChange }: { service?: McpServiceSummary; value: string[]; onChange: (value: string[]) => void }) {
  const [text, setText] = useState(value.join(", "))

  useEffect(() => {
    setText(value.join(", "))
  }, [value])

  return (
    <div className="space-y-2">
      <div className="rounded border border-amber-400/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-200">
        {service?.connected ? "当前服务暂未返回可选工具列表，请手动填写允许的 Tool IDs。" : "当前服务未连接，先保留手动 Tool IDs 配置。"}
      </div>
      <textarea
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          onChange(parseIdList(event.target.value))
        }}
        rows={5}
        placeholder="tool_a, tool_b"
        className={inputClassName("min-h-24 font-mono leading-relaxed")}
      />
    </div>
  )
}

function filterMcpTools(tools: McpToolSummary2[], selected: Set<string>, query: string, statusFilter: ToolStatusFilter) {
  return tools
    .filter((tool) => {
      if (statusFilter === "selected") return selected.has(tool.name)
      if (statusFilter === "unselected") return !selected.has(tool.name)
      return true
    })
    .filter((tool) => matchesQuery([tool.name, tool.description ?? ""], query))
    .sort((left, right) => Number(selected.has(right.name)) - Number(selected.has(left.name)) || left.name.localeCompare(right.name))
}

function buildServiceGroups(services: McpServiceSummary[], bindingMap: Map<string, McpToolBinding>) {
  const groupMap = new Map<string, { name: string; count: number; boundCount: number }>()
  services.forEach((service) => {
    const current = groupMap.get(service.group) ?? { name: service.group, count: 0, boundCount: 0 }
    current.count += 1
    if (bindingMap.has(service.service_id)) current.boundCount += 1
    groupMap.set(service.group, current)
  })
  return Array.from(groupMap.values()).sort((left, right) => right.boundCount - left.boundCount || left.name.localeCompare(right.name))
}

function StatusBadge({ service }: { service?: McpServiceSummary }) {
  if (!service) return <McpBadge tone="warning">未在库中</McpBadge>
  if (!service.enabled) return <McpBadge tone="warning">已禁用</McpBadge>
  if (service.connected) return <McpBadge tone="success">已连接</McpBadge>
  return <McpBadge tone="warning">未连接</McpBadge>
}

function FilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} className={["rounded px-2 py-1 text-xs transition", active ? "bg-white/10 text-slate-100" : "text-slate-500 hover:bg-white/5 hover:text-slate-300"].join(" ")}>
      {children}
    </button>
  )
}

function GroupFilterChip({ active, label, count, selectedCount, onClick }: { active: boolean; label: string; count: number; selectedCount: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "rounded-full border px-2 py-0.5 text-[11px] transition",
        active ? "border-blue-400/50 bg-blue-500/10 text-blue-100" : "border-white/10 bg-white/[0.02] text-slate-500 hover:border-white/20 hover:text-slate-300",
      ].join(" ")}
    >
      {label} <span className="font-mono text-slate-600">{selectedCount}/{count}</span>
    </button>
  )
}

function McpBadge({ children, tone = "default" }: { children: ReactNode; tone?: "default" | "success" | "warning" }) {
  const className = tone === "success" ? "bg-emerald-500/10 text-emerald-300" : tone === "warning" ? "bg-amber-500/10 text-amber-300" : "bg-white/5 text-slate-500"
  return <span className={`rounded px-1.5 py-0.5 text-[10px] ${className}`}>{children}</span>
}

function toggleId(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}

function parseIdList(value: string) {
  return uniqueStrings(value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean))
}

function uniqueStrings(values: string[]) {
  return [...new Set(values.map((value) => value.trim()).filter(Boolean))]
}

function inputClassName(extra = "") {
  return `w-full rounded border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-blue-500 ${extra}`
}
