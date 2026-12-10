import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { getToolDetail, listTools, type ToolDetail, type ToolSummary } from "@/features/studio/studioApi"
import { ImageGenerationLlmRegistryPanel, type ImageGenerationRegistryResource } from "@/features/tools/ImageGenerationLlmRegistryPanel"
import {
  getImageGenerationSettings,
  getWebToolsSettings,
  listImageGenerationLlmExecutionPolicies,
  listImageGenerationLlmProviders,
  listLlmProviders,
  testWebToolsSettings,
  updateImageGenerationSettings,
  updateWebToolsSettings,
  type ImageGenerationSettings,
  type LlmExecutionPolicy,
  type LlmProviderDefinition,
  type WebOfficialProtocol,
  type WebToolPolicyCandidate,
  type WebToolsSettings,
  type WebToolsTestResult,
} from "@/features/settings/settingsApi"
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

const CATEGORY_META: Record<string, { label: string; tone: "blue" | "amber" | "purple" }> = {
  business: { label: "业务工具", tone: "blue" },
  lifecycle: { label: "生命周期工具", tone: "amber" },
  system: { label: "系统工具", tone: "purple" },
}

type ToolsTab = "list" | "image_generation" | "web_tools"
type ImageGenerationSettingsSubTab = "runtime" | ImageGenerationRegistryResource

const IMAGE_GENERATION_SETTINGS_QUERY_KEY = ["tools", "image-generation-settings"] as const
const IMAGE_GENERATION_LLM_QUERY_KEY_PREFIX = ["image-generation", "llm-registry"] as const
const IMAGE_GENERATION_LLM_PROVIDERS_QUERY_KEY = [...IMAGE_GENERATION_LLM_QUERY_KEY_PREFIX, "providers"] as const
const IMAGE_GENERATION_LLM_POLICIES_QUERY_KEY = [...IMAGE_GENERATION_LLM_QUERY_KEY_PREFIX, "execution-policies"] as const
const IMAGE_API_FORMAT = "openai_images_generations"
const GPT_IMAGE_AGENT_API_FORMAT = "openai_responses"
const WEB_TOOLS_SETTINGS_QUERY_KEY = ["tools", "web-tools-settings"] as const
const WEB_TOOLS_LLM_PROVIDERS_QUERY_KEY = ["llm", "providers"] as const
const DEFAULT_WEB_OFFICIAL_PROTOCOLS: WebOfficialProtocol[] = [
  {
    id: "openai_responses",
    name: "OpenAI 官方内置联网搜索",
    mode: "llm_native_tool",
    allowed_api_formats: ["openai_responses"],
    description: "通过 OpenAI Responses 原生 web_search 工具执行实时搜索与网页读取。",
  },
  {
    id: "deepseek_web_tools",
    name: "DeepSeek 官方独立搜索接口",
    mode: "deepseek_direct_api",
    allowed_api_formats: ["openai_chat_completions", "openai_responses", "anthropic_messages"],
    description: "直接调用 DeepSeek 官方 /v1/tools/search 与 /v1/tools/fetch 接口（复用服务商 Base URL 与 API Key）。",
  },
  {
    id: "zhipu_chat_completions",
    name: "智谱官方内置联网搜索",
    mode: "llm_native_tool",
    allowed_api_formats: ["zhipu_chat_completions"],
    description: "通过智谱官方 Chat 原生 web_search 工具执行实时搜索。",
  },
  {
    id: "gemini_generate_content",
    name: "Gemini 官方内置联网搜索",
    mode: "llm_native_tool",
    allowed_api_formats: ["gemini_generate_content"],
    description: "通过 Gemini 官方原生 googleSearch 与 urlContext 工具搜索与读取网页。",
  },
  {
    id: "anthropic_messages",
    name: "Anthropic 官方内置联网搜索",
    mode: "llm_native_tool",
    allowed_api_formats: ["anthropic_messages"],
    description: "通过 Claude 官方 Messages 原生 web_search 工具执行实时搜索。",
  },
]

type ImageBindingInfo = {
  provider: LlmProviderDefinition
  binding: LlmProviderDefinition["models"][number]
}

type WebCandidateRow = WebToolPolicyCandidate & {
  uiId: string
  protocol_id: string
}

export function ToolsPage() {
  const [activeTab, setActiveTab] = useState<ToolsTab>("list")
  return (
    <div className="h-full bg-app-bg">
      <div className="border-b border-app-border/80 px-6 pt-4">
        <div className="flex gap-2">
          <ToolsTabButton active={activeTab === "list"} onClick={() => setActiveTab("list")}>工具列表</ToolsTabButton>
          <ToolsTabButton active={activeTab === "image_generation"} onClick={() => setActiveTab("image_generation")}>图片生成设置</ToolsTabButton>
          <ToolsTabButton active={activeTab === "web_tools"} onClick={() => setActiveTab("web_tools")}>网络工具设置</ToolsTabButton>
        </div>
      </div>
      <div className="h-[calc(100%-3.25rem)] min-h-0">
        {activeTab === "list" ? <ToolListPanel /> : activeTab === "image_generation" ? <ImageGenerationSettingsPanel /> : <WebToolsSettingsPanel />}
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
        active ? "border-app-border/80 border-b-app-bg bg-app-bg text-app-primary" : "border-transparent text-app-muted hover:bg-app-surface/85 hover:text-app-secondary",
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
  const [activeSubTab, setActiveSubTab] = useState<ImageGenerationSettingsSubTab>("runtime")
  return (
    <div className="flex h-full min-h-0 flex-col bg-app-bg text-app-primary">
      <div className="border-b border-app-border/80 px-6 pt-4">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-2xl font-semibold tracking-tight">图片生成工具配置</h2>
            <p className="mt-1 max-w-4xl text-sm leading-6 text-app-secondary">
              图片生成工具使用独立的图片生成 LLM 配置数据域；服务商、模型和策略的交互结构与业务 Agent LLM 配置一致，但不会混入业务 Agent 的 LLM Registry。
            </p>
          </div>
          <div className="rounded-xl border border-app-border/80 bg-app-surface-muted/90 px-3 py-2 font-mono text-xs text-app-secondary">
            {IMAGE_API_FORMAT} / {GPT_IMAGE_AGENT_API_FORMAT}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <ImageGenerationSubTabButton active={activeSubTab === "runtime"} onClick={() => setActiveSubTab("runtime")}>工具运行设置</ImageGenerationSubTabButton>
          <ImageGenerationSubTabButton active={activeSubTab === "providers"} onClick={() => setActiveSubTab("providers")}>服务商</ImageGenerationSubTabButton>
          <ImageGenerationSubTabButton active={activeSubTab === "models"} onClick={() => setActiveSubTab("models")}>模型</ImageGenerationSubTabButton>
          <ImageGenerationSubTabButton active={activeSubTab === "policies"} onClick={() => setActiveSubTab("policies")}>服务商策略</ImageGenerationSubTabButton>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-hidden">
        {activeSubTab === "runtime" ? (
          <ImageGenerationRuntimeSettingsPanel />
        ) : (
          <ImageGenerationLlmRegistryPanel key={activeSubTab} resource={activeSubTab} />
        )}
      </div>
    </div>
  )
}

function ImageGenerationSubTabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "rounded-t-lg border px-4 py-2 text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-blue-400",
        active ? "border-app-border/80 border-b-app-bg bg-app-bg text-app-primary" : "border-transparent text-app-muted hover:bg-app-surface/85 hover:text-app-secondary",
      ].join(" ")}
    >
      {children}
    </button>
  )
}

