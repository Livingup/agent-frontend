import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { getToolDetail, listTools, type ToolDetail, type ToolSummary } from "@/features/studio/studioApi"
import {
  getImageGenerationSettings,
  listLlmProviders,
  listLlmExecutionPolicies,
  saveLlmExecutionPolicy,
  saveLlmProvider,
  updateImageGenerationSettings,
  type ImageGenerationSettings,
  type LlmExecutionPolicy,
  type LlmExecutionPolicyBody,
  type LlmProviderDefinition,
  type LlmProviderDefinitionBody,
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

type ToolsTab = "list" | "image_generation"

const IMAGE_GENERATION_SETTINGS_QUERY_KEY = ["tools", "image-generation-settings"] as const
const LLM_PROVIDERS_QUERY_KEY = ["llm-registry", "providers"] as const
const LLM_POLICIES_QUERY_KEY = ["llm-registry", "execution-policies"] as const
const IMAGE_API_FORMAT = "openai_images_generations"
const IMAGE_MODEL_ID = "gpt-image-2"
const DEFAULT_IMAGE_REQUEST_PARAMS_TEXT = JSON.stringify({ size: "1024x1024", quality: "auto", output_format: "png" }, null, 2)
const DEFAULT_IMAGE_PROVIDER_ID = "openai_images"
const DEFAULT_IMAGE_POLICY_GROUP_ID = "image_generation"
const DEFAULT_IMAGE_API_BASE_URL = "https://api.openai.com/v1"
const DEFAULT_IMAGE_RETRY = {
  max_retries_per_key: 3,
  initial_delay_seconds: 1,
  max_delay_seconds: 30,
  retryable_status_codes: [429, 500, 502, 503, 504],
}

type ImageBindingInfo = {
  provider: LlmProviderDefinition
  binding: LlmProviderDefinition["models"][number]
}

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
  const settingsQuery = useQuery({ queryKey: IMAGE_GENERATION_SETTINGS_QUERY_KEY, queryFn: getImageGenerationSettings })
  const providersQuery = useQuery({ queryKey: LLM_PROVIDERS_QUERY_KEY, queryFn: listLlmProviders })
  const policiesQuery = useQuery({ queryKey: LLM_POLICIES_QUERY_KEY, queryFn: listLlmExecutionPolicies })
  const [providerId, setProviderId] = useState(DEFAULT_IMAGE_PROVIDER_ID)
  const [apiBaseUrl, setApiBaseUrl] = useState(DEFAULT_IMAGE_API_BASE_URL)
  const [apiKey, setApiKey] = useState("")
  const [bindingId, setBindingId] = useState(IMAGE_MODEL_ID)
  const [modelAlias, setModelAlias] = useState(IMAGE_MODEL_ID)
  const [policyId, setPolicyId] = useState(DEFAULT_IMAGE_POLICY_GROUP_ID)
  const [paramsText, setParamsText] = useState("{}")
  const [jsonError, setJsonError] = useState<string | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: async () => {
      const params = parseRequestParams(paramsText)
      const normalizedProviderId = providerId.trim()
      const normalizedApiBaseUrl = apiBaseUrl.trim()
      const normalizedApiKey = apiKey.trim()
      const normalizedBindingId = bindingId.trim()
      const normalizedModelAlias = modelAlias.trim()
      const normalizedPolicyId = policyId.trim()
      if (!normalizedProviderId) throw new Error("服务商 ID 不能为空")
      if (!normalizedApiBaseUrl) throw new Error("API Base URL 不能为空")
      if (!normalizedApiKey) throw new Error("API Key 不能为空；可以填写 ${OPENAI_API_KEY} 这类环境变量引用")
      if (!normalizedBindingId) throw new Error("模型接入项 ID 不能为空")
      if (!normalizedModelAlias) throw new Error("模型别名不能为空")
      if (!normalizedPolicyId) throw new Error("执行策略 ID 不能为空")

      const existingProvider = providersQuery.data?.find((provider) => provider.provider_id === normalizedProviderId) ?? null
      const providerBody = buildImageProviderBody({
        existingProvider,
        apiBaseUrl: normalizedApiBaseUrl,
        apiKey: normalizedApiKey,
        bindingId: normalizedBindingId,
        modelAlias: normalizedModelAlias,
      })
      await saveLlmProvider(normalizedProviderId, providerBody)

      const existingPolicy = policiesQuery.data?.find((policy) => policy.policy_group_id === normalizedPolicyId) ?? null
      const policyBody = buildImagePolicyBody({
        existingPolicy,
        providerId: normalizedProviderId,
        bindingId: normalizedBindingId,
      })
      await saveLlmExecutionPolicy(normalizedPolicyId, policyBody)

      return updateImageGenerationSettings({
        llm_policy_group_id: normalizedPolicyId,
        default_request_params: params,
      })
    },
    onSuccess: (next) => {
      queryClient.setQueryData(IMAGE_GENERATION_SETTINGS_QUERY_KEY, next)
      queryClient.invalidateQueries({ queryKey: LLM_PROVIDERS_QUERY_KEY })
      queryClient.invalidateQueries({ queryKey: LLM_POLICIES_QUERY_KEY })
      setSavedAt(new Date().toLocaleTimeString())
    },
  })

  useEffect(() => {
    if (!settingsQuery.data || !providersQuery.data || !policiesQuery.data) return
    const inferred = inferImageGenerationConfig({
      settings: settingsQuery.data,
      providers: providersQuery.data,
      policies: policiesQuery.data,
    })
    setProviderId(inferred.providerId)
    setApiBaseUrl(inferred.apiBaseUrl)
    setApiKey(inferred.apiKey)
    setBindingId(inferred.bindingId)
    setModelAlias(inferred.modelAlias)
    setPolicyId(inferred.policyId)
    setParamsText(JSON.stringify(settingsQuery.data.default_request_params ?? {}, null, 2))
    setJsonError(null)
    setLocalError(null)
  }, [settingsQuery.data, providersQuery.data, policiesQuery.data])

  const imageBindings = useMemo(() => collectImageBindings(providersQuery.data ?? []), [providersQuery.data])
  const selectedPolicy = useMemo(() => (policiesQuery.data ?? []).find((policy) => policy.policy_group_id === policyId) ?? null, [policiesQuery.data, policyId])
  const hasQueryError = Boolean(settingsQuery.error || providersQuery.error || policiesQuery.error)
  const isLoading = settingsQuery.isLoading || providersQuery.isLoading || policiesQuery.isLoading
  const canSave = !isLoading && !hasQueryError && !mutation.isPending

  const handleSave = () => {
    try {
      parseRequestParams(paramsText)
    } catch (error) {
      setJsonError(error instanceof Error ? error.message : "JSON 格式错误")
      return
    }
    setJsonError(null)
    setLocalError(null)
    mutation.mutate(undefined, {
      onError: (error) => setLocalError(errorToText(error)),
    })
  }

  return (
    <div className="h-full overflow-auto bg-[#0f1115] px-6 py-6 text-slate-100">
      <div className="mx-auto max-w-6xl space-y-5">
        <div className="flex flex-col gap-4 rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.06] to-white/[0.02] p-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <div className="mb-2 font-mono text-xs uppercase tracking-[0.2em] text-blue-300">generate_image</div>
            <h2 className="text-2xl font-semibold tracking-tight">图片生成工具</h2>
            <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
              这里直接配置图片生成服务商、OpenAI Images 模型接入项、图片生成执行策略，以及 generate_image 工具默认请求参数。
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-2 font-mono text-xs text-slate-400">
            {IMAGE_API_FORMAT}
          </div>
        </div>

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

        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,24rem)]">
          <ImageGenerationStatusCard data={settingsQuery.data ?? null} loading={isLoading} />
          <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
            <div className="text-xs font-medium text-slate-500">调用链路</div>
            <div className="mt-3 space-y-2 font-mono text-xs text-slate-300">
              <div className="rounded-lg bg-black/25 px-3 py-2">Agent tool: generate_image</div>
              <div className="rounded-lg bg-black/25 px-3 py-2">Provider: {providerId || "未设置"}</div>
              <div className="rounded-lg bg-black/25 px-3 py-2">Binding: {bindingId || "未设置"} / {modelAlias || "未设置"}</div>
              <div className="rounded-lg bg-black/25 px-3 py-2">Policy: {policyId || "未设置"}</div>
              <div className="rounded-lg bg-black/25 px-3 py-2">Output: file resource image cards</div>
            </div>
          </section>
        </div>

        <div className="grid gap-5 xl:grid-cols-[minmax(20rem,28rem)_minmax(20rem,28rem)_1fr]">
          <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-blue-300">1. 服务商设置</div>
                <h3 className="mt-1 text-lg font-semibold">OpenAI Images Provider</h3>
              </div>
              <span className="rounded-full border border-white/10 bg-black/30 px-2 py-1 text-xs text-slate-400">{imageBindings.length} 个图片接入</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              服务商承载 base URL、API Key、默认重试和模型接入项。API Key 可以直接填密钥，也可以填 ${"${OPENAI_API_KEY}"} 这种环境变量引用。
            </p>
            <div className="mt-4 space-y-3">
              <SettingsTextField label="服务商 ID" value={providerId} onChange={setProviderId} mono disabled={isLoading} />
              <SettingsTextField label="API Base URL" value={apiBaseUrl} onChange={setApiBaseUrl} mono disabled={isLoading} />
              <SettingsTextField label="API Key / 环境变量引用" value={apiKey} onChange={setApiKey} mono disabled={isLoading} placeholder="${OPENAI_API_KEY}" />
            </div>
          </section>

          <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-blue-300">2. 模型接入项</div>
                <h3 className="mt-1 text-lg font-semibold">gpt-image-2 Binding</h3>
              </div>
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              模型定义是内置的 {IMAGE_MODEL_ID}；这里配置服务商模型接入项，实际请求里的 model 来自模型别名。
            </p>
            <div className="mt-4 space-y-3">
              <SettingsTextField label="模型接入项 ID" value={bindingId} onChange={setBindingId} mono disabled={isLoading} />
              <SettingsTextField label="模型定义 ID" value={IMAGE_MODEL_ID} onChange={() => undefined} mono disabled />
              <SettingsTextField label="请求模型别名" value={modelAlias} onChange={setModelAlias} mono disabled={isLoading} />
              <div className="rounded-lg border border-white/10 bg-black/20 px-3 py-2 font-mono text-xs text-slate-300">api_format: {IMAGE_API_FORMAT}</div>
            </div>
          </section>

          <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-blue-300">3. 服务商策略设置</div>
                <h3 className="mt-1 text-lg font-semibold">图片生成执行策略</h3>
              </div>
              <span className="rounded-full border border-white/10 bg-black/30 px-2 py-1 text-xs text-slate-400">{(policiesQuery.data ?? []).length} 个策略</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              generate_image 工具只保存一个 policy_group_id。这个策略的候选会指向上面配置的服务商和模型接入项。
            </p>
            <div className="mt-4 space-y-3">
              <SettingsTextField label="执行策略 ID" value={policyId} onChange={setPolicyId} mono disabled={isLoading} />
              <SelectedPolicyPreview policy={selectedPolicy} providerId={providerId} bindingId={bindingId} />
            </div>
          </section>
        </div>

        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-blue-300">4. 默认请求参数</div>
              <h3 className="mt-1 text-lg font-semibold">OpenAI Images 参数 JSON</h3>
            </div>
            <div className="flex gap-2">
              <button type="button" onClick={() => setParamsText(DEFAULT_IMAGE_REQUEST_PARAMS_TEXT)} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/[0.06]">
                填入常用默认值
              </button>
              <button type="button" onClick={() => setParamsText("{}")} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-white/[0.06]">
                清空为 {"{}"}
              </button>
            </div>
          </div>
          <p className="mt-2 text-sm leading-6 text-slate-500">
            这些参数会和单次工具调用参数合并。工具会忽略 model、stream、partial_images，模型只来自上面的模型接入项。
          </p>
          <div className="grid gap-4 lg:grid-cols-[1fr_minmax(16rem,22rem)]">
            <textarea
              value={paramsText}
              onChange={(event) => {
                setParamsText(event.target.value)
                setJsonError(null)
                setSavedAt(null)
              }}
              spellCheck={false}
              className={[
                "mt-4 min-h-56 w-full resize-y rounded-xl border bg-black/35 p-4 font-mono text-xs leading-relaxed text-slate-200 outline-none transition focus:border-blue-400/60",
                jsonError ? "border-red-400/70" : "border-white/10",
              ].join(" ")}
            />
            <div className="mt-4 space-y-2 text-xs text-slate-500">
              <div className="rounded-lg bg-black/20 px-3 py-2">prompt 最大 32000 字符</div>
              <div className="rounded-lg bg-black/20 px-3 py-2">gpt-image-2 支持任意 WIDTHxHEIGHT，宽高需可被 16 整除</div>
              <div className="rounded-lg bg-black/20 px-3 py-2">建议默认：size 1024x1024、quality auto、output_format png</div>
            </div>
          </div>
          {jsonError ? <div className="mt-3 rounded-lg border border-red-400/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">{jsonError}</div> : null}
        </section>

        <section className="sticky bottom-0 rounded-2xl border border-white/10 bg-[#111416]/95 p-4 shadow-2xl shadow-black/30 backdrop-blur">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-slate-400">
              {savedAt ? <span className="text-emerald-300">已保存服务商、模型接入、执行策略和工具设置，时间 {savedAt}</span> : "保存后立即影响后续 generate_image 工具调用。"}
              {localError || mutation.error ? <span className="ml-0 block text-red-300 sm:ml-3 sm:inline">{localError || errorToText(mutation.error)}</span> : null}
            </div>
            <button
              type="button"
              onClick={handleSave}
              disabled={!canSave}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mutation.isPending ? "保存中..." : "保存服务商与图片生成策略"}
            </button>
          </div>
        </section>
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
    providersError ? { label: "LLM 服务商接口", endpoint: "/api/llm-registry/providers", error: providersError } : null,
    policiesError ? { label: "LLM 执行策略接口", endpoint: "/api/llm-registry/execution-policies", error: policiesError } : null,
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
          <div key={item.endpoint} className="rounded-lg bg-black/25 px-3 py-2">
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
      <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <div className="text-xs font-medium text-slate-500">当前状态</div>
        <div className="mt-3 text-sm text-slate-400">正在读取图片生成配置...</div>
      </section>
    )
  }
  if (!data) {
    return (
      <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
        <div className="text-xs font-medium text-slate-500">当前状态</div>
        <div className="mt-3 text-sm text-slate-400">暂无配置数据。</div>
      </section>
    )
  }
  const ok = data.llm_policy_group_status === "ok"
  const unset = data.llm_policy_group_status === "unset"
  const toneClass = ok
    ? "border-emerald-400/25 bg-emerald-500/10 text-emerald-100"
    : unset
      ? "border-amber-400/25 bg-amber-500/10 text-amber-100"
      : "border-red-400/25 bg-red-500/10 text-red-100"
  const statusLabel = ok ? "可用" : unset ? "未配置" : data.llm_policy_group_status
  return (
    <section className={["rounded-2xl border p-4", toneClass].join(" ")}>
      <div className="text-xs font-medium opacity-75">当前状态</div>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <span className="text-lg font-semibold">{statusLabel}</span>
        {data.llm_policy_group_id ? <span className="rounded-full bg-black/20 px-2 py-0.5 font-mono text-xs">{data.llm_policy_group_id}</span> : null}
      </div>
      {data.llm_policy_group_status_message ? <div className="mt-2 text-sm leading-6 opacity-80">{data.llm_policy_group_status_message}</div> : null}
      <div className="mt-3 grid gap-2 text-xs opacity-70 sm:grid-cols-2">
        <div>默认参数：{Object.keys(data.default_request_params ?? {}).length} 项</div>
        <div>更新时间：{data.updated_at ? new Date(data.updated_at).toLocaleString() : "从未保存"}</div>
      </div>
    </section>
  )
}

