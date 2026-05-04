import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus, Trash2 } from "lucide-react"
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react"

import {
  createAgentDefinition,
  deleteAgentDefinition,
  disableAgentDefinition,
  enableAgentDefinition,
  getAgentDefinition,
  listAgents,
  listMcpServices,
  listMcpTools,
  listPromptSnippets,
  listSkills,
  listTools,
  updateAgentDefinition,
  type AgentDefinition,
  type AgentDefinitionUpdateBody,
  type McpServiceSummary,
  type McpToolBinding,
  type PromptSnippet,
  type SystemPromptSegment,
} from "@/features/studio/studioApi"
import { Badge } from "@/shared/components/Badge"
import {
  AdaptiveResourceLayout,
  DetailLayout,
  GroupedCompactResourceList,
  ResourceCard,
  ResourceGrid,
  ResourceManagementLayout,
  StatusText,
  countBy,
  filterOptionsFromCounts,
  matchesQuery,
} from "@/shared/components/ResourceManagement"

type ViewMode = { kind: "list" } | { kind: "detail"; agentId: string } | { kind: "create" } | { kind: "edit"; agentId: string }

type PromptDraft = {
  kind: "text" | "template"
  text: string
  template_id: string
}

type AgentFormState = {
  agent_id: string
  name: string
  description: string
  group: string
  system_prompt: PromptDraft[]
  tool_ids: string[]
  mcp_tools: McpToolBinding[]
  skill_ids: string[]
  available_sub_agent_ids: string[]
  builtin_background_agent: boolean
  disabled: boolean
}