function ImageGenerationRuntimeSettingsPanel() {
  const queryClient = useQueryClient()
  const settingsQuery = useQuery({ queryKey: IMAGE_GENERATION_SETTINGS_QUERY_KEY, queryFn: getImageGenerationSettings })
  const providersQuery = useQuery({ queryKey: IMAGE_GENERATION_LLM_PROVIDERS_QUERY_KEY, queryFn: listImageGenerationLlmProviders })
  const policiesQuery = useQuery({ queryKey: IMAGE_GENERATION_LLM_POLICIES_QUERY_KEY, queryFn: listImageGenerationLlmExecutionPolicies })
  const [policyId, setPolicyId] = useState("")
  const [localError, setLocalError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: async () => {
      const normalizedPolicyId = policyId.trim()
      if (!normalizedPolicyId) throw new Error("执行策略 ID 不能为空")
      return updateImageGenerationSettings({
        llm_policy_group_id: normalizedPolicyId,
      })
    },
    onSuccess: (next) => {
      queryClient.setQueryData(IMAGE_GENERATION_SETTINGS_QUERY_KEY, next)
      setSavedAt(new Date().toLocaleTimeString())
    },
  })

  useEffect(() => {
    if (!settingsQuery.data) return
    setPolicyId(settingsQuery.data.llm_policy_group_id ?? "")
    setLocalError(null)
  }, [settingsQuery.data])

  const imageBindings = useMemo(() => collectImageBindings(providersQuery.data ?? []), [providersQuery.data])
  const hasQueryError = Boolean(settingsQuery.error || providersQuery.error || policiesQuery.error)
  const isLoading = settingsQuery.isLoading || providersQuery.isLoading || policiesQuery.isLoading
  const canSave = !isLoading && !hasQueryError && !mutation.isPending

  const handleSave = () => {
    setLocalError(null)
    mutation.mutate(undefined, {
      onError: (error) => setLocalError(errorToText(error)),
    })
  }

  return (
    <div className="h-full overflow-auto bg-app-bg px-6 py-6 text-app-primary">
      <div className="mx-auto max-w-6xl space-y-5">
        <ImageGenerationErrorPanel
          settingsError={settingsQuery.error}
          providersError={providersQuery.error}
          policiesError={policiesQuery.error}
          onRetry={() => {
            void settingsQuery.refetch()
            void providersQuery.refetch()
            void policiesQuery.refetch()
          }}
        />

        <ImageGenerationStatusCard data={settingsQuery.data ?? null} loading={isLoading} />

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="rounded-2xl border border-app-border/80 bg-app-surface/80 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-blue-300">图片生成 LLM 服务商</div>
                <h3 className="mt-1 text-lg font-semibold">服务商接入</h3>
              </div>
              <span className="rounded-full border border-app-border/80 bg-app-surface-muted px-2 py-1 text-xs text-app-secondary">{imageBindings.length} 个图片接入</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-app-muted">
              这里显示当前可用于生图的服务商模型接入。服务商、API Key、重试和模型接入项在上方“服务商 / 模型”子页维护。
            </p>
            <ImageBindingList bindings={imageBindings} />
          </section>

          <section className="rounded-2xl border border-app-border/80 bg-app-surface/80 p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-blue-300">图片生成服务商策略</div>
                <h3 className="mt-1 text-lg font-semibold">执行策略绑定</h3>
              </div>
              <span className="rounded-full border border-app-border/80 bg-app-surface-muted px-2 py-1 text-xs text-app-secondary">{(policiesQuery.data ?? []).length} 个策略</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-app-muted">
              本页只保存 generate_image 工具运行时使用的图片生成策略。策略候选顺序在“服务商策略”子页维护。
            </p>
            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-app-muted">工具使用的执行策略</span>
                <select
                  value={policyId}
                  onChange={(event) => {
                    setPolicyId(event.target.value)
                    setSavedAt(null)
                  }}
                  disabled={isLoading}
                  className="h-9 w-full rounded-lg border border-app-border/80 bg-app-surface-muted px-3 font-mono text-sm text-app-primary outline-none transition focus:border-blue-400/60 disabled:cursor-not-allowed disabled:text-app-muted disabled:opacity-70"
                >
                  <option value="">未选择</option>
                  {(policiesQuery.data ?? []).map((policy) => (
                    <option key={policy.policy_group_id} value={policy.policy_group_id}>{policy.policy_group_id}</option>
                  ))}
                </select>
              </label>
            </div>
          </section>
        </div>

        <section className="sticky bottom-0 rounded-2xl border border-app-border/80 bg-app-rail/95 p-4 shadow-2xl shadow-slate-900/12 backdrop-blur">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-app-secondary">
              {savedAt ? <span className="text-emerald-300">已保存运行策略，时间 {savedAt}</span> : "保存后，后续 generate_image 调用会使用该策略。"}
              {localError || mutation.error ? <span className="ml-0 block text-red-300 sm:ml-3 sm:inline">{localError || errorToText(mutation.error)}</span> : null}
            </div>
            <button
              type="button"
              onClick={handleSave}
              disabled={!canSave}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mutation.isPending ? "保存中..." : "保存运行策略"}
            </button>
          </div>
        </section>
      </div>
    </div>
  )
}

