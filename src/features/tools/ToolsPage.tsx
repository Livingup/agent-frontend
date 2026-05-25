import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { getToolDetail, listTools, type ToolDetail, type ToolSummary } from "@/features/studio/studioApi"
import {
  getImageGenerationSettings,
  listLlmExecutionPolicies,
  updateImageGenerationSettings,
  type ImageGenerationSettings,
} from "@/features/settings/settingsApi"
import { Badge } from "@/shared/components/Badge"
import { DarkSelect } from "@/shared/components/DarkSelect"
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

const CATEGORY_META: Record<string, { label: string; tone: "blue" | "amber" | "purple" }> = {
  business: { label: "业务工具", tone: "blue" },
  lifecycle: { label: "生命周期工具", tone: "amber" },
  system: { label: "系统工具", tone: "purple" },
}

type ToolsTab = "list" | "image_generation"

export function ToolsPage() {
  const [activeTab, setActiveTab] = useState<ToolsTab>("list")
  return (
    <div className="h-full bg-[#101112]">
      <div className="border-b border-white/10 px-6 pt-4">
        <div className="flex gap-2">
          <ToolsTabButton active={activeTab === "list"} onClick={() => setActiveTab("list")}>工具列表</ToolsTabButton>
          <ToolsTabButton active={activeTab === "image_generation"} onClick={() => setActiveTab("image_generation")}>图片生成设置</ToolsTabButton>
        </div>
      </div>
      <div className="h-[calc(100%-3.25rem)] min-h-0">
        {activeTab === "list" ? <ToolListPanel /> : <ImageGenerationSettingsPanel />}
      </div>
    </div>
  )
}

function ToolsTabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "rounded-t-lg border px-4 py-2 text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-blue-400",
        active ? "border-white/10 border-b-[#101112] bg-[#101112] text-slate-100" : "border-transparent text-slate-500 hover:bg-white/[0.04] hover:text-slate-300",
      ].join(" ")}
    >
      {children}
    </button>
  )
}

function ToolListPanel() {
  const { data, isLoading, error } = useQuery({ queryKey: ["tools"], queryFn: listTools })
  const tools = data ?? []
  const [selected, setSelected] = useState<string | null>(null)
  const [search, setSearch] = useState("")
  const [activeCategory, setActiveCategory] = useState<string | null>(null)
  const [activeGroup, setActiveGroup] = useState<string | null>(null)

  const categoryOptions = useMemo(() => {
    const counts = countBy(tools, (tool) => tool.category)
    const options = filterOptionsFromCounts(counts, tools.length)
    return options.map((option) => ({ ...option, label: CATEGORY_META[option.value]?.label ?? option.label }))
  }, [tools])

  const categoryFiltered = useMemo(
    () => tools.filter((tool) => !activeCategory || tool.category === activeCategory),
    [activeCategory, tools],
  )

  const groupOptions = useMemo(
    () => filterOptionsFromCounts(countBy(categoryFiltered, (tool) => tool.group || "default"), categoryFiltered.length),
    [categoryFiltered],
  )

  const filtered = useMemo(
    () =>
      categoryFiltered.filter((tool) => {
        if (activeGroup && (tool.group || "default") !== activeGroup) return false
        const meta = CATEGORY_META[tool.category]
        return matchesQuery(
          [tool.tool_name, tool.description, tool.group, tool.category, meta?.label, tool.always_enabled ? "always enabled" : "", tool.allowed_loop_decisions.join(" ")],
          search,
        )
      }),
    [activeGroup, categoryFiltered, search],
  )

  const selectedTool = selected ? tools.find((tool) => tool.tool_name === selected) : null

  if (selectedTool) {
    const compactItems = filtered.some((tool) => tool.tool_name === selectedTool.tool_name) ? filtered : tools
    return (
      <AdaptiveResourceLayout
        list={
          <GroupedCompactResourceList
            items={compactItems}
            selectedKey={selectedTool.tool_name}
            onSelect={(tool) => setSelected(tool.tool_name)}
            getKey={(tool) => tool.tool_name}
            getTitle={(tool) => tool.tool_name}
            getGroup={(tool) => tool.group || "default"}
            onBack={() => setSelected(null)}
          />
        }
        detail={<ToolDetailStage name={selectedTool.tool_name} />}
      />
    )
  }

  return (
    <ResourceManagementLayout
      count={tools.length}
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="搜索工具名 / 描述 / 分类 / 分组..."
      primaryFilters={categoryOptions}
      activePrimary={activeCategory}
      onPrimaryChange={(value) => {
        setActiveCategory(value)
        setActiveGroup(null)
      }}
      secondaryFilters={groupOptions}
      activeSecondary={activeGroup}
      onSecondaryChange={setActiveGroup}
    >
      <StatusText isLoading={isLoading} error={error} empty={!isLoading && !error && filtered.length === 0} />
      <ResourceGrid>
        {filtered.map((tool) => (
          <ToolCard key={tool.tool_name} tool={tool} onSelect={() => setSelected(tool.tool_name)} />
        ))}
      </ResourceGrid>
    </ResourceManagementLayout>
  )
}

