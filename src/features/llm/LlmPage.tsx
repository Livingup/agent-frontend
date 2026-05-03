import { useMemo, useState, type ReactNode } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Plus, Trash2 } from "lucide-react"

import {
  deleteLlmModel,
  deleteLlmProvider,
  getLlmRegistryMetadata,
  listLlmModels,
  listLlmProviders,
  saveLlmModel,
  saveLlmProvider,
  type LlmApiKey,
  type LlmModelMetadata,
  type LlmModelMetadataBody,
  type LlmProviderDefinition,
  type LlmProviderDefinitionBody,
  type LlmProviderModelBinding,
  type LlmRetryPolicy,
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

type ActiveResource = "providers" | "models"
type Editing = { resource: "provider"; mode: "create" | "edit"; original?: LlmProviderDefinition } | { resource: "model"; mode: "create" | "edit"; original?: LlmModelMetadata }

const DEFAULT_RETRY: LlmRetryPolicy = {
  max_retries_per_key: 3,
  initial_delay_seconds: 1,
  max_delay_seconds: 30,
  retryable_status_codes: [429, 500, 502, 503, 504],
}

export function LlmPage({ resource }: { resource: ActiveResource }) {
  const qc = useQueryClient()
  const metadataQuery = useQuery({ queryKey: ["llm", "metadata"], queryFn: getLlmRegistryMetadata })
  const modelsQuery = useQuery({ queryKey: ["llm", "models"], queryFn: listLlmModels })
  const providersQuery = useQuery({ queryKey: ["llm", "providers"], queryFn: listLlmProviders })
  const [search, setSearch] = useState("")
  const [editing, setEditing] = useState<Editing | null>(null)
  const models = modelsQuery.data ?? []
  const providers = providersQuery.data ?? []
  const apiFormats = metadataQuery.data?.api_formats ?? []
  const inputModalities = metadataQuery.data?.input_modalities ?? []

  const modelFilters = useMemo(() => filterOptionsFromCounts(countBy(models, (model) => (model.supports_tool_calling ? "tool" : "text")), models.length), [models])
  const [activeModelGroup, setActiveModelGroup] = useState<string | null>(null)
  const filteredProviders = useMemo(
    () =>
      providers.filter((provider) => {
        return matchesQuery([provider.provider_id, provider.name, provider.api_base_url, provider.models.map((model) => `${model.id} ${model.model_id} ${model.model_alias}`).join(" ")], search)
      }),
    [providers, search],
  )
  const filteredModels = useMemo(
    () =>
      models.filter((model) => {
        const group = model.supports_tool_calling ? "tool" : "text"
        if (activeModelGroup && group !== activeModelGroup) return false
        return matchesQuery([model.model_id, model.name, model.supports_structured_output ? "structured" : "", model.supported_input_modalities.join(" ")], search)
      }),
    [activeModelGroup, models, search],
  )

  const deleteModelMut = useMutation({
    mutationFn: deleteLlmModel,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["llm", "models"] })
      qc.invalidateQueries({ queryKey: ["llm", "providers"] })
    },
  })
  const deleteProviderMut = useMutation({
    mutationFn: deleteLlmProvider,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["llm", "providers"] }),
  })

  if (editing) {
    const selectedKey = getEditingKey(editing)
    return (
      <AdaptiveResourceLayout
        list={
          editing.resource === "provider" ? (
            <GroupedCompactResourceList
              items={filteredProviders}
              selectedKey={selectedKey}
              onSelect={(provider) => setEditing({ resource: "provider", mode: "edit", original: provider })}
              getKey={(provider) => provider.provider_id}
              getTitle={(provider) => provider.name ?? provider.provider_id}
              getGroup={() => "服务商"}
              onBack={() => setEditing(null)}
            />
          ) : (
            <GroupedCompactResourceList
              items={filteredModels}
              selectedKey={selectedKey}
              onSelect={(model) => setEditing({ resource: "model", mode: "edit", original: model })}
              getKey={(model) => model.model_id}
              getTitle={(model) => model.name}
              getGroup={(model) => (model.supports_tool_calling ? "tool" : "text")}
              onBack={() => setEditing(null)}
            />
          )
        }
        detail={
          editing.resource === "provider" ? (
            <ProviderEditor key={selectedKey} editing={editing} models={models} apiFormats={apiFormats} onClose={() => setEditing(null)} />
          ) : (
            <ModelEditor key={selectedKey} editing={editing} inputModalities={inputModalities} onClose={() => setEditing(null)} />
          )
        }
      />
    )
  }

  return (
    <ResourceManagementLayout
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder={resource === "providers" ? "搜索服务商 / URL / 模型..." : "搜索模型 ID / 名称 / 能力..."}
      primaryFilters={resource === "models" ? modelFilters : undefined}
      activePrimary={resource === "models" ? activeModelGroup : null}
      onPrimaryChange={resource === "models" ? setActiveModelGroup : undefined}
      action={
        <button
          type="button"
          onClick={() => setEditing(resource === "providers" ? { resource: "provider", mode: "create" } : { resource: "model", mode: "create" })}
          className="inline-flex items-center gap-1 rounded bg-blue-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-blue-500"
        >
          <Plus size={13} />
          新建
        </button>
      }
    >
      {resource === "providers" ? (
        <>
          <StatusText isLoading={providersQuery.isLoading} error={providersQuery.error || deleteProviderMut.error} empty={!providersQuery.isLoading && !providersQuery.error && filteredProviders.length === 0} />
          <ResourceGrid>
            {filteredProviders.map((provider) => (
              <ResourceCard
                key={provider.provider_id}
                title={provider.name ?? provider.provider_id}
                identifier={provider.provider_id}
                description={provider.api_base_url}
                onClick={() => setEditing({ resource: "provider", mode: "edit", original: provider })}
                actions={
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm(`确认删除服务商「${provider.provider_id}」？`)) deleteProviderMut.mutate(provider.provider_id)
                    }}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300"
                  >
                    <Trash2 size={12} />
                    删除
                  </button>
                }
                badges={
                  <>
                    <span>{provider.models.length} 模型</span>
                    <span>{provider.api_keys.length} Key</span>
                    <span>{Object.keys(provider.custom_headers).length} Header</span>
                  </>
                }
              />
            ))}
          </ResourceGrid>
        </>
      ) : (
        <>
          <StatusText isLoading={modelsQuery.isLoading || metadataQuery.isLoading} error={modelsQuery.error || metadataQuery.error || deleteModelMut.error} empty={!modelsQuery.isLoading && !modelsQuery.error && filteredModels.length === 0} />
          <ResourceGrid>
            {filteredModels.map((model) => (
              <ResourceCard
                key={model.model_id}
                title={model.name}
                identifier={model.name === model.model_id ? undefined : model.model_id}
                onClick={() => setEditing({ resource: "model", mode: "edit", original: model })}
                actions={
                  <button
                    type="button"
                    onClick={() => {
                      if (confirm(`确认删除模型「${model.model_id}」？`)) deleteModelMut.mutate(model.model_id)
                    }}
                    className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs text-red-400 hover:bg-red-500/10 hover:text-red-300"
                  >
                    <Trash2 size={12} />
                    删除
                  </button>
                }
                badges={
                  <>
                    <Badge tone={model.supports_tool_calling ? "blue" : "slate"}>{model.supports_tool_calling ? "tool" : "text"}</Badge>
                    {model.supports_structured_output && <Badge tone="green">structured</Badge>}
                    <span>上下文 {fmt(model.context_window)}</span>
                    <span>输出 {fmt(model.max_output_tokens)}</span>
                    <span>压缩 {fmtOptional(model.compression_threshold)}</span>
                  </>
                }
              />
            ))}
          </ResourceGrid>
        </>
      )}
    </ResourceManagementLayout>
  )
}