function SelectedPolicyPreview({ policy, providerId, bindingId }: { policy: LlmExecutionPolicy | null; providerId: string; bindingId: string }) {
  if (!policy) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-white/10 bg-black/20 p-4 text-sm text-slate-500">
        保存时会创建该图片生成执行策略，并将候选指向 {providerId || "provider"}/{bindingId || "binding"}。
      </div>
    )
  }
  return (
    <div className="mt-4 rounded-xl border border-white/10 bg-black/20 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-sm text-slate-100">{policy.policy_group_id}</span>
        <span className="rounded-full border border-white/10 px-2 py-0.5 text-xs text-slate-400">{policy.group || "default"}</span>
        <span className={policy.enabled ? "text-xs text-emerald-300" : "text-xs text-red-300"}>{policy.enabled ? "enabled" : "disabled"}</span>
      </div>
      {policy.name ? <div className="mt-2 text-sm text-slate-300">{policy.name}</div> : null}
      <div className="mt-3 space-y-1.5">
        {policy.candidates.length === 0 ? (
          <div className="text-xs text-amber-300">该策略没有候选模型。</div>
        ) : (
          policy.candidates.slice(0, 5).map((candidate) => (
            <div key={candidate.id} className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.04] px-2.5 py-2 font-mono text-xs text-slate-300">
              <span className="min-w-0 truncate">{candidate.provider_id}/{candidate.model_binding_id}</span>
              <span className={candidate.enabled ? "text-emerald-300" : "text-slate-500"}>{candidate.enabled ? "on" : "off"}</span>
            </div>
          ))
        )}
        {policy.candidates.length > 5 ? <div className="text-xs text-slate-500">还有 {policy.candidates.length - 5} 个候选未显示。</div> : null}
      </div>
    </div>
  )
}

