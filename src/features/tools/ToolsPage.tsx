import { useMemo, useState } from "react"
import { useQuery } from "@tanstack/react-query"
import { ChevronDown, ChevronRight, X } from "lucide-react"

import { type ToolSummary, type ToolDetail, listTools, getToolDetail } from "@/features/studio/studioApi"
import { Badge } from "@/shared/components/Badge"

/* ── 分类配置 ─────────────────────────────────────────────── */

const CATEGORY_META: Record<string, { label: string; tone: "blue" | "amber" | "purple" }> = {
  business: { label: "业务工具", tone: "blue" },
  lifecycle: { label: "生命周期工具", tone: "amber" },
  system: { label: "系统工具", tone: "purple" },
}
const CATEGORY_ORDER = ["business", "lifecycle", "system"]

/* ── 二级分组工具函数 ─────────────────────────────────────── */

type GroupedByCategory = {
  category: string
  label: string
  tone: "blue" | "amber" | "purple"
  groups: { group: string; tools: ToolSummary[] }[]
  total: number
}

function buildTwoLevelGroups(tools: ToolSummary[]): GroupedByCategory[] {
  const catMap = new Map<string, ToolSummary[]>()
  for (const t of tools) {
    const list = catMap.get(t.category) ?? []
    list.push(t)
    catMap.set(t.category, list)
  }

  const result: GroupedByCategory[] = []
  const ordered = [...CATEGORY_ORDER, ...[...catMap.keys()].filter((c) => !CATEGORY_ORDER.includes(c))]

  for (const cat of ordered) {
    const items = catMap.get(cat)
    if (!items?.length) continue
    const gMap = new Map<string, ToolSummary[]>()
    for (const t of items) {
      const list = gMap.get(t.group) ?? []
      list.push(t)
      gMap.set(t.group, list)
    }
    const groups = [...gMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([group, gTools]) => ({ group, tools: gTools }))

    const meta = CATEGORY_META[cat] ?? { label: cat, tone: "blue" as const }
    result.push({ category: cat, label: meta.label, tone: meta.tone, groups, total: items.length })
  }
  return result
}

/* ── 页面组件 ─────────────────────────────────────────────── */

export function ToolsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["tools"], queryFn: listTools })
  const grouped = useMemo(() => (data ? buildTwoLevelGroups(data) : []), [data])
  const [selected, setSelected] = useState<string | null>(null)

  return (
    <div className="flex h-full bg-[#101112]">
      {/* 左侧：工具列表 */}
      <div className={[
        "h-full overflow-auto px-6 py-5",
        selected ? "w-1/2 border-r border-white/10" : "w-full",
      ].join(" ")}>
        <header className="mb-5 flex items-center justify-between">
          <h1 className="text-lg font-semibold text-slate-100">本地工具</h1>
          <span className="text-xs text-slate-500">{data ? `${data.length} 个` : ""}</span>
        </header>

        {isLoading && <div className="text-sm text-slate-500">加载中…</div>}
        {error && <div className="text-sm text-red-400">加载失败</div>}

        <div className="space-y-6">
          {grouped.map((cat) => (
            <CategorySection
              key={cat.category}
              data={cat}
              selected={selected}
              onSelect={setSelected}
              compact={!!selected}
            />
          ))}
        </div>
      </div>

      {/* 右侧：工具详情 */}
      {selected && (
        <div className="h-full w-1/2 overflow-auto">
          <ToolDetailPanel name={selected} onClose={() => setSelected(null)} />
        </div>
      )}
    </div>
  )
}

/* ── 一级分组：category ───────────────────────────────────── */

function CategorySection({
  data, selected, onSelect, compact,
}: {
  data: GroupedByCategory
  selected: string | null
  onSelect: (name: string) => void
  compact: boolean
}) {
  const [open, setOpen] = useState(true)
  const Icon = open ? ChevronDown : ChevronRight

  return (
    <section>
      <button
        onClick={() => setOpen(!open)}
        className="mb-3 flex items-center gap-2 text-sm font-medium text-slate-200 hover:text-white"
      >
        <Icon size={14} className="shrink-0 text-slate-500" />
        <Badge tone={data.tone}>{data.label}</Badge>
        <span className="text-xs font-normal text-slate-500">{data.total} 个</span>
      </button>

      {open && (
        <div className="space-y-4 pl-5">
          {data.groups.map((g) => (
            <GroupSection
              key={g.group}
              group={g.group}
              tools={g.tools}
              selected={selected}
              onSelect={onSelect}
              compact={compact}
            />
          ))}
        </div>
      )}
    </section>
  )
}