function ImageGenerationSettingsPanel() {
  const queryClient = useQueryClient()
  const settingsQuery = useQuery({ queryKey: ["tools", "image-generation-settings"], queryFn: getImageGenerationSettings })
  const policiesQuery = useQuery({ queryKey: ["llm-registry", "execution-policies"], queryFn: listLlmExecutionPolicies })
  const [policyId, setPolicyId] = useState("")
  const [paramsText, setParamsText] = useState("{}")
  const [jsonError, setJsonError] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: updateImageGenerationSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(["tools", "image-generation-settings"], next)
    },
  })

  useEffect(() => {
    if (!settingsQuery.data) return
    setPolicyId(settingsQuery.data.llm_policy_group_id ?? "")
    setParamsText(JSON.stringify(settingsQuery.data.default_request_params ?? {}, null, 2))
    setJsonError(null)
  }, [settingsQuery.data])

  const policyOptions = useMemo(() => {
    return [
      { value: "", label: "未选择" },
      ...(policiesQuery.data ?? []).map((policy) => ({
        value: policy.policy_group_id,
        label: `${policy.policy_group_id}${policy.enabled ? "" : " · disabled"}`,
      })),
    ]
  }, [policiesQuery.data])

  const handleSave = () => {
    let params: Record<string, unknown>
    try {
      const parsed = JSON.parse(paramsText || "{}")
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error("默认请求参数必须是 JSON 对象")
      }
      params = parsed as Record<string, unknown>
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "JSON 格式错误")
      return
    }
    setJsonError(null)
    mutation.mutate({ llm_policy_group_id: policyId || null, default_request_params: params })
  }

  return (
    <div className="h-full overflow-auto px-6 py-5 text-slate-100">
      <div className="mx-auto max-w-5xl space-y-5">
        <section className="rounded-xl border border-white/10 bg-white/[0.03] p-5">
          <div className="mb-4">
            <h2 className="text-lg font-semibold">图片生成工具设置</h2>
            <p className="mt-1 text-sm text-slate-500">选择用于 `generate_image` 工具的 LLM 执行策略。服务商 base URL、API Key、模型接入项和负载候选继续在 LLM Registry 中维护。</p>
          </div>
          <StatusText isLoading={settingsQuery.isLoading || policiesQuery.isLoading} error={settingsQuery.error || policiesQuery.error} empty={false} />
          {settingsQuery.data ? <ImageGenerationStatus data={settingsQuery.data} /> : null}
          <div className="mt-5 grid gap-4 lg:grid-cols-[minmax(0,22rem)_1fr]">
            <label className="block">
              <span className="mb-2 block text-xs font-medium text-slate-500">LLM 执行策略</span>
              <DarkSelect value={policyId} options={policyOptions} onChange={setPolicyId} mono />
            </label>
            <label className="block">
              <span className="mb-2 block text-xs font-medium text-slate-500">默认 OpenAI Images 请求参数 JSON</span>
              <textarea
                value={paramsText}
                onChange={(event) => setParamsText(event.target.value)}
                spellCheck={false}
                className="min-h-40 w-full rounded-lg border border-white/10 bg-black/30 p-3 font-mono text-xs leading-relaxed text-slate-200 outline-none focus:border-white/25"
              />
              <div className="mt-2 text-xs text-slate-500">例如：{"{ \"size\": \"1024x1024\", \"quality\": \"auto\", \"output_format\": \"png\" }"}</div>
              {jsonError ? <div className="mt-2 text-xs text-red-400">{jsonError}</div> : null}
            </label>
          </div>
          <div className="mt-5 flex items-center gap-3">
            <button type="button" onClick={handleSave} disabled={mutation.isPending} className="rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-60">
              {mutation.isPending ? "保存中..." : "保存设置"}
            </button>
            {mutation.error ? <span className="text-xs text-red-400">{mutation.error instanceof Error ? mutation.error.message : "保存失败"}</span> : null}
          </div>
        </section>
      </div>
    </div>
  )
}