function WebToolsSettingsPanel() {
  const queryClient = useQueryClient()
  const settingsQuery = useQuery({ queryKey: WEB_TOOLS_SETTINGS_QUERY_KEY, queryFn: getWebToolsSettings })
  const providersQuery = useQuery({ queryKey: WEB_TOOLS_LLM_PROVIDERS_QUERY_KEY, queryFn: listLlmProviders })
  const [candidates, setCandidates] = useState<WebCandidateRow[]>([])
  const [activeBindProtocolId, setActiveBindProtocolId] = useState<string | null>(null)
  const [bindProviderId, setBindProviderId] = useState("")
  const [bindBindingId, setBindBindingId] = useState("")
  const [isDirty, setIsDirty] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [testResult, setTestResult] = useState<WebToolsTestResult | null>(null)
  const [testError, setTestError] = useState<string | null>(null)

  const providers = providersQuery.data ?? []
  const supportedProtocols = settingsQuery.data?.supported_protocols?.length
    ? settingsQuery.data.supported_protocols
    : DEFAULT_WEB_OFFICIAL_PROTOCOLS

  const mutation = useMutation({
    mutationFn: async () => updateWebToolsSettings({ candidates: normalizeWebCandidates(candidates, providers, supportedProtocols) }),
    onSuccess: (next) => {
      queryClient.setQueryData(WEB_TOOLS_SETTINGS_QUERY_KEY, next)
      setIsDirty(false)
      setSavedAt(new Date().toLocaleTimeString())
    },
  })

  const testMutation = useMutation({
    mutationFn: async () => {
      if (isDirty) {
        const next = await updateWebToolsSettings({ candidates: normalizeWebCandidates(candidates, providers, supportedProtocols) })
        queryClient.setQueryData(WEB_TOOLS_SETTINGS_QUERY_KEY, next)
        setIsDirty(false)
        setSavedAt(new Date().toLocaleTimeString())
      }
      return testWebToolsSettings()
    },
    onSuccess: (result) => {
      setTestError(null)
      setTestResult(result)
    },
    onError: (error) => {
      setTestResult(null)
      setTestError(errorToText(error))
    },
  })

  useEffect(() => {
    if (!settingsQuery.data) return
    setCandidates(settingsQuery.data.candidates.map((item) => webCandidateToRow(item, providers, supportedProtocols)))
    setIsDirty(false)
    setLocalError(null)
  }, [settingsQuery.data, providersQuery.data])

  const hasQueryError = Boolean(settingsQuery.error || providersQuery.error)
  const isLoading = settingsQuery.isLoading || providersQuery.isLoading
  const canSave = !isLoading && !hasQueryError && !mutation.isPending && !testMutation.isPending

  const handleToggleBindProtocol = (protocol: WebOfficialProtocol) => {
    if (activeBindProtocolId === protocol.id) {
      setActiveBindProtocolId(null)
      return
    }
    const eligibleProviders = getEligibleProvidersForProtocol(providers, protocol)
    const firstProvider = eligibleProviders[0]
    const firstBindings = firstProvider ? getEligibleBindingsForProvider(firstProvider, protocol) : []
    setActiveBindProtocolId(protocol.id)
    setBindProviderId(firstProvider?.provider_id ?? "")
    setBindBindingId(firstBindings[0]?.id ?? "")
    setLocalError(null)
  }

  const handleConfirmBind = (protocol: WebOfficialProtocol) => {
    if (!bindProviderId || !bindBindingId) return
    setCandidates((current) => [
      ...current,
      {
        uiId: crypto.randomUUID(),
        id: createUniqueWebCandidateId(bindProviderId, bindBindingId, current),
        provider_id: bindProviderId,
        model_binding_id: bindBindingId,
        enabled: true,
        protocol_id: protocol.id,
      },
    ])
    setActiveBindProtocolId(null)
    setIsDirty(true)
    setSavedAt(null)
    setTestResult(null)
    setTestError(null)
  }

  const handleSave = () => {
    setLocalError(null)
    mutation.mutate(undefined, {
      onError: (error) => setLocalError(errorToText(error)),
    })
  }

  const handleTest = () => {
    setLocalError(null)
    setTestError(null)
    setTestResult(null)
    testMutation.mutate()
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-app-bg text-app-primary">
      <div className="border-b border-app-border/80 px-6 py-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-2xl font-semibold tracking-tight">网络工具配置</h2>
            <p className="mt-1 max-w-4xl text-sm leading-6 text-app-secondary">
              网络搜索与 URL 读取工具按下列官方协议对接；系统不再自动扫描或猜测服务商是否支持联网，请点击官方协议并手动绑定您确认支持的 LLM 服务商与模型。
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {supportedProtocols.map((protocol) => (
              <span key={protocol.id} className="rounded-lg border border-app-border/80 bg-app-surface-muted/90 px-2 py-1 font-mono text-[11px] text-app-secondary">{protocol.id}</span>
            ))}
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto px-6 py-6">
        <div className="mx-auto max-w-6xl space-y-5">
          <WebToolsErrorPanel
            settingsError={settingsQuery.error}
            providersError={providersQuery.error}
            onRetry={() => {
              void settingsQuery.refetch()
              void providersQuery.refetch()
            }}
          />
          <WebToolsStatusCard data={settingsQuery.data ?? null} loading={isLoading} protocolCount={supportedProtocols.length} />
          <div className="grid gap-5 xl:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
            <section className="rounded-2xl border border-app-border/80 bg-app-surface/80 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-blue-500">官方支持清单</div>
                  <h3 className="mt-1 text-lg font-semibold">官方内置联网搜索协议</h3>
                </div>
                <span className="rounded-full border border-app-border/80 bg-app-surface-muted px-2 py-1 text-xs text-app-secondary">{supportedProtocols.length} 项官方协议</span>
              </div>
              <p className="mt-2 text-sm leading-6 text-app-muted">
                点击下方任意官方协议的“绑定服务商”，待选服务商与模型列表会自动按该协议允许的 `api_format` 过滤；服务端是否真实具备联网能力由您确认并可随时测试验证。
              </p>
              <OfficialWebProtocolList
                protocols={supportedProtocols}
                providers={providers}
                candidates={candidates}
                activeProtocolId={activeBindProtocolId}
                bindProviderId={bindProviderId}
                bindBindingId={bindBindingId}
                onToggleBind={handleToggleBindProtocol}
                onSelectProvider={(providerId, bindingId) => {
                  setBindProviderId(providerId)
                  setBindBindingId(bindingId)
                }}
                onSelectBinding={(bindingId) => setBindBindingId(bindingId)}
                onConfirmBind={handleConfirmBind}
              />
            </section>
            <section className="rounded-2xl border border-app-border/80 bg-app-surface/80 p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-medium text-blue-500">网络工具服务商策略</div>
                  <h3 className="mt-1 text-lg font-semibold">有序候选列表</h3>
                </div>
                <span className="rounded-full border border-app-border/80 bg-app-surface-muted px-2 py-1 text-xs text-app-secondary">{candidates.length} 个候选</span>
              </div>
              <p className="mt-2 text-sm leading-6 text-app-muted">
                调用 web_search 或 read_url_context 时，从第一个启用候选开始执行；一次完整工具调用失败后才切换到下一个候选。
              </p>
              <div className="mt-4 space-y-3">
                {candidates.map((candidate, index) => (
                  <WebCandidateEditorCard
                    key={candidate.uiId}
                    candidate={candidate}
                    index={index}
                    rows={candidates}
                    providers={providers}
                    protocols={supportedProtocols}
                    onChange={(rows) => {
                      setCandidates(rows)
                      setIsDirty(true)
                      setSavedAt(null)
                      setTestResult(null)
                      setTestError(null)
                    }}
                  />
                ))}
                {!candidates.length ? (
                  <div className="rounded-xl border border-dashed border-app-border/80 bg-app-surface-muted/90 p-4 text-sm text-app-muted">
                    还没有网络工具候选。请从左侧选择一个官方联网协议并点击“绑定服务商”。
                  </div>
                ) : null}
              </div>
            </section>
          </div>
          {testResult ? <WebToolsTestResultBanner result={testResult} /> : null}
          {testError ? (
            <div className="rounded-xl border border-red-300/60 bg-red-50 px-4 py-3 text-sm text-red-700">
              测试执行失败：{testError}
            </div>
          ) : null}
          <section className="sticky bottom-0 rounded-2xl border border-app-border/80 bg-app-rail/95 p-4 shadow-2xl shadow-slate-900/12 backdrop-blur">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm text-app-secondary">
                {savedAt
                  ? <span className="text-emerald-600">已保存网络工具策略，时间 {savedAt}</span>
                  : isDirty
                    ? <span className="text-amber-600">存在未保存的修改；点击“测试连通性”会自动先保存再测试。</span>
                    : "保存后，后续 web_search / read_url_context 调用会使用该候选顺序。"}
                {localError || mutation.error ? <span className="ml-0 block text-red-500 sm:ml-3 sm:inline">{localError || errorToText(mutation.error)}</span> : null}
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={!canSave || candidates.filter((item) => item.enabled).length === 0}
                  className="rounded-xl border border-app-border bg-app-surface px-4 py-2.5 text-sm font-medium text-app-primary transition hover:bg-app-surface-muted disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {testMutation.isPending ? "测试中..." : "测试连通性"}
                </button>
                <button
                  type="button"
                  onClick={handleSave}
                  disabled={!canSave}
                  className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {mutation.isPending ? "保存中..." : "保存网络工具策略"}
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>
    </div>
  )
}