function ModelEditor({ editing, inputModalities, onClose }: { editing: Extract<Editing, { resource: "model" }>; inputModalities: string[]; onClose: () => void }) {
  const qc = useQueryClient()
  const original = editing.original
  const isCreate = editing.mode === "create"
  const [modelId, setModelId] = useState(original?.model_id ?? "")
  const [name, setName] = useState(original?.name ?? "")
  const [contextWindow, setContextWindow] = useState(original?.context_window ?? 128000)
  const [maxOutputTokens, setMaxOutputTokens] = useState(original?.max_output_tokens ?? 8192)
  const [compressionThreshold, setCompressionThreshold] = useState<number | "">(original?.compression_threshold ?? "")
  const [supportsToolCalling, setSupportsToolCalling] = useState(original?.supports_tool_calling ?? true)
  const [supportsStructuredOutput, setSupportsStructuredOutput] = useState(original?.supports_structured_output ?? false)
  const [modalities, setModalities] = useState<string[]>(original?.supported_input_modalities?.length ? original.supported_input_modalities : inputModalities[0] ? [inputModalities[0]] : [])
  const [localError, setLocalError] = useState("")
  const modelTitle = isCreate ? "新增模型定义" : name || original?.name
  const modelIdentifier = !isCreate && original?.model_id && original.model_id !== modelTitle ? original.model_id : undefined
  const saveMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: LlmModelMetadataBody }) => saveLlmModel(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["llm", "models"] })
      qc.invalidateQueries({ queryKey: ["llm", "providers"] })
      onClose()
    },
  })

  function handleSave() {
    setLocalError("")
    if (!modelId.trim()) { setLocalError("模型 ID 不能为空"); return }
    if (!name.trim()) { setLocalError("模型名称不能为空"); return }
    if (contextWindow <= 0 || maxOutputTokens <= 0) { setLocalError("Token 容量必须大于 0"); return }
    if (!modalities.length) { setLocalError("至少选择一个输入模态"); return }
    saveMut.mutate({
      id: modelId.trim(),
      body: {
        name: name.trim(),
        context_window: contextWindow,
        max_output_tokens: maxOutputTokens,
        compression_threshold: compressionThreshold === "" ? null : compressionThreshold,
        supports_tool_calling: supportsToolCalling,
        supports_structured_output: supportsStructuredOutput,
        supported_input_modalities: modalities,
      },
    })
  }

  return (
    <DetailLayout
      title={modelTitle}
      identifier={modelIdentifier}
      titleMeta={
        <>
          <Badge tone={supportsToolCalling ? "blue" : "slate"}>{supportsToolCalling ? "tool" : "text"}</Badge>
          {supportsStructuredOutput && <Badge tone="green">structured</Badge>}
        </>
      }
      actions={<EditorActions saving={saveMut.isPending} error={localError || mutationError(saveMut.error)} onCancel={onClose} onSave={handleSave} />}
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <TextField label="模型 ID" value={modelId} onChange={setModelId} disabled={!isCreate} mono />
          <TextField label="名称" value={name} onChange={setName} />
          <NumberField label="上下文窗口" value={contextWindow} onChange={(value) => setContextWindow(value || 0)} />
          <NumberField label="最大输出" value={maxOutputTokens} onChange={(value) => setMaxOutputTokens(value || 0)} />
          <NumberField label="压缩阈值" value={compressionThreshold} onChange={setCompressionThreshold} optional />
        </div>
        <FieldBlock label="能力">
          <div className="flex flex-wrap gap-3 text-xs text-slate-300">
            <CheckField label="支持工具调用" checked={supportsToolCalling} onChange={setSupportsToolCalling} />
            <CheckField label="支持结构化输出" checked={supportsStructuredOutput} onChange={setSupportsStructuredOutput} />
          </div>
        </FieldBlock>
        <FieldBlock label="输入模态">
          <div className="flex flex-wrap gap-2">
            {inputModalities.map((item) => (
              <ToggleChip key={item} active={modalities.includes(item)} onClick={() => setModalities((current) => toggleValue(current, item))}>
                {item}
              </ToggleChip>
            ))}
          </div>
        </FieldBlock>
      </div>
    </DetailLayout>
  )
}

