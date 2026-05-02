import { useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { ChevronDown, ChevronRight, Plus, Trash2, X } from "lucide-react"

import {
  type McpServiceSummary,
  type McpServiceDetail,
  type McpServerInfo,
  type McpToolSummary2,
  listMcpServices,
  getMcpService,
  addMcpService,
  updateMcpService,
  deleteMcpService,
  enableMcpService,
  disableMcpService,
  connectMcpService,
  inspectMcpService,
  listMcpTools,
} from "@/features/studio/studioApi"
import { Badge } from "@/shared/components/Badge"

/* ── 分组工具 ─────────────────────────────────────────────── */

type ServiceGroup = { group: string; services: McpServiceSummary[] }

function groupByGroupTag(list: McpServiceSummary[]): ServiceGroup[] {
  const map = new Map<string, McpServiceSummary[]>()
  for (const s of list) {
    const arr = map.get(s.group) ?? []
    arr.push(s)
    map.set(s.group, arr)
  }
  return [...map.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([group, services]) => ({ group, services }))
}

/* ── 视图模式 ─────────────────────────────────────────────── */

type ViewMode = { kind: "list" } | { kind: "detail"; serviceId: string } | { kind: "add" } | { kind: "edit"; serviceId: string }

/* ── 页面组件 ─────────────────────────────────────────────── */

export function McpPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["mcp"], queryFn: listMcpServices })
  const groups = useMemo(() => (data ? groupByGroupTag(data) : []), [data])
  const [view, setView] = useState<ViewMode>({ kind: "list" })
  const qc = useQueryClient()

  const enableMut = useMutation({
    mutationFn: enableMcpService,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["mcp"] }) },
  })
  const disableMut = useMutation({
    mutationFn: disableMcpService,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["mcp"] }) },
  })
  const deleteMut = useMutation({
    mutationFn: deleteMcpService,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mcp"] })
      setView({ kind: "list" })
    },
  })
  const connectMut = useMutation({
    mutationFn: connectMcpService,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ["mcp"] }) },
  })

  const hasPanel = view.kind !== "list"

  return (
    <div className="flex h-full bg-[#101112]">
      {/* 左侧列表 */}
      <div className={["h-full overflow-auto px-6 py-5", hasPanel ? "w-1/2 border-r border-white/10" : "w-full"].join(" ")}>
        <header className="mb-5 flex items-center justify-between">
          <h1 className="text-lg font-semibold text-slate-100">MCP 服务管理</h1>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500">{data ? `${data.length} 个` : ""}</span>
            <button
              onClick={() => setView({ kind: "add" })}
              className="flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500"
            >
              <Plus size={12} /> 新增
            </button>
          </div>
        </header>

        {isLoading && <div className="text-sm text-slate-500">加载中…</div>}
        {error && <div className="text-sm text-red-400">加载失败</div>}

        <div className="space-y-5">
          {groups.map((g) => (
            <GroupSection
              key={g.group}
              group={g}
              selected={view.kind === "detail" || view.kind === "edit" ? view.serviceId : null}
              onSelect={(id) => setView({ kind: "detail", serviceId: id })}
              onToggle={(s) => (s.enabled ? disableMut.mutate(s.service_id) : enableMut.mutate(s.service_id))}
              onConnect={(s) => connectMut.mutate(s.service_id)}
              compact={hasPanel}
            />
          ))}
        </div>
      </div>

      {/* 右侧面板 */}
      {view.kind === "detail" && (
        <div className="h-full w-1/2 overflow-auto">
          <McpDetailPanel
            serviceId={view.serviceId}
            onClose={() => setView({ kind: "list" })}
            onEdit={() => setView({ kind: "edit", serviceId: view.serviceId })}
            onDelete={() => { if (confirm("确定删除该 MCP 服务？")) deleteMut.mutate(view.serviceId) }}
          />
        </div>
      )}
      {view.kind === "add" && (
        <div className="h-full w-1/2 overflow-auto">
          <McpServiceForm
            mode="add"
            onClose={() => setView({ kind: "list" })}
            onSaved={(id) => { setView({ kind: "detail", serviceId: id }) }}
          />
        </div>
      )}
      {view.kind === "edit" && (
        <div className="h-full w-1/2 overflow-auto">
          <McpServiceForm
            mode="edit"
            serviceId={view.serviceId}
            onClose={() => setView({ kind: "detail", serviceId: view.serviceId })}
            onSaved={() => { setView({ kind: "detail", serviceId: view.serviceId }) }}
          />
        </div>
      )}
    </div>
  )
}

/* ── 分组区块 ─────────────────────────────────────────────── */