function ImageGenerationErrorPanel({
  settingsError,
  providersError,
  policiesError,
  onRetry,
}: {
  settingsError: unknown
  providersError: unknown
  policiesError: unknown
  onRetry: () => void
}) {
  const errors = [
    settingsError ? { label: "图片生成设置接口", endpoint: "/api/image-generation/settings", error: settingsError } : null,
    providersError ? { label: "图片生成 LLM 服务商接口", endpoint: "/api/image-generation/llm-registry/providers", error: providersError } : null,
    policiesError ? { label: "图片生成 LLM 执行策略接口", endpoint: "/api/image-generation/llm-registry/execution-policies", error: policiesError } : null,
  ].filter(Boolean) as Array<{ label: string; endpoint: string; error: unknown }>
  if (!errors.length) return null
  return (
    <section className="rounded-2xl border border-red-400/30 bg-red-500/10 p-4 text-red-100">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="font-semibold">加载配置失败</div>
          <div className="mt-1 text-sm text-red-100/80">下面是具体失败接口，不再吞成一句“加载失败”。</div>
        </div>
        <button type="button" onClick={onRetry} className="rounded-lg border border-red-300/30 px-3 py-1.5 text-xs font-medium text-red-50 hover:bg-red-400/10">
          重试
        </button>
      </div>
      <div className="mt-3 space-y-2">
        {errors.map((item) => (
          <div key={item.endpoint} className="rounded-lg bg-app-surface-muted/90 px-3 py-2">
            <div className="text-xs font-medium text-red-100">{item.label}</div>
            <div className="mt-1 font-mono text-xs text-red-100/80">{item.endpoint}</div>
            <div className="mt-1 text-sm text-red-50">{errorToText(item.error)}</div>
          </div>
        ))}
      </div>
    </section>
  )
}