export function AgentsPage() {
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ["agents"], queryFn: listAgents })
  const agents = data ?? []
  const [view, setView] = useState<ViewMode>({ kind: "list" })
  const [search, setSearch] = useState("")
  const [activeGroup, setActiveGroup] = useState<string | null>(null)
  const [activeState, setActiveState] = useState<string | null>(null)

  const groupOptions = useMemo(() => filterOptionsFromCounts(countBy(agents, (agent) => agent.group), agents.length), [agents])
  const stateOptions = useMemo(
    () => [
      { value: "__all", label: "全部状态", count: agents.length },
      { value: "enabled", label: "启用", count: agents.filter((agent) => !agent.disabled).length },
      { value: "disabled", label: "禁用", count: agents.filter((agent) => agent.disabled).length },
      { value: "builtin", label: "系统内置", count: agents.filter((agent) => agent.builtin_background_agent).length },
    ],
    [agents],
  )

  const filtered = useMemo(
    () =>
      agents.filter((agent) => {
        if (activeGroup && agent.group !== activeGroup) return false
        if (activeState === "enabled" && agent.disabled) return false
        if (activeState === "disabled" && !agent.disabled) return false
        if (activeState === "builtin" && !agent.builtin_background_agent) return false
        return matchesQuery(
          [
            agent.agent_id,
            agent.name,
            agent.description,
            agent.group,
            agent.disabled ? "禁用 disabled" : "启用 enabled",
            agent.builtin_background_agent ? "系统内置 builtin" : "",
            agent.tool_ids.join(" "),
            agent.skill_ids.join(" "),
            agent.available_sub_agent_ids.join(" "),
            agent.mcp_tools.map((item) => `${item.service_id} ${item.tool_ids.join(" ")}`).join(" "),
          ],
          search,
        )
      }),
    [activeGroup, activeState, agents, search],
  )

  const enableMut = useMutation({
    mutationFn: enableAgentDefinition,
    onSuccess: (agent) => {
      qc.invalidateQueries({ queryKey: ["agents"] })
      qc.invalidateQueries({ queryKey: ["agent", agent.agent_id] })
    },
  })
  const disableMut = useMutation({
    mutationFn: disableAgentDefinition,
    onSuccess: (agent) => {
      qc.invalidateQueries({ queryKey: ["agents"] })
      qc.invalidateQueries({ queryKey: ["agent", agent.agent_id] })
    },
  })
  const deleteMut = useMutation({
    mutationFn: deleteAgentDefinition,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["agents"] })
      setView({ kind: "list" })
    },
  })

  if (view.kind !== "list") {
    const selectedKey = view.kind === "detail" || view.kind === "edit" ? view.agentId : "__create"
    const compactItems = selectedKey !== "__create" && filtered.some((agent) => agent.agent_id === selectedKey) ? filtered : agents
    return (
      <AdaptiveResourceLayout
        list={
          <GroupedCompactResourceList
            items={compactItems}
            selectedKey={selectedKey}
            onSelect={(agent) => setView({ kind: "detail", agentId: agent.agent_id })}
            getKey={(agent) => agent.agent_id}
            getTitle={(agent) => agent.name ?? agent.agent_id}
            getGroup={(agent) => agent.group || "default"}
            onBack={() => setView({ kind: "list" })}
          />
        }
        detail={
          view.kind === "detail" ? (
            <AgentDetailStage
              agentId={view.agentId}
              onEdit={() => setView({ kind: "edit", agentId: view.agentId })}
              onToggle={(agent) => (agent.disabled ? enableMut.mutate(agent.agent_id) : disableMut.mutate(agent.agent_id))}
              onDelete={() => {
                if (confirm(`确认删除 Agent 定义「${view.agentId}」？`)) deleteMut.mutate(view.agentId)
              }}
            />
          ) : (
            <AgentEditor
              mode={view.kind === "create" ? "create" : "edit"}
              agentId={view.kind === "edit" ? view.agentId : undefined}
              agents={agents}
              onClose={() => (view.kind === "edit" ? setView({ kind: "detail", agentId: view.agentId }) : setView({ kind: "list" }))}
              onSaved={(agentId) => setView({ kind: "detail", agentId })}
            />
          )
        }
      />
    )
  }

  return (
    <ResourceManagementLayout
      count={agents.length}
      action={
        <button
          type="button"
          onClick={() => setView({ kind: "create" })}
          className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500"
        >
          <Plus size={13} />
          新建
        </button>
      }
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="搜索 Agent 名称 / ID / 描述 / 能力..."
      primaryFilters={groupOptions}
      activePrimary={activeGroup}
      onPrimaryChange={setActiveGroup}
      secondaryFilters={stateOptions}
      activeSecondary={activeState}
      onSecondaryChange={setActiveState}
    >
      <StatusText isLoading={isLoading} error={error} empty={!isLoading && !error && filtered.length === 0} />
      <ResourceGrid>
        {filtered.map((agent) => (
          <AgentCard
            key={agent.agent_id}
            agent={agent}
            onSelect={() => setView({ kind: "detail", agentId: agent.agent_id })}
            onToggle={() => (agent.disabled ? enableMut.mutate(agent.agent_id) : disableMut.mutate(agent.agent_id))}
          />
        ))}
      </ResourceGrid>
    </ResourceManagementLayout>
  )
}

function AgentCard({ agent, onSelect, onToggle }: { agent: AgentDefinition; onSelect: () => void; onToggle: () => void }) {
  return (
    <ResourceCard
      title={agent.name ?? agent.agent_id}
      identifier={agent.agent_id}
      description={agent.description}
      onClick={onSelect}
      actions={
        <button
          type="button"
          onClick={onToggle}
          className={[
            "rounded px-2 py-0.5 text-xs font-medium transition",
            agent.disabled ? "bg-slate-500/20 text-slate-400 hover:bg-slate-500/30" : "bg-green-500/20 text-green-400 hover:bg-green-500/30",
          ].join(" ")}
        >
          {agent.disabled ? "已禁用" : "已启用"}
        </button>
      }
      badges={
        <>
          <span>{agent.group}</span>
          <span>Prompt {agent.system_prompt.length}</span>
          <span>工具 {agent.tool_ids.length}</span>
          <span>MCP {agent.mcp_tools.length}</span>
          <span>Skill {agent.skill_ids.length}</span>
          <span>子Agent {agent.available_sub_agent_ids.length}</span>
          {agent.builtin_background_agent && <Badge tone="purple">系统内置</Badge>}
        </>
      }
    />
  )
}