function ImageGenerationStatus({ data }: { data: ImageGenerationSettings }) {
  const ok = data.llm_policy_group_status === "ok"
  return (
    <div className={["rounded-lg border px-3 py-2 text-sm", ok ? "border-emerald-400/20 bg-emerald-500/10 text-emerald-200" : "border-amber-400/20 bg-amber-500/10 text-amber-100"].join(" ")}>
      <div className="font-medium">状态：{ok ? "可用" : data.llm_policy_group_status}</div>
      {data.llm_policy_group_status_message ? <div className="mt-1 text-xs opacity-80">{data.llm_policy_group_status_message}</div> : null}
      {data.updated_at ? <div className="mt-1 text-xs opacity-60">更新于：{new Date(data.updated_at).toLocaleString()}</div> : null}
    </div>
  )
}

function ToolCard({ tool, onSelect }: { tool: ToolSummary; onSelect: () => void }) {
  const meta = CATEGORY_META[tool.category] ?? { label: tool.category, tone: "blue" as const }
  return (
    <ResourceCard
      title={tool.tool_name}
      identifier={tool.group}
      description={tool.description}
      onClick={onSelect}
      actions={<Badge tone={meta.tone}>{meta.label}</Badge>}
      badges={
        <>
          {tool.always_enabled && <Badge tone="green">always enabled</Badge>}
          <span>{tool.allowed_loop_decisions.join(" / ")}</span>
        </>
      }
    />
  )
}

function ToolDetailStage({ name }: { name: string }) {
  const { data, isLoading, error } = useQuery({ queryKey: ["tool-detail", name], queryFn: () => getToolDetail(name) })
  return (
    <DetailLayout title={name} titleMeta={data ? <ToolDetailBadges data={data} /> : undefined}>
      <StatusText isLoading={isLoading} error={error} empty={false} />
      {data && <ToolDetailContent data={data} />}
    </DetailLayout>
  )
}

function ToolDetailBadges({ data }: { data: ToolDetail }) {
  const meta = CATEGORY_META[data.category] ?? { label: data.category, tone: "blue" as const }
  return (
    <>
      <Badge tone={meta.tone}>{meta.label}</Badge>
      <span className="text-xs text-slate-500">{data.group}</span>
      {data.public && <Badge tone="green">public</Badge>}
      {data.always_enabled && <Badge tone="green">always enabled</Badge>}
    </>
  )
}

function ToolDetailContent({ data }: { data: ToolDetail }) {
  return (
    <div className="space-y-5 pb-8">
      <InfoSection title="描述">
        <div className="text-sm leading-relaxed text-slate-300">{data.description}</div>
      </InfoSection>
      {data.wiki && (
        <InfoSection title="Wiki">
          <div className="whitespace-pre-wrap text-sm leading-relaxed text-slate-300">{data.wiki}</div>
        </InfoSection>
      )}
      <InfoSection title="Allowed Loop Decisions">
        <div className="flex flex-wrap gap-1.5">
          {data.allowed_loop_decisions.map((decision) => (
            <span key={decision} className="rounded bg-white/10 px-2 py-0.5 font-mono text-xs text-slate-300">{decision}</span>
          ))}
        </div>
      </InfoSection>
      {data.schemas && Object.keys(data.schemas).length > 0 && (
        <InfoSection title="参数 Schema">
          <ToolSchemaTabs schemas={data.schemas} />
        </InfoSection>
      )}
    </div>
  )
}

function ToolSchemaTabs({ schemas }: { schemas: NonNullable<ToolDetail["schemas"]> }) {
  const platforms = useMemo(() => {
    const preferred = ["openai", "anthropic", "gemini"]
    return Object.keys(schemas).sort((a, b) => {
      const ai = preferred.indexOf(a)
      const bi = preferred.indexOf(b)
      if (ai !== -1 || bi !== -1) return (ai === -1 ? preferred.length : ai) - (bi === -1 ? preferred.length : bi)
      return a.localeCompare(b)
    })
  }, [schemas])
  const [activePlatform, setActivePlatform] = useState(platforms[0] ?? "")
  const selectedPlatform = platforms.includes(activePlatform) ? activePlatform : platforms[0]

  if (!selectedPlatform) return null

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-1.5">
        {platforms.map((platform) => {
          const active = platform === selectedPlatform
          return (
            <button
              key={platform}
              type="button"
              onClick={() => setActivePlatform(platform)}
              className={[
                "rounded-md border px-2.5 py-1 font-mono text-xs transition",
                active ? "border-blue-400/40 bg-blue-500/15 text-blue-100" : "border-white/10 bg-white/[0.03] text-slate-500 hover:bg-white/[0.06] hover:text-slate-300",
              ].join(" ")}
            >
              {platform}
            </button>
          )
        })}
      </div>
      <pre className="overflow-auto rounded border border-white/10 bg-black/30 p-3 font-mono text-xs leading-relaxed text-slate-300">{JSON.stringify(schemas[selectedPlatform], null, 2)}</pre>
    </div>
  )
}

function InfoSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-1 text-xs font-medium text-slate-500">{title}</div>
      {children}
    </section>
  )
}