function ImageGenerationStatusCard({ data, loading }: { data: ImageGenerationSettings | null; loading: boolean }) {
  if (loading) {
    return (
      <section className="rounded-2xl border border-app-border/80 bg-app-surface/80 p-4">
        <div className="text-xs font-medium text-app-muted">当前状态</div>
        <div className="mt-3 text-sm text-app-secondary">正在读取图片生成配置...</div>
      </section>
    )
  }
  if (!data) {
    return (
      <section className="rounded-2xl border border-app-border/80 bg-app-surface/80 p-4">
        <div className="text-xs font-medium text-app-muted">当前状态</div>
        <div className="mt-3 text-sm text-app-secondary">暂无配置数据。</div>
      </section>
    )
  }
  const ok = data.llm_policy_group_status === "ok"
  const unset = data.llm_policy_group_status === "unset"
  const toneClass = ok
    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
    : unset
      ? "border-amber-200 bg-amber-50 text-amber-800"
      : "border-red-200 bg-red-50 text-red-700"
  const statusLabel = ok ? "可用" : unset ? "未配置" : data.llm_policy_group_status
  return (
    <section className={["rounded-2xl border p-4", toneClass].join(" ")}>
      <div className="text-xs font-medium text-app-muted">当前状态</div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold">{statusLabel}</span>
        {data.llm_policy_group_id ? <span className="rounded-full bg-white/70 px-2 py-0.5 font-mono text-xs text-app-primary">{data.llm_policy_group_id}</span> : null}
      </div>
      {data.llm_policy_group_status_message ? <div className="mt-2 text-sm leading-6 text-app-secondary">{data.llm_policy_group_status_message}</div> : null}
      <div className="mt-3 grid gap-2 text-xs text-app-muted sm:grid-cols-2">
        <div>请求参数：工具调用生成 + 运行时固定值</div>
        <div>更新时间：{data.updated_at ? new Date(data.updated_at).toLocaleString() : "从未保存"}</div>
      </div>
    </section>
  )
}

function WebToolsErrorPanel({
  settingsError,
  providersError,
  onRetry,
}: {
  settingsError: unknown
  providersError: unknown
  onRetry: () => void
}) {
  const errors = [
    settingsError ? { label: "网络工具设置接口", endpoint: "/api/web-tools/settings", error: settingsError } : null,
    providersError ? { label: "主 LLM 服务商接口", endpoint: "/api/llm-registry/providers", error: providersError } : null,
  ].filter(Boolean) as Array<{ label: string; endpoint: string; error: unknown }>
  if (!errors.length) return null
  return (
    <section className="rounded-2xl border border-red-400/30 bg-red-500/10 p-4 text-red-100">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="font-semibold">加载网络工具配置失败</div>
          <div className="mt-1 text-sm text-red-100/80">请检查后端接口和主 LLM Registry 配置。</div>
        </div>
        <button type="button" onClick={onRetry} className="rounded-lg border border-red-300/30 px-3 py-1.5 text-xs font-medium text-red-50 hover:bg-red-400/10">
          重试
        </button>
      </div>
      <div className="mt-3 space-y-2">
        {errors.map((item) => (
          <div key={item.endpoint} className="rounded-lg bg-app-surface-muted/90 px-3 py-2">
            <div className="text-xs font-medium text-red-100">{item.label}</div>
            <div className="mt-1 font-mono text-xs text-red-100/80">{item.endpoint}</div>
            <div className="mt-1 text-sm text-red-50">{errorToText(item.error)}</div>
          </div>
        ))}
      </div>
    </section>
  )
}

function WebToolsStatusCard({ data, loading, protocolCount }: { data: WebToolsSettings | null; loading: boolean; protocolCount: number }) {
  if (loading) {
    return (
      <section className="rounded-2xl border border-app-border/80 bg-app-surface/80 p-4">
        <div className="text-xs font-medium text-app-muted">当前状态</div>
        <div className="mt-3 text-sm text-app-secondary">正在读取网络工具配置...</div>
      </section>
    )
  }
  if (!data) {
    return (
      <section className="rounded-2xl border border-app-border/80 bg-app-surface/80 p-4">
        <div className="text-xs font-medium text-app-muted">当前状态</div>
        <div className="mt-3 text-sm text-app-secondary">暂无配置数据。</div>
      </section>
    )
  }
  const ok = data.status === "ok"
  const unset = data.status === "unset"
  const toneClass = ok
    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
    : unset
      ? "border-amber-200 bg-amber-50 text-amber-800"
      : "border-red-200 bg-red-50 text-red-700"
  const statusLabel = ok ? "可用" : unset ? "未配置" : data.status
  return (
    <section className={["rounded-2xl border p-4", toneClass].join(" ")}>
      <div className="text-xs font-medium text-app-muted">当前状态</div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold">{statusLabel}</span>
        <span className="rounded-full bg-white/70 px-2 py-0.5 text-xs text-app-primary">{data.candidates.filter((item) => item.enabled).length} 个启用候选</span>
      </div>
      {data.status_message ? <div className="mt-2 text-sm leading-6 text-app-secondary">{data.status_message}</div> : null}
      <div className="mt-3 grid gap-2 text-xs text-app-muted sm:grid-cols-3">
        <div>支持官方协议：{protocolCount} 种</div>
        <div>失败切换：完整工具调用失败后切换</div>
        <div>更新时间：{data.updated_at ? new Date(data.updated_at).toLocaleString() : "从未保存"}</div>
      </div>
    </section>
  )
}

function WebToolsTestResultBanner({ result }: { result: WebToolsTestResult }) {
  const toneClass = result.success
    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
    : "border-red-200 bg-red-50 text-red-700"
  return (
    <section className={["rounded-2xl border p-4", toneClass].join(" ")}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-semibold">
          {result.success ? "联网测试通过" : "联网测试失败"}
        </div>
        <div className="font-mono text-xs">
          {result.latency_ms} ms
          {result.protocol_id ? ` · ${result.protocol_id}` : ""}
          {result.provider_id && result.binding_id ? ` · ${result.provider_id}/${result.binding_id}` : ""}
        </div>
      </div>
      {result.success && result.result_preview ? (
        <p className="mt-2 text-sm leading-6">{result.result_preview}</p>
      ) : null}
      {!result.success && result.error_message ? (
        <p className="mt-2 break-all text-sm leading-6">{result.error_message}</p>
      ) : null}
    </section>
  )
}