function AgentDetailStage({
  agentId,
  onEdit,
  onToggle,
  onDelete,
}: {
  agentId: string
  onEdit: () => void
  onToggle: (agent: AgentDefinition) => void
  onDelete: () => void
}) {
  const { data, isLoading, error } = useQuery({ queryKey: ["agent", agentId], queryFn: () => getAgentDefinition(agentId) })

  return (
    <DetailLayout
      title={data?.name ?? agentId}
      identifier={agentId}
      titleMeta={data ? <AgentStatusBadges agent={data} /> : undefined}
      actions={
        <>
          {data && (
            <button type="button" onClick={() => onToggle(data)} className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-white/10 hover:text-white">
              {data.disabled ? "启用" : "禁用"}
            </button>
          )}
          <button type="button" onClick={onEdit} className="rounded px-2 py-1 text-xs text-slate-400 hover:bg-white/10 hover:text-white">
            编辑
          </button>
          <button type="button" onClick={onDelete} className="rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300">
            <Trash2 size={14} />
          </button>
        </>
      }
    >
      <StatusText isLoading={isLoading} error={error} empty={false} />
      {data && <AgentDetailContent agent={data} />}
    </DetailLayout>
  )
}

function AgentStatusBadges({ agent }: { agent: AgentDefinition }) {
  return (
    <>
      <Badge tone={agent.disabled ? "red" : "green"}>{agent.disabled ? "已禁用" : "已启用"}</Badge>
      {agent.builtin_background_agent && <Badge tone="purple">系统内置</Badge>}
      <span className="rounded-full border border-white/10 bg-white/[0.03] px-2 py-0.5 text-xs text-slate-400">{agent.group}</span>
    </>
  )
}

function AgentDetailContent({ agent }: { agent: AgentDefinition }) {
  return (
    <div className="space-y-5 pb-8">
      <div className="grid grid-cols-2 gap-3 rounded-lg border border-white/10 bg-white/[0.02] p-5 text-xs lg:grid-cols-6">
        <Metric label="Prompt" value={agent.system_prompt.length} />
        <Metric label="本地工具" value={agent.tool_ids.length} />
        <Metric label="MCP 服务" value={agent.mcp_tools.length} />
        <Metric label="MCP 工具" value={agent.mcp_tools.reduce((sum, item) => sum + item.tool_ids.length, 0)} />
        <Metric label="Skill" value={agent.skill_ids.length} />
        <Metric label="子 Agent" value={agent.available_sub_agent_ids.length} />
        {agent.description && (
          <div className="col-span-2 lg:col-span-6">
            <div className="text-slate-500">描述</div>
            <div className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{agent.description}</div>
          </div>
        )}
      </div>
      <PromptPreview segments={agent.system_prompt} />
      <IdSection title="本地工具" ids={agent.tool_ids} />
      <McpBindingPreview bindings={agent.mcp_tools} />
      <IdSection title="Skill" ids={agent.skill_ids} />
      <IdSection title="可用子 Agent" ids={agent.available_sub_agent_ids} />
    </div>
  )
}

function Metric({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div>
      <div className="text-slate-500">{label}</div>
      <div className="mt-1 text-sm font-medium text-slate-200">{value}</div>
    </div>
  )
}