function ProviderEditor({ editing, models, apiFormats, onClose }: { editing: Extract<Editing, { resource: "provider" }>; models: LlmModelMetadata[]; apiFormats: string[]; onClose: () => void }) {
  const qc = useQueryClient()
  const original = editing.original
  const isCreate = editing.mode === "create"
  const [providerId, setProviderId] = useState(original?.provider_id ?? "")
  const [name, setName] = useState(original?.name ?? "")
  const [apiBaseUrl, setApiBaseUrl] = useState(original?.api_base_url ?? "")
  const [headers, setHeaders] = useState<KeyValueRow[]>(() => objectToRows(original?.custom_headers ?? {}))
  const [apiKeys, setApiKeys] = useState<ApiKeyRow[]>(() => (original?.api_keys?.length ? original.api_keys.map((item) => ({ ...item, uiId: crypto.randomUUID() })) : []))
  const [retry, setRetry] = useState<LlmRetryPolicy>(original?.retry ?? DEFAULT_RETRY)
  const [bindings, setBindings] = useState<BindingRow[]>(() => (original?.models?.length ? original.models.map(bindingToRow) : []))
  const [localError, setLocalError] = useState("")
  const saveMut = useMutation({
    mutationFn: ({ id, body }: { id: string; body: LlmProviderDefinitionBody }) => saveLlmProvider(id, body),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["llm", "providers"] })
      onClose()
    },
  })

  function handleSave() {
    setLocalError("")
    try {
      if (!providerId.trim()) throw new Error("服务商 ID 不能为空")
      if (!apiBaseUrl.trim()) throw new Error("API Base URL 不能为空")
      const body: LlmProviderDefinitionBody = {
        name: name.trim() || null,
        api_base_url: apiBaseUrl.trim(),
        custom_headers: rowsToObject(headers),
        api_keys: normalizeApiKeys(apiKeys),
        retry,
        models: normalizeBindings(bindings),
      }
      saveMut.mutate({ id: providerId.trim(), body })
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <DetailLayout
      title={isCreate ? "新增服务商定义" : name || original?.name || original?.provider_id}
      identifier={isCreate ? undefined : original?.provider_id}
      titleMeta={
        <>
          <Badge tone="blue">{bindings.length} 模型</Badge>
          <Badge tone="slate">{apiKeys.length} Key</Badge>
        </>
      }
      actions={<EditorActions saving={saveMut.isPending} error={localError || mutationError(saveMut.error)} onCancel={onClose} onSave={handleSave} />}
    >
      <div className="space-y-5">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <TextField label="服务商 ID" value={providerId} onChange={setProviderId} disabled={!isCreate} mono />
          <TextField label="名称" value={name} onChange={setName} />
          <div className="lg:col-span-2">
            <TextField label="API Base URL" value={apiBaseUrl} onChange={setApiBaseUrl} mono />
          </div>
        </div>
        <KeyValueEditor title="Headers" rows={headers} onChange={setHeaders} />
        <ApiKeyEditor rows={apiKeys} onChange={setApiKeys} />
        <RetryEditor value={retry} onChange={setRetry} />
        <BindingEditor rows={bindings} models={models} apiFormats={apiFormats} onChange={setBindings} />
      </div>
    </DetailLayout>
  )
}