function collectImageBindings(providers: LlmProviderDefinition[]): ImageBindingInfo[] {
  return providers.flatMap((provider) =>
    provider.models
      .filter(isImageGenerationBinding)
      .map((binding) => ({ provider, binding })),
  )
}

function isImageGenerationBinding(binding: LlmProviderDefinition["models"][number]): boolean {
  return binding.api_format === IMAGE_API_FORMAT || binding.api_format === GPT_IMAGE_AGENT_API_FORMAT
}

function getEligibleProvidersForProtocol(
  providers: LlmProviderDefinition[],
  protocol: WebOfficialProtocol,
): LlmProviderDefinition[] {
  const allowed = new Set(protocol.allowed_api_formats)
  return providers.filter((provider) => provider.models.some((binding) => allowed.has(binding.api_format)))
}

function getEligibleBindingsForProvider(
  provider: LlmProviderDefinition,
  protocol: WebOfficialProtocol,
): LlmProviderDefinition["models"] {
  const allowed = new Set(protocol.allowed_api_formats)
  return provider.models.filter((binding) => allowed.has(binding.api_format))
}

function ImageBindingList({ bindings }: { bindings: ImageBindingInfo[] }) {
  if (!bindings.length) {
    return <div className="mt-4 rounded-xl border border-dashed border-app-border/80 bg-app-surface-muted/90 p-4 text-sm text-app-muted">暂无图片生成模型接入项。请在“服务商”子 tab 中新增接入项（支持 Images 或 Responses 协议），或在主 LLM Registry 中配置相应的 Responses 接入。</div>
  }
  return (
    <div className="mt-4 space-y-2">
      {bindings.slice(0, 8).map(({ provider, binding }) => (
        <div key={`${provider.provider_id}:${binding.id}`} className="rounded-lg border border-app-border/80 bg-app-surface-muted/90 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-app-primary">
            <span>{provider.provider_id}</span>
            <span className="text-slate-600">/</span>
            <span>{binding.id}</span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-app-muted">
            <span>{binding.api_format}</span>
            <span>model_id {binding.model_id}</span>
            <span>alias {binding.model_alias}</span>
            <span>{provider.api_base_url}</span>
          </div>
        </div>
      ))}
      {bindings.length > 8 ? <div className="text-xs text-app-muted">还有 {bindings.length - 8} 个图片接入项未显示。</div> : null}
    </div>
  )
}

function OfficialWebProtocolList({
  protocols,
  providers,
  candidates,
  activeProtocolId,
  bindProviderId,
  bindBindingId,
  onToggleBind,
  onSelectProvider,
  onSelectBinding,
  onConfirmBind,
}: {
  protocols: WebOfficialProtocol[]
  providers: LlmProviderDefinition[]
  candidates: WebCandidateRow[]
  activeProtocolId: string | null
  bindProviderId: string
  bindBindingId: string
  onToggleBind: (protocol: WebOfficialProtocol) => void
  onSelectProvider: (providerId: string, firstBindingId: string) => void
  onSelectBinding: (bindingId: string) => void
  onConfirmBind: (protocol: WebOfficialProtocol) => void
}) {
  return (
    <div className="mt-4 space-y-3">
      {protocols.map((protocol) => {
        const isExpanded = activeProtocolId === protocol.id
        const boundCount = candidates.filter((item) => item.protocol_id === protocol.id).length
        const eligibleProviders = getEligibleProvidersForProtocol(providers, protocol)
        const selectedProvider = eligibleProviders.find((item) => item.provider_id === bindProviderId) ?? eligibleProviders[0] ?? null
        const eligibleBindings = selectedProvider ? getEligibleBindingsForProvider(selectedProvider, protocol) : []
        const selectedBindingId = eligibleBindings.some((item) => item.id === bindBindingId)
          ? bindBindingId
          : (eligibleBindings[0]?.id ?? "")

        return (
          <div key={protocol.id} className="rounded-xl border border-app-border/80 bg-app-surface-muted/90 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-app-primary">{protocol.name}</span>
                  <span className="rounded-full border border-app-border/80 bg-app-surface px-2 py-0.5 text-[11px] text-app-secondary">
                    {protocol.mode === "deepseek_direct_api" ? "官方独立接口" : "官方内置工具"}
                  </span>
                  {boundCount > 0 ? (
                    <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-[11px] font-medium text-blue-600">
                      已绑定 {boundCount} 个
                    </span>
                  ) : null}
                </div>
                <p className="mt-1.5 text-xs leading-5 text-app-muted">{protocol.description}</p>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {protocol.allowed_api_formats.map((fmt) => (
                    <span key={fmt} className="rounded-md border border-app-border/70 bg-app-surface px-1.5 py-0.5 font-mono text-[11px] text-app-secondary">
                      {fmt}
                    </span>
                  ))}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onToggleBind(protocol)}
                className="shrink-0 rounded-lg border border-blue-400/50 bg-blue-500/10 px-3 py-1.5 text-xs font-medium text-blue-600 transition hover:bg-blue-500/20"
              >
                {isExpanded ? "收起" : "+ 绑定服务商"}
              </button>
            </div>

            {isExpanded ? (
              <div className="mt-3 space-y-3 border-t border-app-border/70 pt-3">
                {eligibleProviders.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-app-border/80 bg-app-surface px-3 py-2.5 text-xs leading-5 text-app-muted">
                    当前主 LLM 配置中暂无匹配该协议（{protocol.allowed_api_formats.join(" / ")}）的服务商，请先到 LLM 菜单添加。
                  </div>
                ) : (
                  <>
                    <div className="grid gap-3 sm:grid-cols-2">
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-app-muted">1. 选择服务商（按协议过滤）</span>
                        <select
                          value={selectedProvider?.provider_id ?? ""}
                          onChange={(event) => {
                            const nextProvider = eligibleProviders.find((item) => item.provider_id === event.target.value)
                            const nextBindings = nextProvider ? getEligibleBindingsForProvider(nextProvider, protocol) : []
                            onSelectProvider(event.target.value, nextBindings[0]?.id ?? "")
                          }}
                          className="h-9 w-full rounded-lg border border-app-border/80 bg-app-surface px-3 font-mono text-xs text-app-primary outline-none transition focus:border-blue-400/60"
                        >
                          {eligibleProviders.map((provider) => {
                            const count = getEligibleBindingsForProvider(provider, protocol).length
                            return (
                              <option key={provider.provider_id} value={provider.provider_id}>
                                {provider.provider_id}（{count} 个可选模型）
                              </option>
                            )
                          })}
                        </select>
                      </label>
                      <label className="block">
                        <span className="mb-1 block text-xs font-medium text-app-muted">2. 选择模型接入（按协议过滤）</span>
                        <select
                          value={selectedBindingId}
                          onChange={(event) => onSelectBinding(event.target.value)}
                          className="h-9 w-full rounded-lg border border-app-border/80 bg-app-surface px-3 font-mono text-xs text-app-primary outline-none transition focus:border-blue-400/60"
                        >
                          {eligibleBindings.map((binding) => (
                            <option key={binding.id} value={binding.id}>
                              {binding.id} · {binding.model_alias} · {binding.api_format}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] text-app-muted">
                        请确认所选服务商端点支持该官方联网能力；系统仅按协议过滤待选项，不自动扫描判断。
                      </span>
                      <button
                        type="button"
                        onClick={() => onConfirmBind(protocol)}
                        disabled={!selectedProvider || !selectedBindingId}
                        className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        添加到候选列表
                      </button>
                    </div>
                  </>
                )}
              </div>
            ) : null}
          </div>
        )
      })}
    </div>
  )
}