function PromptPreview({ segments }: { segments: SystemPromptSegment[] }) {
  return (
    <Section title="系统提示词">
      {segments.length === 0 ? (
        <EmptyText />
      ) : (
        <div className="space-y-2">
          {segments.map((segment, index) => (
            <div key={index} className="rounded border border-white/10 bg-black/20 p-3">
              <div className="mb-2 text-[11px] font-medium text-slate-500">{segment.template_id ? "Template" : "Text"}</div>
              <div className="whitespace-pre-wrap break-words font-mono text-xs leading-relaxed text-slate-300">{segment.template_id ?? segment.text}</div>
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}

function McpBindingPreview({ bindings }: { bindings: McpToolBinding[] }) {
  return (
    <Section title="MCP 工具权限">
      {bindings.length === 0 ? (
        <EmptyText />
      ) : (
        <div className="space-y-2">
          {bindings.map((binding) => (
            <div key={binding.service_id} className="rounded border border-white/10 bg-white/[0.02] p-3">
              <div className="mb-2 font-mono text-xs font-medium text-slate-300">{binding.service_id}</div>
              <ChipList values={binding.tool_ids} />
            </div>
          ))}
        </div>
      )}
    </Section>
  )
}

function IdSection({ title, ids }: { title: string; ids: string[] }) {
  return (
    <Section title={title}>
      {ids.length === 0 ? <EmptyText /> : <ChipList values={ids} />}
    </Section>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-white/10 bg-white/[0.02] p-4">
      <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</h3>
      {children}
    </section>
  )
}

function ChipList({ values }: { values: string[] }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {values.map((value) => (
        <span key={value} className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 font-mono text-xs text-slate-300">
          {value}
        </span>
      ))}
    </div>
  )
}

function EmptyText() {
  return <div className="text-xs text-slate-600">未配置</div>
}

function AgentEditor({
  mode,
  agentId,
  agents,
  onClose,
  onSaved,
}: {
  mode: "create" | "edit"
  agentId?: string
  agents: AgentDefinition[]
  onClose: () => void
  onSaved: (agentId: string) => void
}) {
  const qc = useQueryClient()
  const isCreate = mode === "create"
  const { data: existing, isLoading } = useQuery({
    queryKey: ["agent", agentId],
    queryFn: () => getAgentDefinition(agentId!),
    enabled: mode === "edit" && !!agentId,
  })
  const { data: tools = [] } = useQuery({ queryKey: ["tools"], queryFn: listTools })
  const { data: mcpServices = [] } = useQuery({ queryKey: ["mcp"], queryFn: listMcpServices })
  const { data: skills = [] } = useQuery({ queryKey: ["skills"], queryFn: listSkills })
  const { data: promptSnippets = [] } = useQuery({ queryKey: ["prompts"], queryFn: listPromptSnippets })
  const [form, setForm] = useState<AgentFormState>(() => emptyAgentForm())
  const [errMsg, setErrMsg] = useState("")

  useEffect(() => {
    if (mode === "edit" && existing) setForm(agentToForm(existing))
    if (mode === "create") setForm(emptyAgentForm())
  }, [existing, mode])

  const createMut = useMutation({
    mutationFn: createAgentDefinition,
    onSuccess: (agent) => {
      qc.invalidateQueries({ queryKey: ["agents"] })
      onSaved(agent.agent_id)
    },
    onError: (error: Error) => setErrMsg(error.message || "创建失败"),
  })
  const updateMut = useMutation({
    mutationFn: (body: AgentDefinitionUpdateBody) => updateAgentDefinition(agentId!, body),
    onSuccess: (agent) => {
      qc.invalidateQueries({ queryKey: ["agents"] })
      qc.invalidateQueries({ queryKey: ["agent", agent.agent_id] })
      onSaved(agent.agent_id)
    },
    onError: (error: Error) => setErrMsg(error.message || "保存失败"),
  })

  function patch(next: Partial<AgentFormState>) {
    setForm((current) => ({ ...current, ...next }))
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    setErrMsg("")
    if (isCreate && !form.agent_id.trim()) {
      setErrMsg("Agent ID 不能为空")
      return
    }
    const normalized = normalizeAgentForm(form)
    if (isCreate) {
      createMut.mutate({ agent_id: normalized.agent_id, ...agentPayloadFromForm(normalized) })
      return
    }
    updateMut.mutate(agentPayloadFromForm(normalized))
  }

  const saving = createMut.isPending || updateMut.isPending

  return (
    <form onSubmit={handleSubmit} className="flex min-h-full flex-col px-6 py-5">
      <div className="mb-5 flex items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-100">{isCreate ? "新建 Agent 定义" : "编辑 Agent 定义"}</h2>
          {!isCreate && agentId && <div className="mt-1 font-mono text-xs text-slate-500">{agentId}</div>}
        </div>
        <div className="flex items-center gap-2">
          {errMsg && <span className="max-w-96 truncate text-xs text-red-400">{errMsg}</span>}
          <button type="button" onClick={onClose} className="rounded px-3 py-1.5 text-xs text-slate-400 hover:bg-white/10 hover:text-white">
            取消
          </button>
          <button type="submit" disabled={saving || isLoading} className="rounded bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-50">
            {saving ? "保存中" : "保存"}
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-auto pb-8">
        <EditorSection title="基础信息">
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {isCreate && (
              <FormField label="Agent ID">
                <input value={form.agent_id} onChange={(event) => patch({ agent_id: event.target.value })} placeholder="research_assistant" className={inputClassName("font-mono")} />
              </FormField>
            )}
            <FormField label="名称">
              <input value={form.name} onChange={(event) => patch({ name: event.target.value })} placeholder="展示名称" className={inputClassName()} />
            </FormField>
            <FormField label="分组">
              <input value={form.group} onChange={(event) => patch({ group: event.target.value })} placeholder="default" className={inputClassName()} />
            </FormField>
            <div className="flex items-end gap-4">
              <Toggle checked={form.disabled} label="禁用" onChange={(checked) => patch({ disabled: checked })} />
              <Toggle checked={form.builtin_background_agent} label="系统内置后台 Agent" onChange={(checked) => patch({ builtin_background_agent: checked })} />
            </div>
            <div className="lg:col-span-2">
              <FormField label="描述">
                <textarea value={form.description} onChange={(event) => patch({ description: event.target.value })} rows={3} placeholder="说明这个 Agent 的用途" className={textareaClassName()} />
              </FormField>
            </div>
          </div>
        </EditorSection>

        <EditorSection title="系统提示词">
          <PromptSegmentsEditor value={form.system_prompt} snippets={promptSnippets} onChange={(system_prompt) => patch({ system_prompt })} />
        </EditorSection>

        <EditorSection title="本地工具">
          <SelectionGrid
            items={tools}
            selectedIds={form.tool_ids}
            getId={(tool) => tool.tool_name}
            getTitle={(tool) => tool.tool_name}
            getMeta={(tool) => `${tool.group} · ${tool.category}${tool.always_enabled ? " · always" : ""}`}
            onChange={(tool_ids) => patch({ tool_ids })}
          />
        </EditorSection>

        <EditorSection title="MCP 工具权限">
          <McpBindingsEditor bindings={form.mcp_tools} services={mcpServices} onChange={(mcp_tools) => patch({ mcp_tools })} />
        </EditorSection>

        <EditorSection title="Skill">
          <SelectionGrid
            items={skills}
            selectedIds={form.skill_ids}
            getId={(skill) => skill.skill_id}
            getTitle={(skill) => skill.metadata?.["display-name"] || skill.name}
            getMeta={(skill) => `${skill.skill_id} · ${skill.group || "default"}`}
            onChange={(skill_ids) => patch({ skill_ids })}
          />
        </EditorSection>

        <EditorSection title="可用子 Agent">
          <SelectionGrid
            items={agents.filter((agent) => agent.agent_id !== form.agent_id)}
            selectedIds={form.available_sub_agent_ids}
            getId={(agent) => agent.agent_id}
            getTitle={(agent) => agent.name ?? agent.agent_id}
            getMeta={(agent) => `${agent.agent_id} · ${agent.group}${agent.disabled ? " · disabled" : ""}`}
            onChange={(available_sub_agent_ids) => patch({ available_sub_agent_ids })}
          />
        </EditorSection>
      </div>
    </form>
  )
}

function PromptSegmentsEditor({ value, snippets, onChange }: { value: PromptDraft[]; snippets: PromptSnippet[]; onChange: (value: PromptDraft[]) => void }) {
  function update(index: number, next: PromptDraft) {
    onChange(value.map((item, itemIndex) => (itemIndex === index ? next : item)))
  }

  return (
    <div className="space-y-3">
      {value.length === 0 && <EmptyText />}
      {value.map((segment, index) => (
        <div key={index} className="rounded border border-white/10 bg-black/20 p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <select
              value={segment.kind}
              onChange={(event) => update(index, { kind: event.target.value as PromptDraft["kind"], text: segment.text, template_id: segment.template_id })}
              className={selectClassName()}
            >
              <option value="text">文本</option>
              <option value="template">模板引用</option>
            </select>
            <button type="button" onClick={() => onChange(value.filter((_, itemIndex) => itemIndex !== index))} className="rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300">
              删除
            </button>
          </div>
          {segment.kind === "template" ? (
            <select value={segment.template_id} onChange={(event) => update(index, { ...segment, template_id: event.target.value })} className={selectClassName("w-full font-mono")}>
              <option value="">选择提示词模板</option>
              {snippets.map((snippet) => (
                <option key={snippet.name} value={snippet.name}>
                  {snippet.name}
                </option>
              ))}
            </select>
          ) : (
            <textarea value={segment.text} onChange={(event) => update(index, { ...segment, text: event.target.value })} rows={6} placeholder="系统提示词文本" className={textareaClassName("font-mono text-xs leading-relaxed")} />
          )}
        </div>
      ))}
      <div className="flex gap-2">
        <button type="button" onClick={() => onChange([...value, { kind: "text", text: "", template_id: "" }])} className="rounded bg-white/5 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/10">
          添加文本
        </button>
        <button type="button" onClick={() => onChange([...value, { kind: "template", text: "", template_id: "" }])} className="rounded bg-white/5 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/10">
          添加模板引用
        </button>
      </div>
    </div>
  )
}

function SelectionGrid<TItem>({
  items,
  selectedIds,
  getId,
  getTitle,
  getMeta,
  onChange,
}: {
  items: TItem[]
  selectedIds: string[]
  getId: (item: TItem) => string
  getTitle: (item: TItem) => ReactNode
  getMeta: (item: TItem) => ReactNode
  onChange: (ids: string[]) => void
}) {
  const selected = new Set(selectedIds)
  if (items.length === 0) return <EmptyText />
  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => {
        const id = getId(item)
        const active = selected.has(id)
        return (
          <button
            key={id}
            type="button"
            onClick={() => onChange(toggleId(selectedIds, id))}
            className={[
              "rounded border px-3 py-2 text-left transition",
              active ? "border-blue-400/40 bg-blue-500/10" : "border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]",
            ].join(" ")}
          >
            <div className="flex items-center gap-2">
              <span className={["flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border", active ? "border-blue-400 bg-blue-500" : "border-white/20"].join(" ")}>{active && <span className="h-1.5 w-1.5 rounded-full bg-white" />}</span>
              <span className="min-w-0 truncate text-xs font-medium text-slate-200">{getTitle(item)}</span>
            </div>
            <div className="mt-1 truncate pl-5 text-[11px] text-slate-500">{getMeta(item)}</div>
          </button>
        )
      })}
    </div>
  )
}

function McpBindingsEditor({ bindings, services, onChange }: { bindings: McpToolBinding[]; services: McpServiceSummary[]; onChange: (bindings: McpToolBinding[]) => void }) {
  const availableServices = services.filter((service) => !bindings.some((binding) => binding.service_id === service.service_id))
  const [serviceToAdd, setServiceToAdd] = useState("")

  function update(serviceId: string, toolIds: string[]) {
    onChange(bindings.map((binding) => (binding.service_id === serviceId ? { ...binding, tool_ids: uniqueStrings(toolIds) } : binding)))
  }

  function addService() {
    if (!serviceToAdd) return
    onChange([...bindings, { service_id: serviceToAdd, tool_ids: [] }])
    setServiceToAdd("")
  }

  return (
    <div className="space-y-3">
      {bindings.length === 0 && <EmptyText />}
      {bindings.map((binding) => {
        const service = services.find((item) => item.service_id === binding.service_id)
        return (
          <div key={binding.service_id} className="rounded border border-white/10 bg-black/20 p-3">
            <div className="mb-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-mono text-xs font-medium text-slate-200">{binding.service_id}</div>
                {service && <div className="mt-0.5 text-[11px] text-slate-500">{service.name} · {service.connected ? "已连接" : "未连接"}</div>}
              </div>
              <button type="button" onClick={() => onChange(bindings.filter((item) => item.service_id !== binding.service_id))} className="rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300">
                移除
              </button>
            </div>
            <McpToolPermissionEditor binding={binding} service={service} onChange={(toolIds) => update(binding.service_id, toolIds)} />
          </div>
        )
      })}
      <div className="flex flex-wrap gap-2">
        <select value={serviceToAdd} onChange={(event) => setServiceToAdd(event.target.value)} className={selectClassName("min-w-64")}>
          <option value="">选择 MCP 服务</option>
          {availableServices.map((service) => (
            <option key={service.service_id} value={service.service_id}>
              {service.name} ({service.service_id})
            </option>
          ))}
        </select>
        <button type="button" onClick={addService} disabled={!serviceToAdd} className="rounded bg-white/5 px-2.5 py-1 text-xs text-slate-300 hover:bg-white/10 disabled:opacity-40">
          添加服务
        </button>
      </div>
    </div>
  )
}

function McpToolPermissionEditor({ binding, service, onChange }: { binding: McpToolBinding; service?: McpServiceSummary; onChange: (toolIds: string[]) => void }) {
  const toolsQuery = useQuery({
    queryKey: ["mcp-tools", binding.service_id],
    queryFn: () => listMcpTools(binding.service_id),
    enabled: Boolean(service?.connected),
    retry: false,
  })
  const tools = toolsQuery.data ?? []

  if (!service?.connected || toolsQuery.isError || tools.length === 0) {
    return <ManualToolIdsField value={binding.tool_ids} onChange={onChange} />
  }

  return (
    <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
      {tools.map((tool) => {
        const active = binding.tool_ids.includes(tool.name)
        return (
          <button
            key={tool.name}
            type="button"
            onClick={() => onChange(toggleId(binding.tool_ids, tool.name))}
            className={[
              "rounded border px-2.5 py-1.5 text-left transition",
              active ? "border-blue-400/40 bg-blue-500/10" : "border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]",
            ].join(" ")}
          >
            <div className="truncate font-mono text-xs text-slate-200">{tool.name}</div>
            {tool.description && <div className="mt-0.5 line-clamp-2 text-[11px] text-slate-500">{tool.description}</div>}
          </button>
        )
      })}
    </div>
  )
}

function ManualToolIdsField({ value, onChange }: { value: string[]; onChange: (value: string[]) => void }) {
  const [text, setText] = useState(value.join(", "))

  useEffect(() => {
    setText(value.join(", "))
  }, [value])

  return (
    <FormField label="Tool IDs">
      <input
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          onChange(parseIdList(event.target.value))
        }}
        placeholder="tool_a, tool_b"
        className={inputClassName("font-mono")}
      />
    </FormField>
  )
}

function EditorSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-lg border border-white/10 bg-white/[0.02] p-4">
      <h3 className="mb-4 text-xs font-semibold uppercase tracking-wider text-slate-500">{title}</h3>
      {children}
    </section>
  )
}

function FormField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-slate-500">{label}</label>
      {children}
    </div>
  )
}

function Toggle({ checked, label, onChange }: { checked: boolean; label: string; onChange: (checked: boolean) => void }) {
  return (
    <label className="inline-flex items-center gap-2 text-xs text-slate-400">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="h-3.5 w-3.5 accent-blue-500" />
      {label}
    </label>
  )
}

function emptyAgentForm(): AgentFormState {
  return {
    agent_id: "",
    name: "",
    description: "",
    group: "default",
    system_prompt: [],
    tool_ids: [],
    mcp_tools: [],
    skill_ids: [],
    available_sub_agent_ids: [],
    builtin_background_agent: false,
    disabled: false,
  }
}

function agentToForm(agent: AgentDefinition): AgentFormState {
  return {
    agent_id: agent.agent_id,
    name: agent.name ?? "",
    description: agent.description ?? "",
    group: agent.group || "default",
    system_prompt: agent.system_prompt.map((segment) => ({
      kind: segment.template_id ? "template" : "text",
      text: segment.text ?? "",
      template_id: segment.template_id ?? "",
    })),
    tool_ids: agent.tool_ids,
    mcp_tools: agent.mcp_tools,
    skill_ids: agent.skill_ids,
    available_sub_agent_ids: agent.available_sub_agent_ids,
    builtin_background_agent: agent.builtin_background_agent,
    disabled: agent.disabled,
  }
}

