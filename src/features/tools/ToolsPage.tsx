import { useEffect, useMemo, useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"

import { LlmRegistryManager, type ActiveResource, type LlmRegistryApi } from "@/features/llm/LlmPage"
import { getToolDetail, listTools, type ToolDetail, type ToolSummary } from "@/features/studio/studioApi"
import {
  deleteImageGenerationLlmExecutionPolicy,
  deleteImageGenerationLlmModel,
  deleteImageGenerationLlmProvider,
  getImageGenerationSettings,
  getImageGenerationLlmRegistryMetadata,
  listImageGenerationLlmExecutionPolicies,
  listImageGenerationLlmModels,
  listImageGenerationLlmProviders,
  saveImageGenerationLlmExecutionPolicy,
  saveImageGenerationLlmModel,
  saveImageGenerationLlmProvider,
  updateImageGenerationSettings,
  type ImageGenerationSettings,
  type LlmExecutionPolicy,
  type LlmProviderDefinition,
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
type ImageGenerationSettingsSubTab = "runtime" | ActiveResource

const IMAGE_GENERATION_SETTINGS_QUERY_KEY = ["tools", "image-generation-settings"] as const
const IMAGE_GENERATION_LLM_QUERY_KEY_PREFIX = ["image-generation", "llm-registry"] as const
const IMAGE_GENERATION_LLM_PROVIDERS_QUERY_KEY = [...IMAGE_GENERATION_LLM_QUERY_KEY_PREFIX, "providers"] as const
const IMAGE_GENERATION_LLM_POLICIES_QUERY_KEY = [...IMAGE_GENERATION_LLM_QUERY_KEY_PREFIX, "execution-policies"] as const
const IMAGE_API_FORMAT = "openai_images_generations"
const IMAGE_MODEL_ID = "gpt-image-2"
const DEFAULT_IMAGE_REQUEST_PARAMS_TEXT = JSON.stringify({ size: "1024x1024", quality: "auto", output_format: "png" }, null, 2)

const IMAGE_GENERATION_LLM_REGISTRY_API: LlmRegistryApi = {
  queryKeyPrefix: IMAGE_GENERATION_LLM_QUERY_KEY_PREFIX,
  getMetadata: getImageGenerationLlmRegistryMetadata,
  listModels: listImageGenerationLlmModels,
  listProviders: listImageGenerationLlmProviders,
  listExecutionPolicies: listImageGenerationLlmExecutionPolicies,
  saveModel: saveImageGenerationLlmModel,
  deleteModel: deleteImageGenerationLlmModel,
  saveProvider: saveImageGenerationLlmProvider,
  deleteProvider: deleteImageGenerationLlmProvider,
  saveExecutionPolicy: saveImageGenerationLlmExecutionPolicy,
  deleteExecutionPolicy: deleteImageGenerationLlmExecutionPolicy,
  allowCodexOAuth: false,
  unsupportedInputModalityStrategies: ["skip_candidate"],
  defaultUnsupportedInputModalityStrategy: "skip_candidate",
  unsupportedInputModalityStrategyLabels: {
    skip_candidate: "不降级（不兼容则失败）",
  },
}

type ImageBindingInfo = {
  provider: LlmProviderDefinition
  binding: LlmProviderDefinition["models"][number]
}

type ImagePolicyInfo = {
  policy: LlmExecutionPolicy
  candidates: Array<{
    candidate: LlmExecutionPolicy["candidates"][number]
    imageBinding: ImageBindingInfo | null
  }>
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
  const [activeSubTab, setActiveSubTab] = useState<ImageGenerationSettingsSubTab>("runtime")
  return (
    <div className="flex h-full min-h-0 flex-col bg-[#0f1115] text-slate-100">
      <div className="border-b border-white/10 px-6 pt-4">
        <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <div className="mb-1 font-mono text-xs uppercase tracking-[0.2em] text-blue-300">generate_image</div>
            <h2 className="text-2xl font-semibold tracking-tight">图片生成工具配置</h2>
            <p className="mt-1 max-w-4xl text-sm leading-6 text-slate-400">
              图片生成工具使用独立的图片生成 LLM 配置数据域；服务商、模型和策略的交互结构与业务 Agent LLM 配置一致，但不会混入业务 Agent 的 LLM Registry。
            </p>
          </div>
          <div className="rounded-xl border border-white/10 bg-black/20 px-3 py-2 font-mono text-xs text-slate-400">
            {IMAGE_API_FORMAT}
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
          <LlmRegistryManager resource={activeSubTab} registryApi={IMAGE_GENERATION_LLM_REGISTRY_API} />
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
        active ? "border-white/10 border-b-[#0f1115] bg-[#0f1115] text-slate-100" : "border-transparent text-slate-500 hover:bg-white/[0.04] hover:text-slate-300",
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
  const [paramsText, setParamsText] = useState("{}")
  const [jsonError, setJsonError] = useState<string | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const mutation = useMutation({
    mutationFn: async () => {
      const params = parseRequestParams(paramsText)
      const normalizedPolicyId = policyId.trim()
      if (!normalizedPolicyId) throw new Error("执行策略 ID 不能为空")
      return updateImageGenerationSettings({
        llm_policy_group_id: normalizedPolicyId,
        default_request_params: params,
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
    setParamsText(JSON.stringify(settingsQuery.data.default_request_params ?? {}, null, 2))
    setJsonError(null)
    setLocalError(null)
  }, [settingsQuery.data])

  const imageBindings = useMemo(() => collectImageBindings(providersQuery.data ?? []), [providersQuery.data])
  const selectedPolicy = useMemo(() => (policiesQuery.data ?? []).find((policy) => policy.policy_group_id === policyId) ?? null, [policiesQuery.data, policyId])
  const imagePolicies = useMemo(() => collectImagePolicies(policiesQuery.data ?? [], imageBindings), [imageBindings, policiesQuery.data])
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
              <div className="rounded-lg bg-black/25 px-3 py-2">Registry: image-generation dedicated LLM registry</div>
              <div className="rounded-lg bg-black/25 px-3 py-2">Policy: {policyId || "未设置"}</div>
              <div className="rounded-lg bg-black/25 px-3 py-2">Output: file resource image cards</div>
            </div>
          </section>
        </div>

        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-blue-300">图片生成 LLM 服务商</div>
                <h3 className="mt-1 text-lg font-semibold">专用 Provider / Model Binding</h3>
              </div>
              <span className="rounded-full border border-white/10 bg-black/30 px-2 py-1 text-xs text-slate-400">{imageBindings.length} 个图片接入</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              图片生成服务商、API Key、重试、模型接入项由本页“服务商 / 模型”子 tab 维护，数据写入图片生成专用 registry。
            </p>
            <ImageBindingList bindings={imageBindings} />
          </section>

          <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xs font-medium text-blue-300">图片生成服务商策略</div>
                <h3 className="mt-1 text-lg font-semibold">Tool Policy Binding</h3>
              </div>
              <span className="rounded-full border border-white/10 bg-black/30 px-2 py-1 text-xs text-slate-400">{(policiesQuery.data ?? []).length} 个策略</span>
            </div>
            <p className="mt-2 text-sm leading-6 text-slate-500">
              generate_image 只保存当前使用的图片生成专用 policy_group_id；策略候选由“服务商策略”子 tab 维护。
            </p>
            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-medium text-slate-500">工具使用的执行策略</span>
                <select
                  value={policyId}
                  onChange={(event) => {
                    setPolicyId(event.target.value)
                    setSavedAt(null)
                  }}
                  disabled={isLoading}
                  className="h-9 w-full rounded-lg border border-white/10 bg-black/30 px-3 font-mono text-sm text-slate-100 outline-none transition focus:border-blue-400/60 disabled:cursor-not-allowed disabled:text-slate-500 disabled:opacity-70"
                >
                  <option value="">未选择</option>
                  {(policiesQuery.data ?? []).map((policy) => (
                    <option key={policy.policy_group_id} value={policy.policy_group_id}>{policy.policy_group_id}</option>
                  ))}
                </select>
              </label>
              <SelectedPolicyPreview policy={selectedPolicy} imageBindings={imageBindings} />
              <ImagePolicyList policies={imagePolicies} />
            </div>
          </section>
        </div>

        <section className="rounded-2xl border border-white/10 bg-white/[0.03] p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="text-xs font-medium text-blue-300">默认请求参数</div>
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
              {savedAt ? <span className="text-emerald-300">已保存工具运行设置，时间 {savedAt}</span> : "保存后立即影响后续 generate_image 工具调用。"}
              {localError || mutation.error ? <span className="ml-0 block text-red-300 sm:ml-3 sm:inline">{localError || errorToText(mutation.error)}</span> : null}
            </div>
            <button
              type="button"
              onClick={handleSave}
              disabled={!canSave}
              className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {mutation.isPending ? "保存中..." : "保存工具运行设置"}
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

function SelectedPolicyPreview({ policy, imageBindings }: { policy: LlmExecutionPolicy | null; imageBindings: ImageBindingInfo[] }) {
  if (!policy) {
    return (
      <div className="mt-4 rounded-xl border border-dashed border-white/10 bg-black/20 p-4 text-sm text-slate-500">
        尚未选择图片生成执行策略。请先在“服务商策略”子 tab 中创建策略，再回到这里绑定给 generate_image。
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
          policy.candidates.slice(0, 5).map((candidate) => {
            const imageBinding = findImageBinding(imageBindings, candidate.provider_id, candidate.model_binding_id)
            return (
              <div key={candidate.id} className="flex items-center justify-between gap-3 rounded-lg bg-white/[0.04] px-2.5 py-2 font-mono text-xs text-slate-300">
                <span className="min-w-0 truncate">{candidate.provider_id}/{candidate.model_binding_id}</span>
                <span className={candidate.enabled && imageBinding ? "text-emerald-300" : candidate.enabled ? "text-amber-300" : "text-slate-500"}>{candidate.enabled ? (imageBinding ? "image" : "missing") : "off"}</span>
              </div>
            )
          })
        )}
        {policy.candidates.length > 5 ? <div className="text-xs text-slate-500">还有 {policy.candidates.length - 5} 个候选未显示。</div> : null}
      </div>
    </div>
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

function collectImagePolicies(policies: LlmExecutionPolicy[], imageBindings: ImageBindingInfo[]): ImagePolicyInfo[] {
  return policies.map((policy) => ({
    policy,
    candidates: policy.candidates.map((candidate) => ({
      candidate,
      imageBinding: findImageBinding(imageBindings, candidate.provider_id, candidate.model_binding_id),
    })),
  }))
}

function findImageBinding(imageBindings: ImageBindingInfo[], providerId: string, bindingId: string) {
  return imageBindings.find((item) => item.provider.provider_id === providerId && item.binding.id === bindingId) ?? null
}

function ImageBindingList({ bindings }: { bindings: ImageBindingInfo[] }) {
  if (!bindings.length) {
    return <div className="mt-4 rounded-xl border border-dashed border-white/10 bg-black/20 p-4 text-sm text-slate-500">暂无图片生成模型接入项。请在“服务商”子 tab 中新增 provider，并添加 api_format 为 {IMAGE_API_FORMAT} 的模型接入项。</div>
  }
  return (
    <div className="mt-4 space-y-2">
      {bindings.slice(0, 8).map(({ provider, binding }) => (
        <div key={`${provider.provider_id}:${binding.id}`} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2 font-mono text-xs text-slate-200">
            <span>{provider.provider_id}</span>
            <span className="text-slate-600">/</span>
            <span>{binding.id}</span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-slate-500">
            <span>model_id {binding.model_id}</span>
            <span>alias {binding.model_alias}</span>
            <span>{provider.api_base_url}</span>
          </div>
        </div>
      ))}
      {bindings.length > 8 ? <div className="text-xs text-slate-500">还有 {bindings.length - 8} 个图片接入项未显示。</div> : null}
    </div>
  )
}

function ImagePolicyList({ policies }: { policies: ImagePolicyInfo[] }) {
  if (!policies.length) {
    return <div className="rounded-xl border border-dashed border-white/10 bg-black/20 p-4 text-sm text-slate-500">暂无执行策略。请在“服务商策略”子 tab 中创建策略，并选择图片生成服务商模型接入项作为候选。</div>
  }
  return (
    <div className="space-y-2">
      {policies.slice(0, 6).map((item) => {
        const imageCandidateCount = item.candidates.filter((candidate) => candidate.imageBinding).length
        return (
          <div key={item.policy.policy_group_id} className="rounded-lg border border-white/10 bg-black/20 px-3 py-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs text-slate-200">{item.policy.policy_group_id}</span>
              <span className={imageCandidateCount ? "text-xs text-emerald-300" : "text-xs text-amber-300"}>{imageCandidateCount}/{item.candidates.length} image</span>
            </div>
            <div className="mt-1 text-xs text-slate-500">{item.policy.name || item.policy.description || "未填写名称/描述"}</div>
          </div>
        )
      })}
      {policies.length > 6 ? <div className="text-xs text-slate-500">还有 {policies.length - 6} 个策略未显示。</div> : null}
    </div>
  )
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