type KeyValueRow = { uiId: string; key: string; value: string }
type ApiKeyRow = LlmApiKey & { uiId: string }
type BindingRow = Omit<LlmProviderModelBinding, "custom_headers" | "api_keys"> & {
  uiId: string
  custom_headers: KeyValueRow[]
  api_keys: ApiKeyRow[]
}

function BindingEditor({ rows, models, apiFormats, onChange }: { rows: BindingRow[]; models: LlmModelMetadata[]; apiFormats: string[]; onChange: (rows: BindingRow[]) => void }) {
  function addBinding() {
    const model = models[0]
    onChange([
      ...rows,
      {
        uiId: crypto.randomUUID(),
        id: "",
        model_id: model?.model_id ?? "",
        model_alias: model?.model_id ?? "",
        api_format: apiFormats[0] ?? "",
        tool_choice: null,
        thinking: null,
        custom_request_params: null,
        api_base_url: null,
        custom_headers: [],
        api_keys: [],
      },
    ])
  }

  return (
    <section className="rounded-lg border border-white/10 bg-white/[0.02] p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <div className="text-sm font-medium text-slate-200">模型接入项</div>
        <button type="button" onClick={addBinding} className="rounded px-2 py-1 text-xs text-blue-300 hover:bg-blue-500/10">
          新增接入
        </button>
      </div>
      <div className="space-y-4">
        {rows.map((row, index) => (
          <div key={row.uiId} className="rounded-lg border border-white/10 p-3">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="font-mono text-xs text-slate-500">{row.id || `binding_${index + 1}`}</div>
              <button type="button" onClick={() => onChange(rows.filter((item) => item.uiId !== row.uiId))} className="text-xs text-red-400 hover:text-red-300">
                删除
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              <TextField label="接入 ID" value={row.id} onChange={(value) => patchBinding(rows, row.uiId, { id: value }, onChange)} mono />
              <SelectField label="模型定义" value={row.model_id} onChange={(value) => patchBinding(rows, row.uiId, { model_id: value }, onChange)} options={models.map((model) => ({ value: model.model_id, label: model.name }))} />
              <TextField label="模型别名" value={row.model_alias} onChange={(value) => patchBinding(rows, row.uiId, { model_alias: value }, onChange)} mono />
              <SelectField label="API Format" value={row.api_format} onChange={(value) => patchBinding(rows, row.uiId, { api_format: value }, onChange)} options={apiFormats.map((item) => ({ value: item, label: item }))} />
              <TextField label="专属 Base URL" value={row.api_base_url ?? ""} onChange={(value) => patchBinding(rows, row.uiId, { api_base_url: value || null }, onChange)} mono />
              <TextField label="Tool Choice JSON" value={row.tool_choice ?? ""} onChange={(value) => patchBinding(rows, row.uiId, { tool_choice: value || null }, onChange)} mono />
              <TextField label="Thinking JSON" value={row.thinking ?? ""} onChange={(value) => patchBinding(rows, row.uiId, { thinking: value || null }, onChange)} mono />
              <TextField label="请求参数 JSON" value={row.custom_request_params ?? ""} onChange={(value) => patchBinding(rows, row.uiId, { custom_request_params: value || null }, onChange)} mono />
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 xl:grid-cols-2">
              <KeyValueEditor title="接入 Headers" rows={row.custom_headers} onChange={(value) => patchBinding(rows, row.uiId, { custom_headers: value }, onChange)} compact />
              <ApiKeyEditor rows={row.api_keys} onChange={(value) => patchBinding(rows, row.uiId, { api_keys: value }, onChange)} compact />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function KeyValueEditor({ title, rows, onChange, compact }: { title: string; rows: KeyValueRow[]; onChange: (rows: KeyValueRow[]) => void; compact?: boolean }) {
  return (
    <section className={compact ? "" : "rounded-lg border border-white/10 bg-white/[0.02] p-4"}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="text-sm font-medium text-slate-200">{title}</div>
        <button type="button" onClick={() => onChange([...rows, { uiId: crypto.randomUUID(), key: "", value: "" }])} className="rounded px-2 py-1 text-xs text-blue-300 hover:bg-blue-500/10">
          新增
        </button>
      </div>
      <div className="space-y-2">
        {rows.map((row) => (
          <div key={row.uiId} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)_auto] gap-2">
            <input value={row.key} onChange={(event) => onChange(rows.map((item) => (item.uiId === row.uiId ? { ...item, key: event.target.value } : item)))} placeholder="Key" className={inputClass(true)} />
            <input value={row.value} onChange={(event) => onChange(rows.map((item) => (item.uiId === row.uiId ? { ...item, value: event.target.value } : item)))} placeholder="Value" className={inputClass(true)} />
            <button type="button" onClick={() => onChange(rows.filter((item) => item.uiId !== row.uiId))} className="rounded px-2 text-xs text-red-400 hover:bg-red-500/10">
              删除
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}

function ApiKeyEditor({ rows, onChange, compact }: { rows: ApiKeyRow[]; onChange: (rows: ApiKeyRow[]) => void; compact?: boolean }) {
  return (
    <section className={compact ? "" : "rounded-lg border border-white/10 bg-white/[0.02] p-4"}>
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="text-sm font-medium text-slate-200">API Keys</div>
        <button type="button" onClick={() => onChange([...rows, { uiId: crypto.randomUUID(), key: "", name: null }])} className="rounded px-2 py-1 text-xs text-blue-300 hover:bg-blue-500/10">
          新增
        </button>
      </div>
      <div className="space-y-2">
        {rows.map((row) => (
          <div key={row.uiId} className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.6fr)_auto] gap-2">
            <input value={row.name ?? ""} onChange={(event) => onChange(rows.map((item) => (item.uiId === row.uiId ? { ...item, name: event.target.value || null } : item)))} placeholder="Name" className={inputClass(false)} />
            <input value={row.key} onChange={(event) => onChange(rows.map((item) => (item.uiId === row.uiId ? { ...item, key: event.target.value } : item)))} placeholder="${ENV_NAME} 或 sk-..." className={inputClass(true)} />
            <button type="button" onClick={() => onChange(rows.filter((item) => item.uiId !== row.uiId))} className="rounded px-2 text-xs text-red-400 hover:bg-red-500/10">
              删除
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}

function RetryEditor({ value, onChange }: { value: LlmRetryPolicy; onChange: (value: LlmRetryPolicy) => void }) {
  return (
    <section className="rounded-lg border border-white/10 bg-white/[0.02] p-4">
      <div className="mb-3 text-sm font-medium text-slate-200">重试策略</div>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-4">
        <NumberField label="单 Key 重试" value={value.max_retries_per_key} onChange={(next) => onChange({ ...value, max_retries_per_key: next || 0 })} />
        <NumberField label="初始延迟秒" value={value.initial_delay_seconds} onChange={(next) => onChange({ ...value, initial_delay_seconds: next || 0 })} />
        <NumberField label="最大延迟秒" value={value.max_delay_seconds} onChange={(next) => onChange({ ...value, max_delay_seconds: next || 0 })} />
        <TextField label="可重试状态码" value={value.retryable_status_codes.join(",")} onChange={(next) => onChange({ ...value, retryable_status_codes: next.split(",").map((item) => Number(item.trim())).filter(Boolean) })} mono />
      </div>
    </section>
  )
}

function EditorActions({ saving, error, onCancel, onSave }: { saving: boolean; error: string; onCancel: () => void; onSave: () => void }) {
  return (
    <>
      {error && <span className="max-w-xs truncate text-xs text-red-400">{error}</span>}
      <button type="button" onClick={onCancel} className="rounded px-3 py-1.5 text-xs text-slate-400 hover:text-white">
        取消
      </button>
      <button type="button" onClick={onSave} disabled={saving} className="rounded bg-blue-600 px-4 py-1.5 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-40">
        {saving ? "保存中" : "保存"}
      </button>
    </>
  )
}

function TextField({ label, value, onChange, disabled, mono }: { label: string; value: string; onChange: (value: string) => void; disabled?: boolean; mono?: boolean }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs text-slate-500">{label}</span>
      <input value={value} onChange={(event) => onChange(event.target.value)} disabled={disabled} className={inputClass(mono)} />
    </label>
  )
}

function NumberField({ label, value, onChange, optional }: { label: string; value: number | ""; onChange: (value: number | "") => void; optional?: boolean }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs text-slate-500">{label}</span>
      <input
        type="number"
        value={value}
        onChange={(event) => onChange(event.target.value === "" && optional ? "" : Number(event.target.value))}
        className={inputClass(true)}
      />
    </label>
  )
}

function SelectField({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }> }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs text-slate-500">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className={inputClass(false)}>
        {!options.some((option) => option.value === value) && <option value={value}>{value || "未选择"}</option>}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  )
}

function FieldBlock({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <div className="mb-1.5 text-xs text-slate-500">{label}</div>
      {children}
    </div>
  )
}

function CheckField({ label, checked, onChange }: { label: string; checked: boolean; onChange: (value: boolean) => void }) {
  return (
    <label className="inline-flex items-center gap-2">
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
      {label}
    </label>
  )
}

function ToggleChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={["rounded-full px-3 py-1 text-xs transition", active ? "bg-white/15 text-slate-100" : "bg-white/[0.04] text-slate-500 hover:text-slate-300"].join(" ")}>
      {children}
    </button>
  )
}

function inputClass(mono?: boolean) {
  return ["w-full rounded border border-white/10 bg-white/5 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/25 disabled:cursor-not-allowed disabled:opacity-60", mono ? "font-mono" : ""].join(" ")
}

function getEditingKey(editing: Editing) {
  if (editing.mode === "create") return "__create"
  return editing.resource === "provider" ? editing.original?.provider_id ?? "__missing" : editing.original?.model_id ?? "__missing"
}

function objectToRows(value: Record<string, string>) {
  return Object.entries(value).map(([key, rowValue]) => ({ uiId: crypto.randomUUID(), key, value: rowValue }))
}

function rowsToObject(rows: KeyValueRow[]) {
  return Object.fromEntries(rows.filter((row) => row.key.trim()).map((row) => [row.key.trim(), row.value]))
}

function normalizeApiKeys(rows: ApiKeyRow[]) {
  return rows.filter((row) => row.key.trim()).map(({ key, name }) => ({ key: key.trim(), name: name?.trim() || null }))
}

function bindingToRow(binding: LlmProviderModelBinding): BindingRow {
  return {
    ...binding,
    uiId: crypto.randomUUID(),
    custom_headers: objectToRows(binding.custom_headers),
    api_keys: binding.api_keys.map((item) => ({ ...item, uiId: crypto.randomUUID() })),
  }
}

function normalizeBindings(rows: BindingRow[]) {
  return rows.map((row) => {
    if (!row.id.trim()) throw new Error("模型接入 ID 不能为空")
    if (!row.model_id.trim()) throw new Error(`模型接入「${row.id}」必须选择模型定义`)
    if (!row.model_alias.trim()) throw new Error(`模型接入「${row.id}」必须填写模型别名`)
    if (!row.api_format.trim()) throw new Error(`模型接入「${row.id}」必须选择 API Format`)
    return {
      id: row.id.trim(),
      model_id: row.model_id.trim(),
      model_alias: row.model_alias.trim(),
      api_format: row.api_format.trim(),
      tool_choice: normalizeJsonText(row.tool_choice, `模型接入「${row.id}」Tool Choice`),
      thinking: normalizeJsonText(row.thinking, `模型接入「${row.id}」Thinking`),
      custom_request_params: normalizeJsonText(row.custom_request_params, `模型接入「${row.id}」请求参数`),
      api_base_url: row.api_base_url?.trim() || null,
      custom_headers: rowsToObject(row.custom_headers),
      api_keys: normalizeApiKeys(row.api_keys),
    }
  })
}

function normalizeJsonText(value: string | null, label: string) {
  const trimmed = value?.trim()
  if (!trimmed) return null
  try {
    JSON.parse(trimmed)
  } catch {
    throw new Error(`${label} 必须是合法 JSON`)
  }
  return trimmed
}

function patchBinding(rows: BindingRow[], uiId: string, patch: Partial<BindingRow>, onChange: (rows: BindingRow[]) => void) {
  onChange(rows.map((row) => (row.uiId === uiId ? { ...row, ...patch } : row)))
}

function toggleValue(values: string[], value: string) {
  return values.includes(value) ? values.filter((item) => item !== value) : [...values, value]
}

function mutationError(error: unknown) {
  if (!error) return ""
  if (typeof error === "object" && "body" in error) {
    const body = (error as { body?: unknown }).body
    if (body && typeof body === "object" && "detail" in body) return String((body as { detail?: unknown }).detail)
  }
  if (error instanceof Error) return error.message
  return String(error)
}

function fmt(n: number) {
  return new Intl.NumberFormat("zh-CN").format(n)
}

function fmtOptional(n: number | null) {
  return n == null ? "未设" : fmt(n)
}