function normalizeAgentForm(form: AgentFormState): AgentFormState {
  return {
    ...form,
    agent_id: form.agent_id.trim(),
    name: form.name.trim(),
    description: form.description.trim(),
    group: form.group.trim() || "default",
    tool_ids: uniqueStrings(form.tool_ids),
    mcp_tools: form.mcp_tools
      .map((binding) => ({ service_id: binding.service_id.trim(), tool_ids: uniqueStrings(binding.tool_ids) }))
      .filter((binding) => binding.service_id && binding.tool_ids.length > 0),
    skill_ids: uniqueStrings(form.skill_ids),
    available_sub_agent_ids: uniqueStrings(form.available_sub_agent_ids).filter((id) => id !== form.agent_id.trim()),
  }
}

function agentPayloadFromForm(form: AgentFormState): AgentDefinitionUpdateBody {
  return {
    name: form.name || null,
    description: form.description || null,
    group: form.group || "default",
    system_prompt: normalizePromptSegments(form.system_prompt),
    tool_ids: form.tool_ids,
    mcp_tools: form.mcp_tools,
    skill_ids: form.skill_ids,
    available_sub_agent_ids: form.available_sub_agent_ids,
    builtin_background_agent: form.builtin_background_agent,
    disabled: form.disabled,
  }
}

function normalizePromptSegments(segments: PromptDraft[]): SystemPromptSegment[] {
  const normalized: SystemPromptSegment[] = []
  for (const segment of segments) {
    if (segment.kind === "template") {
      const templateId = segment.template_id.trim()
      if (templateId) normalized.push({ template_id: templateId })
      continue
    }
    const text = segment.text.trim()
    if (text) normalized.push({ text })
  }
  return normalized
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

function textareaClassName(extra = "") {
  return `w-full resize-y rounded border border-white/10 bg-white/5 px-3 py-2 text-sm leading-relaxed text-slate-100 outline-none placeholder:text-slate-600 focus:border-blue-500 ${extra}`
}

function selectClassName(extra = "") {
  return `rounded border border-white/10 bg-[#17191b] px-2 py-1.5 text-xs text-slate-100 outline-none focus:border-blue-500 ${extra}`
}
