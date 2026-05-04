import { useMemo, useState } from "react"

import type { ToolSummary } from "@/features/studio/studioApi"
import { matchesQuery } from "@/shared/components/ResourceManagement"

type ToolStatusFilter = "all" | "selected" | "unselected"

type ToolGroup = {
  name: string
  ids: string[]
}

export function SelectedToolsPanel({ selectedToolIds, tools, onChange }: { selectedToolIds: string[]; tools: ToolSummary[]; onChange: (toolIds: string[]) => void }) {
  const toolMap = useMemo(() => new Map(tools.map((tool) => [tool.tool_name, tool])), [tools])
  const groups = useMemo(() => groupSelectedToolIds(selectedToolIds, toolMap), [selectedToolIds, toolMap])
  const knownSelectedCount = selectedToolIds.filter((toolId) => toolMap.has(toolId)).length
  const alwaysEnabledCount = selectedToolIds.filter((toolId) => toolMap.get(toolId)?.always_enabled).length

  function removeTool(toolId: string) {
    onChange(selectedToolIds.filter((id) => id !== toolId))
  }

  if (selectedToolIds.length === 0) {
    return <div className="rounded border border-dashed border-white/10 bg-white/[0.02] px-3 py-2 text-xs text-slate-600">未授权本地工具，可从右侧工具库按分组添加。</div>
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-white/10 bg-white/[0.02] px-3 py-2">
        <div className="text-xs text-slate-400">
          已授权 <span className="font-mono text-slate-100">{selectedToolIds.length}</span> 个 · {groups.length} 个分组
          {alwaysEnabledCount > 0 && <span className="text-slate-600"> · {alwaysEnabledCount} 个始终可用</span>}
          {knownSelectedCount !== selectedToolIds.length && <span className="text-amber-300"> · {selectedToolIds.length - knownSelectedCount} 个未在库中</span>}
        </div>
        <button type="button" onClick={() => onChange([])} className="rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300">
          清空
        </button>
      </div>
      <div className="space-y-2">
        {groups.map((group) => (
          <section key={group.name} className="rounded-lg border border-white/10 bg-black/10">
            <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
              <div className="min-w-0 truncate text-xs font-medium text-slate-300">{group.name}</div>
              <div className="font-mono text-[11px] text-slate-600">{group.ids.length}</div>
            </div>
            <div className="divide-y divide-white/10">
              {group.ids.map((toolId) => {
                const tool = toolMap.get(toolId)
                return (
                  <div key={toolId} className="grid grid-cols-[minmax(0,1fr)_auto] gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="min-w-0 truncate font-mono text-xs text-slate-100">{tool?.tool_name ?? toolId}</span>
                        {tool && <ToolBadge>{categoryLabel(tool.category)}</ToolBadge>}
                        {tool?.always_enabled && <ToolBadge>始终可用</ToolBadge>}
                        {!tool && <ToolBadge tone="warning">未在库中</ToolBadge>}
                      </div>
                      {tool?.description && <div className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500">{tool.description}</div>}
                    </div>
                    <button type="button" onClick={() => removeTool(toolId)} className="self-start rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300">
                      移除
                    </button>
                  </div>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}

export function ToolLibraryPanel({ tools, selectedToolIds, onChange }: { tools: ToolSummary[]; selectedToolIds: string[]; onChange: (toolIds: string[]) => void }) {
  const [query, setQuery] = useState("")
  const [activeGroup, setActiveGroup] = useState("__all")
  const [statusFilter, setStatusFilter] = useState<ToolStatusFilter>("all")
  const selected = useMemo(() => new Set(selectedToolIds), [selectedToolIds])
  const groups = useMemo(() => buildToolGroups(tools, selected), [tools, selected])
  const knownSelectedCount = useMemo(() => tools.filter((tool) => selected.has(tool.tool_name)).length, [selected, tools])
  const filtered = useMemo(
    () =>
      tools
        .filter((tool) => activeGroup === "__all" || tool.group === activeGroup)
        .filter((tool) => {
          if (statusFilter === "selected") return selected.has(tool.tool_name)
          if (statusFilter === "unselected") return !selected.has(tool.tool_name)
          return true
        })
        .filter((tool) => matchesQuery([tool.tool_name, tool.group, tool.category, tool.description, tool.wiki ?? "", tool.allowed_loop_decisions.join(" ")], query))
        .sort((left, right) => Number(selected.has(right.tool_name)) - Number(selected.has(left.tool_name)) || left.group.localeCompare(right.group) || left.tool_name.localeCompare(right.tool_name)),
    [activeGroup, query, selected, statusFilter, tools],
  )

  function toggleTool(toolId: string) {
    onChange(toggleId(selectedToolIds, toolId))
  }

  return (
    <aside className="min-w-0 overflow-auto bg-[#0f1011] px-3 py-4">
      <div className="mb-3 flex items-center justify-between gap-2 px-1">
        <div className="text-xs font-medium text-slate-500">本地工具库</div>
        <div className="font-mono text-[11px] text-slate-600">{selectedToolIds.length}/{tools.length}</div>
      </div>
      <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索工具..." className={inputClassName("h-8 text-xs")} />
      <div className="mt-2 grid grid-cols-3 gap-1 rounded bg-white/[0.03] p-1">
        <ToolFilterButton active={statusFilter === "all"} onClick={() => setStatusFilter("all")}>全部</ToolFilterButton>
        <ToolFilterButton active={statusFilter === "unselected"} onClick={() => setStatusFilter("unselected")}>未选</ToolFilterButton>
        <ToolFilterButton active={statusFilter === "selected"} onClick={() => setStatusFilter("selected")}>已选</ToolFilterButton>
      </div>
      <div className="mt-3 flex flex-wrap gap-1.5">
        <GroupFilterChip active={activeGroup === "__all"} label="全部" count={tools.length} selectedCount={knownSelectedCount} onClick={() => setActiveGroup("__all")} />
        {groups.map((group) => (
          <GroupFilterChip key={group.name} active={activeGroup === group.name} label={group.name} count={group.count} selectedCount={group.selectedCount} onClick={() => setActiveGroup(group.name)} />
        ))}
      </div>
      <div className="mt-3 space-y-1.5">
        {filtered.length === 0 && <div className="rounded border border-dashed border-white/10 px-3 py-2 text-xs text-slate-600">没有匹配的工具</div>}
        {filtered.map((tool) => {
          const active = selected.has(tool.tool_name)
          return (
            <button
              key={tool.tool_name}
              type="button"
              onClick={() => toggleTool(tool.tool_name)}
              className={[
                "w-full rounded border px-2.5 py-2 text-left transition",
                active ? "border-blue-400/50 bg-blue-500/10" : "border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]",
              ].join(" ")}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-mono text-xs text-slate-100">{tool.tool_name}</div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    <ToolBadge>{tool.group}</ToolBadge>
                    <ToolBadge>{categoryLabel(tool.category)}</ToolBadge>
                    {tool.always_enabled && <ToolBadge>始终可用</ToolBadge>}
                  </div>
                </div>
                <span className={["shrink-0 rounded px-1.5 py-0.5 text-[10px]", active ? "bg-blue-500/20 text-blue-200" : "bg-white/5 text-slate-500"].join(" ")}>{active ? "已选" : "添加"}</span>
              </div>
              {tool.description && <div className="mt-1.5 line-clamp-2 text-[11px] leading-relaxed text-slate-500">{tool.description}</div>}
            </button>
          )
        })}
      </div>
    </aside>
  )
}

function groupSelectedToolIds(selectedToolIds: string[], toolMap: Map<string, ToolSummary>) {
  const groupMap = new Map<string, string[]>()
  selectedToolIds.forEach((toolId) => {
    const tool = toolMap.get(toolId)
    const groupName = tool?.group || "未在资源库中"
    groupMap.set(groupName, [...(groupMap.get(groupName) ?? []), toolId])
  })
  return Array.from(groupMap.entries()).map(([name, ids]) => ({ name, ids }))
}

function buildToolGroups(tools: ToolSummary[], selected: Set<string>) {
  const groupMap = new Map<string, { name: string; count: number; selectedCount: number }>()
  tools.forEach((tool) => {
    const current = groupMap.get(tool.group) ?? { name: tool.group, count: 0, selectedCount: 0 }
    current.count += 1
    if (selected.has(tool.tool_name)) current.selectedCount += 1
    groupMap.set(tool.group, current)
  })
  return Array.from(groupMap.values()).sort((left, right) => right.selectedCount - left.selectedCount || left.name.localeCompare(right.name))
}

function toggleId(ids: string[], id: string) {
  return ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id]
}

function categoryLabel(category: ToolSummary["category"]) {
  if (category === "lifecycle") return "生命周期"
  if (category === "system") return "系统"
  return "业务"
}

function ToolFilterButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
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

function ToolBadge({ children, tone = "default" }: { children: string; tone?: "default" | "warning" }) {
  return <span className={["rounded px-1.5 py-0.5 text-[10px]", tone === "warning" ? "bg-amber-500/10 text-amber-300" : "bg-white/5 text-slate-500"].join(" ")}>{children}</span>
}

function inputClassName(extra = "") {
  return `w-full rounded border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-blue-500 ${extra}`
}