function WebCandidateEditorCard({
  candidate,
  index,
  rows,
  providers,
  protocols,
  onChange,
}: {
  candidate: WebCandidateRow
  index: number
  rows: WebCandidateRow[]
  providers: LlmProviderDefinition[]
  protocols: WebOfficialProtocol[]
  onChange: (rows: WebCandidateRow[]) => void
}) {
  const protocol = protocols.find((item) => item.id === candidate.protocol_id)
    ?? inferProtocolForCandidate(candidate, providers, protocols)
  const eligibleProviders = protocol ? getEligibleProvidersForProtocol(providers, protocol) : []
  const selectedProvider = providers.find((item) => item.provider_id === candidate.provider_id) ?? null
  const isProviderEligible = Boolean(
    selectedProvider && protocol && eligibleProviders.some((item) => item.provider_id === selectedProvider.provider_id),
  )
  const eligibleBindings = selectedProvider && protocol
    ? getEligibleBindingsForProvider(selectedProvider, protocol)
    : []
  const selectedBinding = eligibleBindings.find((item) => item.id === candidate.model_binding_id) ?? null

  const updateRow = (patch: Partial<WebCandidateRow>) =>
    onChange(rows.map((row) => (row.uiId === candidate.uiId ? { ...row, ...patch } : row)))

  const move = (direction: -1 | 1) => {
    const next = [...rows]
    const targetIndex = index + direction
    if (targetIndex < 0 || targetIndex >= next.length) return
    const current = next[index]
    next[index] = next[targetIndex]
    next[targetIndex] = current
    onChange(next)
  }

  return (
    <div className="rounded-xl border border-app-border/80 bg-app-surface-muted/90 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="rounded-full bg-app-selected px-2 py-0.5 font-mono text-xs text-app-secondary">#{index + 1}</span>
        {protocol ? (
          <span className="rounded-md border border-blue-400/40 bg-blue-500/10 px-2 py-0.5 text-[11px] font-medium text-blue-600">
            {protocol.name}
          </span>
        ) : (
          <span className="rounded-md border border-red-400/40 bg-red-500/10 px-2 py-0.5 text-[11px] text-red-600">
            未识别协议 ({candidate.protocol_id || "unknown"})
          </span>
        )}
        <input
          value={candidate.id}
          onChange={(event) => updateRow({ id: event.target.value })}
          className="h-8 min-w-[10rem] flex-1 rounded-lg border border-app-border/80 bg-app-surface px-3 font-mono text-xs text-app-primary outline-none focus:border-blue-400/60"
        />
        <label className="inline-flex items-center gap-2 text-xs text-app-secondary">
          <input type="checkbox" checked={candidate.enabled} onChange={(event) => updateRow({ enabled: event.target.checked })} />
          启用
        </label>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <select
          value={candidate.provider_id}
          onChange={(event) => {
            const nextProviderId = event.target.value
            const nextProvider = eligibleProviders.find((item) => item.provider_id === nextProviderId)
            const nextBindings = nextProvider && protocol ? getEligibleBindingsForProvider(nextProvider, protocol) : []
            const nextBindingId = nextBindings[0]?.id ?? ""
            updateRow({
              provider_id: nextProviderId,
              model_binding_id: nextBindingId,
              id: createUniqueWebCandidateId(nextProviderId, nextBindingId || "model", rows.filter((row) => row.uiId !== candidate.uiId)),
            })
          }}
          className="h-9 w-full rounded-lg border border-app-border/80 bg-app-surface px-3 font-mono text-xs text-app-primary outline-none transition focus:border-blue-400/60"
        >
          {!isProviderEligible ? (
            <option value={candidate.provider_id}>
              {candidate.provider_id}（当前不匹配该协议）
            </option>
          ) : null}
          {eligibleProviders.map((provider) => (
            <option key={provider.provider_id} value={provider.provider_id}>
              {provider.provider_id}
            </option>
          ))}
        </select>
        <select
          value={candidate.model_binding_id}
          onChange={(event) => {
            const nextBindingId = event.target.value
            updateRow({
              model_binding_id: nextBindingId,
              id: createUniqueWebCandidateId(candidate.provider_id, nextBindingId, rows.filter((row) => row.uiId !== candidate.uiId)),
            })
          }}
          className="h-9 w-full rounded-lg border border-app-border/80 bg-app-surface px-3 font-mono text-xs text-app-primary outline-none transition focus:border-blue-400/60"
        >
          {!selectedBinding ? (
            <option value={candidate.model_binding_id}>
              {candidate.model_binding_id}（模型不存在或协议不匹配）
            </option>
          ) : null}
          {eligibleBindings.map((binding) => (
            <option key={binding.id} value={binding.id}>
              {binding.id} · {binding.model_alias} · {binding.api_format}
            </option>
          ))}
        </select>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-app-muted">
        <div className="font-mono">
          {selectedBinding
            ? `${selectedProvider?.api_base_url ?? ""} · ${selectedBinding.model_alias} · ${selectedBinding.api_format}`
            : "当前候选未匹配到该协议下的可用服务商或模型接入项"}
        </div>
        <div className="flex gap-1">
          <button type="button" onClick={() => move(-1)} disabled={index === 0} className="rounded-md px-2 py-1 text-app-secondary hover:bg-app-selected disabled:cursor-not-allowed disabled:text-slate-400">上移</button>
          <button type="button" onClick={() => move(1)} disabled={index >= rows.length - 1} className="rounded-md px-2 py-1 text-app-secondary hover:bg-app-selected disabled:cursor-not-allowed disabled:text-slate-400">下移</button>
          <button type="button" onClick={() => onChange(rows.filter((row) => row.uiId !== candidate.uiId))} className="rounded-md px-2 py-1 text-red-500 hover:bg-red-500/10">删除</button>
        </div>
      </div>
    </div>
  )
}