function SettingsTextField({
  label,
  value,
  onChange,
  mono = false,
  disabled = false,
  placeholder,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  mono?: boolean
  disabled?: boolean
  placeholder?: string
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-medium text-slate-500">{label}</span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        disabled={disabled}
        placeholder={placeholder}
        className={[
          "h-9 w-full rounded-lg border border-white/10 bg-black/30 px-3 text-sm text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-blue-400/60 disabled:cursor-not-allowed disabled:text-slate-500 disabled:opacity-70",
          mono ? "font-mono" : "",
        ].join(" ")}
      />
    </label>
  )
}

function parseRequestParams(text: string): Record<string, unknown> {
  const parsed = JSON.parse(text || "{}")
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("默认请求参数必须是 JSON 对象")
  }
  return parsed as Record<string, unknown>
}

function collectImageBindings(providers: LlmProviderDefinition[]): ImageBindingInfo[] {
  return providers.flatMap((provider) =>
    provider.models
      .filter((binding) => binding.api_format === IMAGE_API_FORMAT)
      .map((binding) => ({ provider, binding })),
  )
}

function inferImageGenerationConfig({
  settings,
  providers,
  policies,
}: {
  settings: ImageGenerationSettings
  providers: LlmProviderDefinition[]
  policies: LlmExecutionPolicy[]
}) {
  const policy = settings.llm_policy_group_id ? policies.find((item) => item.policy_group_id === settings.llm_policy_group_id) : null
  const candidate = policy?.candidates.find((item) => item.enabled) ?? policy?.candidates[0] ?? null
  const provider = candidate ? providers.find((item) => item.provider_id === candidate.provider_id) ?? null : null
  const binding = provider && candidate ? provider.models.find((item) => item.id === candidate.model_binding_id) ?? null : null
  const fallbackImageBinding = collectImageBindings(providers)[0] ?? null
  const inferredProvider = provider ?? fallbackImageBinding?.provider ?? null
  const inferredBinding = binding ?? fallbackImageBinding?.binding ?? null
  return {
    providerId: inferredProvider?.provider_id ?? DEFAULT_IMAGE_PROVIDER_ID,
    apiBaseUrl: inferredProvider?.api_base_url ?? DEFAULT_IMAGE_API_BASE_URL,
    apiKey: inferredProvider?.api_keys[0]?.key ?? "",
    bindingId: inferredBinding?.id ?? IMAGE_MODEL_ID,
    modelAlias: inferredBinding?.model_alias ?? IMAGE_MODEL_ID,
    policyId: settings.llm_policy_group_id ?? policy?.policy_group_id ?? DEFAULT_IMAGE_POLICY_GROUP_ID,
  }
}