function GroupSection({
  group, selected, onSelect, onToggle, onConnect, compact,
}: {
  group: ServiceGroup
  selected: string | null
  onSelect: (id: string) => void
  onToggle: (s: McpServiceSummary) => void
  onConnect: (s: McpServiceSummary) => void
  compact: boolean
}) {
  const [open, setOpen] = useState(true)
  const Icon = open ? ChevronDown : ChevronRight

  return (
    <section>
      <button
        onClick={() => setOpen(!open)}
        className="mb-2 flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-slate-200"
      >
        <Icon size={12} className="shrink-0 text-slate-600" />
        <span>{group.group}</span>
        <span className="text-slate-600">{group.services.length}</span>
      </button>

      {open && (
        <div className={compact ? "grid grid-cols-1 gap-2" : "grid grid-cols-1 gap-2 lg:grid-cols-2 xl:grid-cols-3"}>
          {group.services.map((s) => (
            <div
              key={s.service_id}
              onClick={() => onSelect(s.service_id)}
              className={[
                "cursor-pointer rounded-lg border px-3.5 py-3 transition",
                selected === s.service_id
                  ? "border-blue-500/50 bg-blue-500/10"
                  : "border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.06]",
              ].join(" ")}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate text-sm font-medium text-slate-100">{s.name}</div>
                  <div className="mt-0.5 truncate font-mono text-xs text-slate-500">{s.service_id}</div>
                </div>
                <button
                  onClick={(e) => { e.stopPropagation(); onToggle(s) }}
                  className={[
                    "shrink-0 rounded px-2 py-0.5 text-xs font-medium transition",
                    s.enabled
                      ? "bg-green-500/20 text-green-400 hover:bg-green-500/30"
                      : "bg-slate-500/20 text-slate-400 hover:bg-slate-500/30",
                  ].join(" ")}
                >
                  {s.enabled ? "已启用" : "已禁用"}
                </button>
              </div>
              <div className="mt-1 flex items-center gap-2">
                <span className={["inline-block size-1.5 rounded-full", s.connected ? "bg-green-400" : "bg-slate-500"].join(" ")} />
                <span className="font-mono text-xs text-slate-600">{s.transport_type}</span>
                {!s.connected && s.enabled && (
                  <button
                    onClick={(e) => { e.stopPropagation(); onConnect(s) }}
                    className="text-xs text-blue-400 hover:text-blue-300"
                  >
                    连接
                  </button>
                )}
                {s.description && (
                  <span className="line-clamp-1 text-xs text-slate-500">{s.description}</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/* ── 详情面板 ─────────────────────────────────────────────── */

function McpDetailPanel({
  serviceId, onClose, onEdit, onDelete,
}: {
  serviceId: string
  onClose: () => void
  onEdit: () => void
  onDelete: () => void
}) {
  const { data, isLoading, error } = useQuery({
    queryKey: ["mcp-detail", serviceId],
    queryFn: () => getMcpService(serviceId),
  })

  // 已连接时加载服务端信息
  const { data: serverInfo } = useQuery({
    queryKey: ["mcp-inspect", serviceId],
    queryFn: () => inspectMcpService(serviceId),
    enabled: !!data?.connected,
  })

  const { data: tools } = useQuery({
    queryKey: ["mcp-tools", serviceId],
    queryFn: () => listMcpTools(serviceId),
    enabled: !!data?.connected,
  })

  return (
    <div className="px-6 py-5">
      <div className="mb-5 flex items-start justify-between gap-3">
        <h2 className="truncate text-base font-semibold text-slate-100">{data?.name ?? serviceId}</h2>
        <div className="flex shrink-0 items-center gap-1">
          <button onClick={onEdit} className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-white/10 hover:text-white">
            编辑
          </button>
          <button onClick={onDelete} className="rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300">
            <Trash2 size={14} />
          </button>
          <button onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white">
            <X size={16} />
          </button>
        </div>
      </div>

      {isLoading && <div className="text-sm text-slate-500">加载中…</div>}
      {error && <div className="text-sm text-red-400">加载失败</div>}

      {data && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={data.enabled ? "green" : "slate"}>{data.enabled ? "已启用" : "已禁用"}</Badge>
            <Badge tone={data.connected ? "green" : "amber"}>{data.connected ? "已连接" : "未连接"}</Badge>
            {!data.connected && data.enabled && (
              <ConnectButton serviceId={data.service_id} />
            )}
          </div>

          {/* ── 服务配置 ── */}
          <Field label="Service ID">{data.service_id}</Field>
          <Field label="分组">{data.group}</Field>

          {data.description && <Field label="描述">{data.description}</Field>}

          <div>
            <div className="mb-1 text-xs font-medium text-slate-500">Transport</div>
            <pre className="overflow-auto rounded border border-white/10 bg-black/30 p-3 font-mono text-xs leading-relaxed text-slate-300">
              {JSON.stringify(data.transport, null, 2)}
            </pre>
          </div>

          {data.usage_guide && (
            <div>
              <div className="mb-1 text-xs font-medium text-slate-500">Usage Guide</div>
              <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{data.usage_guide}</div>
            </div>
          )}

          {/* ── 服务端信息 ── */}
          {data.connected && (
            <div className="border-t border-white/10 pt-4">
              <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">服务端信息</h3>

              {serverInfo && (
                <div className="mb-4 space-y-2">
                  <div className="flex items-center gap-4 text-xs text-slate-300">
                    <span><span className="text-slate-500">Server </span>{serverInfo.server_name} v{serverInfo.server_version}</span>
                  </div>
                  <div className="flex items-center gap-3 text-xs">
                    <Badge tone={serverInfo.supports_tools ? "green" : "slate"}>Tools {serverInfo.supports_tools ? "✓" : "✗"}</Badge>
                    <Badge tone={serverInfo.supports_resources ? "green" : "slate"}>Resources {serverInfo.supports_resources ? "✓" : "✗"}</Badge>
                  </div>
                  {serverInfo.instructions && (
                    <div className="mt-2">
                      <div className="mb-1 text-xs font-medium text-slate-500">Instructions</div>
                      <div className="whitespace-pre-wrap text-xs leading-relaxed text-slate-400">{serverInfo.instructions}</div>
                    </div>
                  )}
                </div>
              )}

              {tools && tools.length > 0 && (
                <div>
                  <div className="mb-2 text-xs font-medium text-slate-500">工具 ({tools.length})</div>
                  <div className="space-y-1">
                    {tools.map((t) => (
                      <div key={t.name} className="rounded border border-white/5 bg-white/[0.02] px-2.5 py-1.5">
                        <div className="font-mono text-xs font-medium text-slate-200">{t.name}</div>
                        {t.description && (
                          <div className="mt-0.5 text-xs text-slate-500">{t.description}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="mb-1 text-xs font-medium text-slate-500">{label}</div>
      <div className="text-sm text-slate-300">{children}</div>
    </div>
  )
}

function ConnectButton({ serviceId }: { serviceId: string }) {
  const qc = useQueryClient()
  const mut = useMutation({
    mutationFn: connectMcpService,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mcp"] })
      qc.invalidateQueries({ queryKey: ["mcp-detail", serviceId] })
    },
  })
  return (
    <button
      onClick={() => mut.mutate(serviceId)}
      disabled={mut.isPending}
      className="rounded bg-blue-600/20 px-2 py-0.5 text-xs font-medium text-blue-400 hover:bg-blue-600/30 disabled:opacity-50"
    >
      {mut.isPending ? "连接中…" : mut.isError ? "连接失败，重试" : "连接"}
    </button>
  )
}

/* ── 新增 / 编辑表单 ─────────────────────────────────────── */

function McpServiceForm({
  mode, serviceId, onClose, onSaved,
}: {
  mode: "add" | "edit"
  serviceId?: string
  onClose: () => void
  onSaved: (id: string) => void
}) {
  const qc = useQueryClient()

  // 编辑模式加载已有数据
  const { data: existing } = useQuery({
    queryKey: ["mcp-detail", serviceId],
    queryFn: () => getMcpService(serviceId!),
    enabled: mode === "edit" && !!serviceId,
  })

  const [formId, setFormId] = useState("")
  const [formName, setFormName] = useState("")
  const [formDesc, setFormDesc] = useState("")
  const [formGroup, setFormGroup] = useState("default")
  const [formTransport, setFormTransport] = useState(STDIO_TEMPLATE)
  const [formGuide, setFormGuide] = useState("")
  const [loaded, setLoaded] = useState(false)
  const [errMsg, setErrMsg] = useState("")

  // 编辑模式填充现有数据
  if (mode === "edit" && existing && !loaded) {
    setFormId(existing.service_id)
    setFormName(existing.name)
    setFormDesc(existing.description ?? "")
    setFormGroup(existing.group)
    setFormTransport(JSON.stringify(existing.transport, null, 2))
    setFormGuide(existing.usage_guide ?? "")
    setLoaded(true)
  }

  const addMut = useMutation({
    mutationFn: addMcpService,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mcp"] })
      onSaved(formId)
    },
    onError: (e: any) => setErrMsg(e?.message ?? "添加失败"),
  })

  const updateMut = useMutation({
    mutationFn: (body: Parameters<typeof updateMcpService>[1]) => updateMcpService(serviceId!, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["mcp"] })
      qc.invalidateQueries({ queryKey: ["mcp-detail", serviceId] })
      onSaved(serviceId!)
    },
    onError: (e: any) => setErrMsg(e?.message ?? "更新失败"),
  })

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setErrMsg("")
    let transport: Record<string, unknown>
    try {
      transport = JSON.parse(formTransport)
    } catch {
      setErrMsg("Transport JSON 格式错误")
      return
    }

    if (mode === "add") {
      if (!formId.trim()) { setErrMsg("Service ID 不能为空"); return }
      if (!formName.trim()) { setErrMsg("名称不能为空"); return }
      addMut.mutate({
        service_id: formId.trim(),
        name: formName.trim(),
        transport,
        description: formDesc.trim() || undefined,
        group: formGroup.trim() || "default",
        usage_guide: formGuide.trim() || undefined,
      })
    } else {
      const body: Parameters<typeof updateMcpService>[1] = {}
      if (formName.trim() !== existing?.name) body.name = formName.trim()
      if ((formDesc.trim() || null) !== existing?.description) body.description = formDesc.trim() || null
      if (formGroup.trim() !== existing?.group) body.group = formGroup.trim() || "default"
      if (formGuide.trim() !== (existing?.usage_guide ?? "")) body.usage_guide = formGuide.trim() || null
      body.transport = transport
      updateMut.mutate(body)
    }
  }

  const saving = addMut.isPending || updateMut.isPending

  return (
    <form onSubmit={handleSubmit} className="flex h-full flex-col px-6 py-5">
      <div className="mb-5 flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-100">
          {mode === "add" ? "新增 MCP 服务" : "编辑 MCP 服务"}
        </h2>
        <button type="button" onClick={onClose} className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white">
          <X size={16} />
        </button>
      </div>

      <div className="flex-1 space-y-4 overflow-auto">
        {mode === "add" && (
          <FormField label="Service ID">
            <input
              value={formId}
              onChange={(e) => setFormId(e.target.value)}
              placeholder="my-mcp-service"
              className="w-full rounded border border-white/10 bg-white/5 px-3 py-1.5 font-mono text-sm text-slate-100 outline-none focus:border-blue-500"
            />
          </FormField>
        )}

        <FormField label="名称">
          <input
            value={formName}
            onChange={(e) => setFormName(e.target.value)}
            placeholder="服务显示名称"
            className="w-full rounded border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-blue-500"
          />
        </FormField>

        <FormField label="描述">
          <input
            value={formDesc}
            onChange={(e) => setFormDesc(e.target.value)}
            placeholder="可选"
            className="w-full rounded border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-blue-500"
          />
        </FormField>

        <FormField label="分组">
          <input
            value={formGroup}
            onChange={(e) => setFormGroup(e.target.value)}
            placeholder="default"
            className="w-full rounded border border-white/10 bg-white/5 px-3 py-1.5 text-sm text-slate-100 outline-none focus:border-blue-500"
          />
        </FormField>

        <FormField label="Transport (JSON)">
          <div className="mb-1.5 flex gap-1">
            {(["stdio", "streamable-http"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setFormTransport(t === "stdio" ? STDIO_TEMPLATE : HTTP_TEMPLATE)}
                className="rounded bg-white/5 px-2 py-0.5 text-xs text-slate-400 hover:bg-white/10 hover:text-slate-200"
              >
                {t} 模板
              </button>
            ))}
          </div>
          <textarea
            value={formTransport}
            onChange={(e) => setFormTransport(e.target.value)}
            rows={10}
            className="w-full rounded border border-white/10 bg-white/5 px-3 py-2 font-mono text-xs leading-relaxed text-slate-100 outline-none focus:border-blue-500"
          />
        </FormField>

        <FormField label="Usage Guide">
          <textarea
            value={formGuide}
            onChange={(e) => setFormGuide(e.target.value)}
            rows={4}
            placeholder="可选，MCP 服务使用指南"
            className="w-full rounded border border-white/10 bg-white/5 px-3 py-2 text-sm leading-relaxed text-slate-100 outline-none focus:border-blue-500"
          />
        </FormField>
      </div>

      {errMsg && <div className="mt-3 text-xs text-red-400">{errMsg}</div>}

      <div className="mt-4 flex items-center justify-end gap-2 border-t border-white/10 pt-4">
        <button
          type="button"
          onClick={onClose}
          className="rounded px-3 py-1.5 text-xs text-slate-400 hover:bg-white/10 hover:text-white"
        >
          取消
        </button>
        <button
          type="submit"
          disabled={saving}
          className="rounded bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50"
        >
          {saving ? "保存中…" : "保存"}
        </button>
      </div>
    </form>
  )
}

function FormField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-slate-500">{label}</label>
      {children}
    </div>
  )
}

const STDIO_TEMPLATE = JSON.stringify(
  {
    type: "stdio",
    command: "",
    args: [],
    env: {},
  },
  null,
  2,
)

const HTTP_TEMPLATE = JSON.stringify(
  {
    type: "streamable-http",
    url: "",
    headers: {},
  },
  null,
  2,
)
