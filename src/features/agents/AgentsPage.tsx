import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus, Trash2 } from "lucide-react"
import { useEffect, useMemo, useState, type DragEvent, type FormEvent, type ReactNode } from "react"

import {
  createPromptSnippet,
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
  type SkillInfo,
  type SystemPromptSegment,
  type ToolSummary,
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

type EditorPanelId = "basic" | "prompt" | "tools" | "mcp" | "skills" | "subAgents"

type EditorPanelDefinition = {
  id: EditorPanelId
  label: string
  value: string
}

type AgentFormPatch = (next: Partial<AgentFormState>) => void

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

  if (view.kind === "create" || view.kind === "edit") {
    return (
      <AgentEditor
        mode={view.kind === "create" ? "create" : "edit"}
        agentId={view.kind === "edit" ? view.agentId : undefined}
        agents={agents}
        onClose={() => (view.kind === "edit" ? setView({ kind: "detail", agentId: view.agentId }) : setView({ kind: "list" }))}
        onSaved={(agentId) => setView({ kind: "detail", agentId })}
      />
    )
  }

  if (view.kind === "detail") {
    const selectedKey = view.agentId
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
          <AgentDetailStage
            agentId={view.agentId}
            onEdit={() => setView({ kind: "edit", agentId: view.agentId })}
            onToggle={(agent) => (agent.disabled ? enableMut.mutate(agent.agent_id) : disableMut.mutate(agent.agent_id))}
            onDelete={() => {
              if (confirm(`确认删除 Agent 定义「${view.agentId}」？`)) deleteMut.mutate(view.agentId)
            }}
          />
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
  const [activePanel, setActivePanel] = useState<EditorPanelId>("basic")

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
  const availableSubAgents = useMemo(() => agents.filter((agent) => agent.agent_id !== form.agent_id), [agents, form.agent_id])
  const panels = useMemo<EditorPanelDefinition[]>(
    () => [
      { id: "basic", label: "基础", value: form.group || "default" },
      { id: "prompt", label: "提示词", value: String(form.system_prompt.length) },
      { id: "tools", label: "本地工具", value: `${form.tool_ids.length}/${tools.length}` },
      { id: "mcp", label: "MCP", value: String(form.mcp_tools.reduce((sum, binding) => sum + binding.tool_ids.length, 0)) },
      { id: "skills", label: "Skill", value: `${form.skill_ids.length}/${skills.length}` },
      { id: "subAgents", label: "子 Agent", value: `${form.available_sub_agent_ids.length}/${availableSubAgents.length}` },
    ],
    [availableSubAgents.length, form.available_sub_agent_ids.length, form.group, form.mcp_tools, form.skill_ids.length, form.system_prompt.length, form.tool_ids.length, skills.length, tools.length],
  )
  const activePanelInfo = panels.find((panel) => panel.id === activePanel) ?? panels[0]

  return (
    <form onSubmit={handleSubmit} className="flex h-full min-h-0 flex-col bg-[#101112]">
      <div className="flex shrink-0 items-center justify-between gap-4 px-5 py-4">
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
      <div className="min-h-0 flex-1 border-t border-white/10">
        <div className="grid h-full min-h-0 grid-cols-[12rem_minmax(0,1fr)_20rem]">
          <AgentEditorSidebar panels={panels} activePanel={activePanel} onSelect={setActivePanel} />
          <main className="min-w-0 overflow-auto border-x border-white/10 px-5 py-4">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">{activePanelInfo.label}</h3>
              </div>
            </div>
            <AgentEditorMainPanel
              activePanel={activePanel}
              isCreate={isCreate}
              form={form}
              patch={patch}
              promptSnippets={promptSnippets}
              tools={tools}
              mcpServices={mcpServices}
              skills={skills}
              availableSubAgents={availableSubAgents}
            />
          </main>
          <AgentEditorResourcePanel
            activePanel={activePanel}
            form={form}
            patch={patch}
            promptSnippets={promptSnippets}
            tools={tools}
            mcpServices={mcpServices}
            skills={skills}
            availableSubAgents={availableSubAgents}
          />
        </div>
      </div>
    </form>
  )
}

function AgentEditorSidebar({
  panels,
  activePanel,
  onSelect,
}: {
  panels: EditorPanelDefinition[]
  activePanel: EditorPanelId
  onSelect: (panelId: EditorPanelId) => void
}) {
  return (
    <aside className="min-h-0 overflow-auto bg-[#0f1011] p-3">
      <div className="mb-3 px-2 text-xs font-medium text-slate-500">配置域</div>
      <div className="space-y-1">
        {panels.map((panel) => {
          const active = panel.id === activePanel
          return (
            <button
              key={panel.id}
              type="button"
              onClick={() => onSelect(panel.id)}
              className={[
                "flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-xs transition",
                active ? "bg-blue-500/12 text-slate-100" : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200",
              ].join(" ")}
            >
              <span className="truncate">{panel.label}</span>
              <span className="shrink-0 rounded bg-white/[0.06] px-1.5 py-0.5 font-mono text-[10px] text-slate-500">{panel.value}</span>
            </button>
          )
        })}
      </div>
    </aside>
  )
}

function AgentEditorMainPanel({
  activePanel,
  isCreate,
  form,
  patch,
  promptSnippets,
  tools,
  mcpServices,
  skills,
  availableSubAgents,
}: {
  activePanel: EditorPanelId
  isCreate: boolean
  form: AgentFormState
  patch: AgentFormPatch
  promptSnippets: PromptSnippet[]
  tools: ToolSummary[]
  mcpServices: McpServiceSummary[]
  skills: SkillInfo[]
  availableSubAgents: AgentDefinition[]
}) {
  if (activePanel === "basic") return <BasicInfoEditor isCreate={isCreate} form={form} patch={patch} />
  if (activePanel === "prompt") return <PromptSegmentsEditor value={form.system_prompt} snippets={promptSnippets} onChange={(system_prompt) => patch({ system_prompt })} />
  if (activePanel === "tools") {
    return (
      <SelectedResourceList
        emptyText="未授权本地工具"
        ids={form.tool_ids}
        items={tools}
        getId={(tool) => tool.tool_name}
        getTitle={(tool) => tool.tool_name}
        getMeta={(tool) => `${tool.group} · ${tool.category}${tool.always_enabled ? " · always" : ""}`}
        getDescription={(tool) => tool.description}
        onRemove={(toolId) => patch({ tool_ids: form.tool_ids.filter((id) => id !== toolId) })}
      />
    )
  }
  if (activePanel === "mcp") return <McpBindingsEditor bindings={form.mcp_tools} services={mcpServices} onChange={(mcp_tools) => patch({ mcp_tools })} />
  if (activePanel === "skills") {
    return (
      <SelectedResourceList
        emptyText="未选择 Skill"
        ids={form.skill_ids}
        items={skills}
        getId={(skill) => skill.skill_id}
        getTitle={getSkillDisplayName}
        getMeta={(skill) => `${skill.skill_id} · ${skill.group || "default"}`}
        getDescription={(skill) => skill.description}
        onRemove={(skillId) => patch({ skill_ids: form.skill_ids.filter((id) => id !== skillId) })}
      />
    )
  }
  return (
    <SelectedResourceList
      emptyText="未配置可用子 Agent"
      ids={form.available_sub_agent_ids}
      items={availableSubAgents}
      getId={(agent) => agent.agent_id}
      getTitle={(agent) => agent.name ?? agent.agent_id}
      getMeta={(agent) => `${agent.agent_id} · ${agent.group}${agent.disabled ? " · disabled" : ""}`}
      getDescription={(agent) => agent.description ?? ""}
      onRemove={(agentId) => patch({ available_sub_agent_ids: form.available_sub_agent_ids.filter((id) => id !== agentId) })}
    />
  )
}

function BasicInfoEditor({ isCreate, form, patch }: { isCreate: boolean; form: AgentFormState; patch: AgentFormPatch }) {
  return (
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
      </div>
      <div className="lg:col-span-2">
        <FormField label="描述">
          <textarea value={form.description} onChange={(event) => patch({ description: event.target.value })} rows={5} placeholder="说明这个 Agent 的用途" className={textareaClassName()} />
        </FormField>
      </div>
    </div>
  )
}

function AgentEditorResourcePanel({
  activePanel,
  form,
  patch,
  promptSnippets,
  tools,
  mcpServices,
  skills,
  availableSubAgents,
}: {
  activePanel: EditorPanelId
  form: AgentFormState
  patch: AgentFormPatch
  promptSnippets: PromptSnippet[]
  tools: ToolSummary[]
  mcpServices: McpServiceSummary[]
  skills: SkillInfo[]
  availableSubAgents: AgentDefinition[]
}) {
  if (activePanel === "basic") return <BasicResourcePanel form={form} />
  if (activePanel === "prompt") {
    return (
      <PromptTemplateLibrary
        snippets={promptSnippets}
        referencedTemplateIds={form.system_prompt.map((segment) => segment.template_id).filter(Boolean)}
        onInsert={(templateId) => patch({ system_prompt: [...form.system_prompt, { kind: "template", text: "", template_id: templateId }] })}
      />
    )
  }
  if (activePanel === "tools") {
    return (
      <ResourceLibraryList
        title="本地工具库"
        items={tools}
        selectedIds={form.tool_ids}
        getId={(tool) => tool.tool_name}
        getTitle={(tool) => tool.tool_name}
        getMeta={(tool) => `${tool.group} · ${tool.category}`}
        getDescription={(tool) => tool.description}
        onToggle={(toolId) => patch({ tool_ids: toggleId(form.tool_ids, toolId) })}
      />
    )
  }
  if (activePanel === "mcp") {
    return (
      <ResourceLibraryList
        title="MCP 服务"
        items={mcpServices}
        selectedIds={form.mcp_tools.map((binding) => binding.service_id)}
        getId={(service) => service.service_id}
        getTitle={(service) => service.name}
        getMeta={(service) => `${service.service_id} · ${service.connected ? "已连接" : "未连接"}`}
        getDescription={(service) => service.description ?? ""}
        onToggle={(serviceId) =>
          patch({
            mcp_tools: form.mcp_tools.some((binding) => binding.service_id === serviceId)
              ? form.mcp_tools.filter((binding) => binding.service_id !== serviceId)
              : [...form.mcp_tools, { service_id: serviceId, tool_ids: [] }],
          })
        }
      />
    )
  }
  if (activePanel === "skills") {
    return (
      <ResourceLibraryList
        title="Skill 库"
        items={skills}
        selectedIds={form.skill_ids}
        getId={(skill) => skill.skill_id}
        getTitle={getSkillDisplayName}
        getMeta={(skill) => `${skill.skill_id} · ${skill.group || "default"}`}
        getDescription={(skill) => skill.description}
        onToggle={(skillId) => patch({ skill_ids: toggleId(form.skill_ids, skillId) })}
      />
    )
  }
  return (
    <ResourceLibraryList
      title="Agent 定义"
      items={availableSubAgents}
      selectedIds={form.available_sub_agent_ids}
      getId={(agent) => agent.agent_id}
      getTitle={(agent) => agent.name ?? agent.agent_id}
      getMeta={(agent) => `${agent.agent_id} · ${agent.group}${agent.disabled ? " · disabled" : ""}`}
      getDescription={(agent) => agent.description ?? ""}
      onToggle={(agentId) => patch({ available_sub_agent_ids: toggleId(form.available_sub_agent_ids, agentId) })}
    />
  )
}

function BasicResourcePanel({ form }: { form: AgentFormState }) {
  return (
    <ResourcePanelShell title="当前定义">
      <div className="space-y-3">
        <ResourceSummaryRow label="Agent ID" value={form.agent_id || "未填写"} />
        <ResourceSummaryRow label="名称" value={form.name || "未填写"} />
        <ResourceSummaryRow label="分组" value={form.group || "default"} />
        <ResourceSummaryRow label="状态" value={form.disabled ? "禁用" : "启用"} />
      </div>
    </ResourcePanelShell>
  )
}

function PromptTemplateLibrary({
  snippets,
  referencedTemplateIds,
  onInsert,
}: {
  snippets: PromptSnippet[]
  referencedTemplateIds: string[]
  onInsert: (templateId: string) => void
}) {
  const [query, setQuery] = useState("")
  const referenced = new Set(referencedTemplateIds)
  const filtered = useMemo(() => snippets.filter((snippet) => matchesQuery([snippet.name, snippet.category, snippet.text], query)), [query, snippets])

  return (
    <ResourcePanelShell title="提示词模板">
      <ResourceSearch value={query} onChange={setQuery} />
      <div className="mt-3 space-y-2">
        {filtered.length === 0 && <EmptyText />}
        {filtered.map((snippet) => (
          <button
            key={snippet.name}
            type="button"
            onClick={() => onInsert(snippet.name)}
            className="w-full rounded border border-white/10 bg-white/[0.02] p-3 text-left transition hover:border-white/20 hover:bg-white/[0.05]"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="min-w-0 truncate font-mono text-xs text-slate-200">{snippet.name}</span>
              <span className="shrink-0 text-[10px] text-slate-600">{referenced.has(snippet.name) ? "已引用" : "插入"}</span>
            </div>
            <div className="mt-1 truncate text-[11px] text-slate-500">{snippet.category}</div>
            <div className="mt-2 line-clamp-3 text-[11px] leading-relaxed text-slate-500">{snippet.text}</div>
          </button>
        ))}
      </div>
    </ResourcePanelShell>
  )
}

function ResourceLibraryList<TItem>({
  title,
  items,
  selectedIds,
  getId,
  getTitle,
  getMeta,
  getDescription,
  onToggle,
}: {
  title: string
  items: TItem[]
  selectedIds: string[]
  getId: (item: TItem) => string
  getTitle: (item: TItem) => ReactNode
  getMeta: (item: TItem) => ReactNode
  getDescription: (item: TItem) => string
  onToggle: (id: string) => void
}) {
  const [query, setQuery] = useState("")
  const selected = new Set(selectedIds)
  const filtered = useMemo(() => items.filter((item) => matchesQuery([getId(item), getTitle(item), getMeta(item), getDescription(item)], query)), [getDescription, getId, getMeta, getTitle, items, query])

  return (
    <ResourcePanelShell title={title}>
      <ResourceSearch value={query} onChange={setQuery} />
      <div className="mt-3 space-y-2">
        {filtered.length === 0 && <EmptyText />}
        {filtered.map((item) => {
          const id = getId(item)
          const active = selected.has(id)
          return (
            <button
              key={id}
              type="button"
              onClick={() => onToggle(id)}
              className={[
                "w-full rounded border p-3 text-left transition",
                active ? "border-blue-400/40 bg-blue-500/10" : "border-white/10 bg-white/[0.02] hover:border-white/20 hover:bg-white/[0.05]",
              ].join(" ")}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="min-w-0 truncate text-xs font-medium text-slate-200">{getTitle(item)}</span>
                <span className="shrink-0 text-[10px] text-slate-600">{active ? "已选" : "添加"}</span>
              </div>
              <div className="mt-1 truncate text-[11px] text-slate-500">{getMeta(item)}</div>
              {getDescription(item) && <div className="mt-2 line-clamp-3 text-[11px] leading-relaxed text-slate-500">{getDescription(item)}</div>}
            </button>
          )
        })}
      </div>
    </ResourcePanelShell>
  )
}

function SelectedResourceList<TItem>({
  emptyText,
  ids,
  items,
  getId,
  getTitle,
  getMeta,
  getDescription,
  onRemove,
}: {
  emptyText: string
  ids: string[]
  items: TItem[]
  getId: (item: TItem) => string
  getTitle: (item: TItem) => ReactNode
  getMeta: (item: TItem) => ReactNode
  getDescription: (item: TItem) => string
  onRemove: (id: string) => void
}) {
  const itemMap = useMemo(() => new Map(items.map((item) => [getId(item), item])), [getId, items])
  if (ids.length === 0) return <EmptyText />

  return (
    <div className="space-y-2">
      {ids.map((id) => {
        const item = itemMap.get(id)
        return (
          <div key={id} className="rounded border border-white/10 bg-white/[0.02] p-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="truncate text-xs font-medium text-slate-200">{item ? getTitle(item) : id}</div>
                <div className="mt-1 truncate text-[11px] text-slate-500">{item ? getMeta(item) : "未在资源库中找到"}</div>
              </div>
              <button type="button" onClick={() => onRemove(id)} className="shrink-0 rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300">
                移除
              </button>
            </div>
            {item && getDescription(item) && <div className="mt-2 line-clamp-3 text-[11px] leading-relaxed text-slate-500">{getDescription(item)}</div>}
          </div>
        )
      })}
      {ids.length === 0 && <div className="text-xs text-slate-600">{emptyText}</div>}
    </div>
  )
}

function ResourcePanelShell({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="min-w-0 overflow-auto bg-[#0f1011] px-3 py-4">
      <div className="mb-3 px-1 text-xs font-medium text-slate-500">{title}</div>
      {children}
    </aside>
  )
}

function ResourceSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <input value={value} onChange={(event) => onChange(event.target.value)} placeholder="搜索..." className={inputClassName("h-8 text-xs")} />
}

function ResourceSummaryRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded border border-white/10 bg-white/[0.02] px-3 py-2">
      <div className="text-[11px] text-slate-600">{label}</div>
      <div className="mt-1 truncate text-xs text-slate-300">{value}</div>
    </div>
  )
}

function getSkillDisplayName(skill: SkillInfo) {
  return skill.metadata?.["display-name"] || skill.name
}

function PromptSegmentsEditor({ value, snippets, onChange }: { value: PromptDraft[]; snippets: PromptSnippet[]; onChange: (value: PromptDraft[]) => void }) {
  const qc = useQueryClient()
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null)
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null)
  const [collapsedIndexes, setCollapsedIndexes] = useState<Set<number>>(() => new Set())
  const [savingIndex, setSavingIndex] = useState<number | null>(null)
  const [saveError, setSaveError] = useState("")

  function update(index: number, next: PromptDraft) {
    onChange(value.map((item, itemIndex) => (itemIndex === index ? next : item)))
  }

  function remove(index: number) {
    onChange(value.filter((_, itemIndex) => itemIndex !== index))
    setCollapsedIndexes((current) => {
      const next = new Set<number>()
      current.forEach((itemIndex) => {
        if (itemIndex < index) next.add(itemIndex)
        if (itemIndex > index) next.add(itemIndex - 1)
      })
      return next
    })
  }

  function moveSegment(fromIndex: number, toIndex: number) {
    if (fromIndex === toIndex) return
    const next = [...value]
    const [segment] = next.splice(fromIndex, 1)
    next.splice(toIndex, 0, segment)
    onChange(next)
    setCollapsedIndexes((current) => {
      const nextCollapsed = new Set<number>()
      const movedCollapsed = current.has(fromIndex)
      current.forEach((itemIndex) => {
        if (itemIndex === fromIndex) return
        if (fromIndex < toIndex && itemIndex > fromIndex && itemIndex <= toIndex) {
          nextCollapsed.add(itemIndex - 1)
          return
        }
        if (fromIndex > toIndex && itemIndex >= toIndex && itemIndex < fromIndex) {
          nextCollapsed.add(itemIndex + 1)
          return
        }
        nextCollapsed.add(itemIndex)
      })
      if (movedCollapsed) nextCollapsed.add(toIndex)
      return nextCollapsed
    })
  }

  function toggleCollapsed(index: number) {
    setCollapsedIndexes((current) => {
      const next = new Set(current)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  async function saveTextAsTemplate(index: number, text: string) {
    const trimmedText = text.trim()
    if (!trimmedText) return
    const defaultName = trimmedText.slice(0, 24).replace(/\s+/g, "-")
    const name = window.prompt("模板名称", defaultName)
    if (!name?.trim()) return
    setSaveError("")
    setSavingIndex(index)
    try {
      const snippet = await createPromptSnippet({ name: name.trim(), text: trimmedText, category: "agent" })
      await qc.invalidateQueries({ queryKey: ["prompts"] })
      update(index, { kind: "template", text: "", template_id: snippet.name })
      setCollapsedIndexes((current) => {
        const next = new Set(current)
        next.delete(index)
        return next
      })
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "保存模板失败")
    } finally {
      setSavingIndex(null)
    }
  }

  function handleDragStart(event: DragEvent, index: number) {
    setDraggedIndex(index)
    event.dataTransfer.effectAllowed = "move"
    event.dataTransfer.setData("text/plain", String(index))
  }

  function handleDrop(event: DragEvent, index: number) {
    event.preventDefault()
    const sourceIndex = draggedIndex ?? Number(event.dataTransfer.getData("text/plain"))
    if (Number.isInteger(sourceIndex)) moveSegment(sourceIndex, index)
    setDraggedIndex(null)
    setDragOverIndex(null)
  }

  return (
    <div className="space-y-3">
      {saveError && <div className="rounded border border-red-500/20 bg-red-500/10 px-3 py-2 text-xs text-red-300">{saveError}</div>}
      {value.length === 0 && <EmptyText />}
      {value.map((segment, index) => (
        <div
          key={index}
          draggable
          onDragStart={(event) => handleDragStart(event, index)}
          onDragEnd={() => {
            setDraggedIndex(null)
            setDragOverIndex(null)
          }}
          onDragOver={(event) => {
            event.preventDefault()
            event.dataTransfer.dropEffect = "move"
            setDragOverIndex(index)
          }}
          onDragLeave={() => setDragOverIndex((current) => (current === index ? null : current))}
          onDrop={(event) => handleDrop(event, index)}
          className={[
            "cursor-grab rounded border bg-black/20 p-3 transition active:cursor-grabbing",
            dragOverIndex === index && draggedIndex !== index ? "border-blue-400/50" : "border-white/10",
          ].join(" ")}
        >
          {segment.kind === "template" ? (
            <div className="flex gap-2">
              <select value={segment.template_id} onChange={(event) => update(index, { ...segment, template_id: event.target.value })} className={selectClassName("min-w-0 flex-1 font-mono")}>
                <option value="">选择提示词模板</option>
                {snippets.map((snippet) => (
                  <option key={snippet.name} value={snippet.name}>
                    {snippet.name}
                  </option>
                ))}
              </select>
              <button type="button" onClick={() => remove(index)} className="shrink-0 rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300">
                删除
              </button>
            </div>
          ) : (
            <>
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => toggleCollapsed(index)} className="rounded bg-white/5 px-2 py-1 text-xs text-slate-300 hover:bg-white/10">
                    {collapsedIndexes.has(index) ? "展开" : "折叠"}
                  </button>
                  <button
                    type="button"
                    disabled={savingIndex === index || !segment.text.trim()}
                    onClick={() => saveTextAsTemplate(index, segment.text)}
                    className="rounded bg-white/5 px-2 py-1 text-xs text-slate-300 hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {savingIndex === index ? "保存中" : "保存为模板"}
                  </button>
                </div>
                <button type="button" onClick={() => remove(index)} className="rounded px-2 py-1 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300">
                  删除
                </button>
              </div>
              {collapsedIndexes.has(index) ? (
                <div className="line-clamp-2 rounded border border-white/10 bg-white/[0.03] px-3 py-2 font-mono text-xs leading-relaxed text-slate-500">{segment.text || "空文本"}</div>
              ) : (
                <textarea value={segment.text} onChange={(event) => update(index, { ...segment, text: event.target.value })} rows={6} placeholder="系统提示词文本" className={textareaClassName("font-mono text-xs leading-relaxed")} />
              )}
            </>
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

function McpBindingsEditor({ bindings, services, onChange }: { bindings: McpToolBinding[]; services: McpServiceSummary[]; onChange: (bindings: McpToolBinding[]) => void }) {
  function update(serviceId: string, toolIds: string[]) {
    onChange(bindings.map((binding) => (binding.service_id === serviceId ? { ...binding, tool_ids: uniqueStrings(toolIds) } : binding)))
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