function buildImageProviderBody({
  existingProvider,
  apiBaseUrl,
  apiKey,
  bindingId,
  modelAlias,
}: {
  existingProvider: LlmProviderDefinition | null
  apiBaseUrl: string
  apiKey: string
  bindingId: string
  modelAlias: string
}): LlmProviderDefinitionBody {
  const existingModels = existingProvider?.models.filter((binding) => binding.id !== bindingId) ?? []
  return {
    group: existingProvider?.group || "image_generation",
    api_base_url: apiBaseUrl,
    custom_headers: existingProvider?.custom_headers ?? {},
    api_keys: [{ key: apiKey, name: "image_generation" }],
    retry: existingProvider?.retry ?? DEFAULT_IMAGE_RETRY,
    models: [
      ...existingModels,
      {
        id: bindingId,
        model_id: IMAGE_MODEL_ID,
        model_alias: modelAlias,
        api_format: IMAGE_API_FORMAT,
        tool_choice: null,
        thinking: null,
        custom_request_params: null,
        api_base_url: null,
        custom_headers: {},
        api_keys: [],
      },
    ],
  }
}

function buildImagePolicyBody({
  existingPolicy,
  providerId,
  bindingId,
}: {
  existingPolicy: LlmExecutionPolicy | null
  providerId: string
  bindingId: string
}): LlmExecutionPolicyBody {
  const candidateId = `${providerId}-${bindingId}`.replace(/[^A-Za-z0-9_.-]/g, "-").slice(0, 128)
  return {
    name: existingPolicy?.name ?? "图片生成",
    description: existingPolicy?.description ?? "generate_image 工具使用的图片生成服务商策略。",
    group: existingPolicy?.group || "image_generation",
    enabled: true,
    unsupported_input_modality_strategy: existingPolicy?.unsupported_input_modality_strategy || "degrade",
    candidates: [
      {
        id: candidateId || "image-generation-candidate",
        provider_id: providerId,
        model_binding_id: bindingId,
        enabled: true,
      },
    ],
  }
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