/* ── 二级分组：group ──────────────────────────────────────── */

function GroupSection({
  group, tools, selected, onSelect, compact,
}: {
  group: string
  tools: ToolSummary[]
  selected: string | null
  onSelect: (name: string) => void
  compact: boolean
}) {
  const [open, setOpen] = useState(true)
  const Icon = open ? ChevronDown : ChevronRight

  return (
    <div>
      <button
        onClick={() => setOpen(!open)}
        className="mb-2 flex items-center gap-2 text-xs text-slate-400 hover:text-slate-200"
      >
        <Icon size={12} className="shrink-0 text-slate-600" />
        <span className="font-medium">{group}</span>
        <span className="text-slate-600">{tools.length}</span>
      </button>

      {open && (
        <div className={compact
          ? "grid grid-cols-1 gap-2"
          : "grid grid-cols-1 gap-2 lg:grid-cols-2 xl:grid-cols-3"
        }>
          {tools.map((tool) => (
            <button
              key={tool.tool_name}
              onClick={() => onSelect(tool.tool_name)}
              className={[
                "rounded-lg border px-3.5 py-3 text-left transition",
                selected === tool.tool_name
                  ? "border-blue-500/50 bg-blue-500/10"
                  : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]",
              ].join(" ")}
            >
              <div className="truncate font-mono text-xs font-medium text-slate-100">
                {tool.tool_name}
              </div>
              {tool.description && (
                <div className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-slate-500">
                  {tool.description}
                </div>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/* ── 工具详情面板 ─────────────────────────────────────────── */

function ToolDetailPanel({ name, onClose }: { name: string; onClose: () => void }) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["tool-detail", name],
    queryFn: () => getToolDetail(name),
  })

  const catMeta = data ? CATEGORY_META[data.category] ?? { label: data.category, tone: "blue" as const } : null

  return (
    <div className="px-6 py-5">
      {/* 顶栏 */}
      <div className="mb-5 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate font-mono text-base font-semibold text-slate-100">{name}</h2>
        </div>
        <button onClick={onClose} className="shrink-0 rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white">
          <X size={16} />
        </button>
      </div>

      {isLoading && <div className="text-sm text-slate-500">加载中…</div>}
      {error && <div className="text-sm text-red-400">加载失败</div>}

      {data && (
        <div className="space-y-5">
          {/* 基本信息 */}
          <div className="flex flex-wrap items-center gap-2">
            {catMeta && <Badge tone={catMeta.tone}>{catMeta.label}</Badge>}
            <span className="text-xs text-slate-500">{data.group}</span>
            {data.always_enabled && <Badge tone="green">always enabled</Badge>}
          </div>

          {/* 描述 */}
          <div>
            <div className="mb-1 text-xs font-medium text-slate-500">描述</div>
            <div className="text-sm leading-relaxed text-slate-300">{data.description}</div>
          </div>

          {/* Wiki */}
          {data.wiki && (
            <div>
              <div className="mb-1 text-xs font-medium text-slate-500">Wiki</div>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{data.wiki}</div>
            </div>
          )}

          {/* 循环决策 */}
          <div>
            <div className="mb-1 text-xs font-medium text-slate-500">Allowed Loop Decisions</div>
            <div className="flex flex-wrap gap-1.5">
              {data.allowed_loop_decisions.map((d) => (
                <span key={d} className="rounded bg-white/10 px-2 py-0.5 font-mono text-xs text-slate-300">{d}</span>
              ))}
            </div>
          </div>

          {/* 参数 Schema */}
          {data.schemas && Object.keys(data.schemas).length > 0 && (
            <div>
              <div className="mb-2 text-xs font-medium text-slate-500">参数 Schema</div>
              {Object.entries(data.schemas).map(([platform, schema]) => (
                <div key={platform} className="mb-3">
                  <div className="mb-1 font-mono text-xs text-slate-400">{platform}</div>
                  <pre className="overflow-auto rounded border border-white/10 bg-black/30 p-3 font-mono text-xs leading-relaxed text-slate-300">
                    {JSON.stringify(schema, null, 2)}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