function inferProtocolForCandidate(
  candidate: WebToolPolicyCandidate,
  providers: LlmProviderDefinition[],
  protocols: WebOfficialProtocol[],
): WebOfficialProtocol | undefined {
  if (candidate.protocol_id) {
    const byId = protocols.find((item) => item.id === candidate.protocol_id)
    if (byId) return byId
  }
  const provider = providers.find((item) => item.provider_id === candidate.provider_id)
  const binding = provider?.models.find((item) => item.id === candidate.model_binding_id)
  if (!binding) return undefined
  return protocols.find((item) => item.id === binding.api_format)
}

function webCandidateToRow(
  candidate: WebToolPolicyCandidate,
  providers: LlmProviderDefinition[],
  protocols: WebOfficialProtocol[],
): WebCandidateRow {
  const inferred = inferProtocolForCandidate(candidate, providers, protocols)
  return {
    ...candidate,
    protocol_id: candidate.protocol_id || inferred?.id || "",
    uiId: crypto.randomUUID(),
  }
}

function normalizeWebCandidates(
  rows: WebCandidateRow[],
  providers: LlmProviderDefinition[],
  protocols: WebOfficialProtocol[],
): WebToolPolicyCandidate[] {
  return rows.map((row) => {
    const id = row.id.trim()
    const providerId = row.provider_id.trim()
    const bindingId = row.model_binding_id.trim()
    const protocolId = (row.protocol_id || "").trim()
    if (!id) throw new Error("候选 ID 不能为空")
    if (!protocolId) throw new Error(`候选 ${id} 缺少官方联网协议`)
    const protocol = protocols.find((item) => item.id === protocolId)
    if (!protocol) throw new Error(`候选 ${id} 引用了不支持的官方联网协议: ${protocolId}`)
    if (!providerId || !bindingId) throw new Error("候选服务商和模型接入项不能为空")
    const provider = providers.find((item) => item.provider_id === providerId)
    const binding = provider?.models.find((item) => item.id === bindingId)
    if (!provider || !binding) {
      throw new Error(`候选 ${id} 指向的服务商或模型接入项不存在`)
    }
    if (!protocol.allowed_api_formats.includes(binding.api_format)) {
      throw new Error(`候选 ${id} 的模型协议 (${binding.api_format}) 与官方联网协议 ${protocol.name} 不兼容`)
    }
    return {
      id,
      provider_id: providerId,
      model_binding_id: bindingId,
      enabled: row.enabled,
      protocol_id: protocol.id,
    }
  })
}

function createUniqueWebCandidateId(providerId: string, bindingId: string, rows: WebCandidateRow[]): string {
  const base = normalizeId(`web_${providerId}_${bindingId}`)
  const existing = new Set(rows.map((row) => row.id))
  if (!existing.has(base)) return base
  for (let index = 2; index < 1000; index += 1) {
    const candidate = `${base}_${index}`
    if (!existing.has(candidate)) return candidate
  }
  return `${base}_${Date.now()}`
}

function normalizeId(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9_]+/g, "_").replace(/^_+|_+$/g, "")
  return normalized || "candidate"
}

function errorToText(error: unknown): string {
  if (!error) return ""
  if (error instanceof Error && error.message) return error.message
  return String(error)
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
      <span className="text-xs text-app-muted">{data.group}</span>
      {data.public && <Badge tone="green">public</Badge>}
      {data.always_enabled && <Badge tone="green">always enabled</Badge>}
    </>
  )
}

function ToolDetailContent({ data }: { data: ToolDetail }) {
  return (
    <div className="space-y-5 pb-8">
      <InfoSection title="描述">
        <div className="text-sm leading-relaxed text-app-secondary">{data.description}</div>
      </InfoSection>
      {data.wiki && (
        <InfoSection title="Wiki">
          <div className="whitespace-pre-wrap text-sm leading-relaxed text-app-secondary">{data.wiki}</div>
        </InfoSection>
      )}
      <InfoSection title="Allowed Loop Decisions">
        <div className="flex flex-wrap gap-1.5">
          {data.allowed_loop_decisions.map((decision) => (
            <span key={decision} className="rounded bg-app-selected px-2 py-0.5 font-mono text-xs text-app-secondary">{decision}</span>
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
                active ? "border-blue-200 bg-blue-50 text-blue-700" : "border-app-border/80 bg-app-surface/80 text-app-muted hover:bg-app-surface-hover hover:text-app-secondary",
              ].join(" ")}
            >
              {platform}
            </button>
          )
        })}
      </div>
      <pre className="overflow-auto rounded border border-app-border/80 bg-app-surface-muted p-3 font-mono text-xs leading-relaxed text-app-secondary">{JSON.stringify(schemas[selectedPlatform], null, 2)}</pre>
    </div>
  )
}

function InfoSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <div className="mb-1 text-xs font-medium text-app-muted">{title}</div>
      {children}
    </section>
  )
}
