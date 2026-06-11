import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AlertCircle, Loader2, RotateCcw, Save } from "lucide-react"

import {
  type ContextCompressionInputMode,
  type ContextCompressionPolicyStatus,
  type ContextCompressionSettings,
  type ContextCompressionWorker,
  type ContextCompressionWorkerGroup,
  type ContextCompressionWorkerPromptDetail,
  getContextCompressionSettings,
  getContextCompressionWorkerPrompt,
  listContextCompressionWorkers,
  resetContextCompressionWorkerPrompt,
  updateContextCompressionSettings,
  updateContextCompressionWorkerPrompt,
} from "@/features/context-compression/contextCompressionApi"
import {
  type LlmExecutionPolicy,
  listLlmExecutionPolicies,
} from "@/features/settings/settingsApi"
import { DarkSelect, type DarkSelectOption } from "@/shared/components/DarkSelect"

const WORKER_GROUP_ORDER: ContextCompressionWorkerGroup[] = [
  "section",
  "final_assembly",
  "final_verification",
]

const INPUT_MODE_LABELS: Record<ContextCompressionInputMode, string> = {
  transcript_snapshot: "Transcript Snapshot",
  native_multimodal_history: "Native Multimodal History",
}

const INPUT_MODE_SELECT_OPTIONS: DarkSelectOption[] = [
  { value: "transcript_snapshot", label: INPUT_MODE_LABELS.transcript_snapshot },
  { value: "native_multimodal_history", label: INPUT_MODE_LABELS.native_multimodal_history },
]

function toInputMode(value: string): ContextCompressionInputMode {
  return value === "native_multimodal_history" ? "native_multimodal_history" : "transcript_snapshot"
}

export function ContextCompressionPage() {
  const queryClient = useQueryClient()

  const settingsQuery = useQuery({
    queryKey: ["context-compression", "settings"],
    queryFn: getContextCompressionSettings,
  })
  const workersQuery = useQuery({
    queryKey: ["context-compression", "workers"],
    queryFn: listContextCompressionWorkers,
  })
  const policiesQuery = useQuery({
    queryKey: ["llm", "execution-policies"],
    queryFn: listLlmExecutionPolicies,
  })

  const settings = settingsQuery.data
  const workers = workersQuery.data ?? []
  const policies = policiesQuery.data ?? []

  const [selectedWorkerName, setSelectedWorkerName] = useState<string | null>(null)
  useEffect(() => {
    if (selectedWorkerName === null && workers.length > 0) {
      setSelectedWorkerName(workers[0].name)
    }
  }, [selectedWorkerName, workers])

  const runtimeInputMode: ContextCompressionInputMode = settings?.input_mode ?? "transcript_snapshot"
  const [selectedPromptEditMode, setSelectedPromptEditMode] = useState<ContextCompressionInputMode | null>(null)
  const promptEditMode: ContextCompressionInputMode = selectedPromptEditMode ?? runtimeInputMode

  const promptQuery = useQuery({
    queryKey: ["context-compression", "worker-prompt", selectedWorkerName, promptEditMode],
    queryFn: () =>
      getContextCompressionWorkerPrompt(selectedWorkerName as string, promptEditMode),
    enabled: Boolean(selectedWorkerName),
  })

  const [draftText, setDraftText] = useState<string>("")
  const [editorBaseline, setEditorBaseline] = useState<string>("")
  const [editorMessage, setEditorMessage] = useState<
    { tone: "info" | "error"; text: string } | null
  >(null)

  useEffect(() => {
    if (promptQuery.data) {
      setDraftText(promptQuery.data.effective_text)
      setEditorBaseline(promptQuery.data.effective_text)
      setEditorMessage(null)
    }
  }, [promptQuery.data, selectedWorkerName, promptEditMode])

  const settingsMutation = useMutation({
    mutationFn: updateContextCompressionSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(["context-compression", "settings"], next)
    },
  })

  const savePromptMutation = useMutation({
    mutationFn: ({
      worker,
      mode,
      overrideText,
    }: {
      worker: string
      mode: ContextCompressionInputMode
      overrideText: string
    }) =>
      updateContextCompressionWorkerPrompt(worker, mode, {
        override_text: overrideText,
      }),
    onSuccess: (next) => {
      queryClient.setQueryData(
        ["context-compression", "worker-prompt", next.worker_name, next.input_mode],
        next,
      )
      queryClient.invalidateQueries({ queryKey: ["context-compression", "workers"] })
      setEditorMessage({ tone: "info", text: "已保存用户自定义 override。" })
    },
    onError: (error) => {
      setEditorMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "保存失败。",
      })
    },
  })

  const resetPromptMutation = useMutation({
    mutationFn: ({
      worker,
      mode,
    }: {
      worker: string
      mode: ContextCompressionInputMode
    }) => resetContextCompressionWorkerPrompt(worker, mode),
    onSuccess: (next) => {
      queryClient.setQueryData(
        ["context-compression", "worker-prompt", next.worker_name, next.input_mode],
        next,
      )
      queryClient.invalidateQueries({ queryKey: ["context-compression", "workers"] })
      setEditorMessage({ tone: "info", text: "已清除自定义 override，当前使用代码内置默认 prompt。" })
    },
    onError: (error) => {
      setEditorMessage({
        tone: "error",
        text: error instanceof Error ? error.message : "恢复默认失败。",
      })
    },
  })

  const selectedWorker = useMemo<ContextCompressionWorker | null>(() => {
    if (!selectedWorkerName) return null
    return workers.find((w) => w.name === selectedWorkerName) ?? null
  }, [workers, selectedWorkerName])

  if (settingsQuery.isLoading || workersQuery.isLoading) {
    return (
      <div className="flex h-full items-center justify-center bg-app-bg text-sm text-app-secondary">
        <Loader2 size={16} className="mr-2 animate-spin" />
        加载中…
      </div>
    )
  }

  if (settingsQuery.error || workersQuery.error || !settings) {
    const err = settingsQuery.error || workersQuery.error
    return (
      <div className="flex h-full items-center justify-center bg-app-bg px-6 text-sm text-red-400">
        <AlertCircle size={16} className="mr-2" />
        {err instanceof Error ? err.message : "加载失败"}
      </div>
    )
  }

  return (
    <div className="flex h-full bg-app-bg">
      <aside className="h-full w-56 shrink-0 overflow-auto border-r border-app-border/80 bg-app-bg px-2 py-4">
        <WorkerList
          workers={workers}
          selectedKey={selectedWorkerName ?? ""}
          onSelect={setSelectedWorkerName}
          inputMode={promptEditMode}
        />
      </aside>
      <section className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <PolicyBindingBar
          settings={settings}
          policies={policies}
          policiesLoading={policiesQuery.isLoading}
          policiesError={policiesQuery.error}
          saving={settingsMutation.isPending}
          saveError={settingsMutation.error}
          onSave={(policyGroupId, nextInputMode) =>
            settingsMutation.mutate({
              llm_policy_group_id: policyGroupId,
              input_mode: nextInputMode,
            })
          }
        />
        <div className="min-h-0 flex-1 overflow-auto">
          <WorkerDetailPanel
            worker={selectedWorker}
            promptDetail={promptQuery.data ?? null}
            promptLoading={promptQuery.isLoading}
            promptError={promptQuery.error}
            runtimeInputMode={runtimeInputMode}
            promptEditMode={promptEditMode}
            onPromptEditModeChange={setSelectedPromptEditMode}
            draftText={draftText}
            onDraftChange={(v) => {
              setDraftText(v)
              if (editorMessage) setEditorMessage(null)
            }}
            dirty={draftText !== editorBaseline}
            saving={savePromptMutation.isPending}
            resetting={resetPromptMutation.isPending}
            editorMessage={editorMessage}
            onSavePrompt={() => {
              if (!selectedWorker) return
              if (!draftText.trim()) {
                setEditorMessage({ tone: "error", text: "Prompt 不能为空。" })
                return
              }
              savePromptMutation.mutate({
                worker: selectedWorker.name,
                mode: promptEditMode,
                overrideText: draftText,
              })
            }}
            onResetPrompt={() => {
              if (!selectedWorker) return
              resetPromptMutation.mutate({
                worker: selectedWorker.name,
                mode: promptEditMode,
              })
            }}
            onDiscardEdit={() => {
              if (!promptQuery.data) return
              setDraftText(promptQuery.data.effective_text)
              setEditorBaseline(promptQuery.data.effective_text)
              setEditorMessage(null)
            }}
          />
        </div>
      </section>
    </div>
  )
}

function WorkerList({
  workers,
  selectedKey,
  onSelect,
  inputMode,
}: {
  workers: ContextCompressionWorker[]
  selectedKey: string
  onSelect: (name: string) => void
  inputMode: ContextCompressionInputMode
}) {
  const grouped = useMemo(() => {
    const map = new Map<ContextCompressionWorkerGroup, ContextCompressionWorker[]>()
    for (const worker of workers) {
      map.set(worker.group, [...(map.get(worker.group) ?? []), worker])
    }
    return WORKER_GROUP_ORDER
      .filter((group) => map.has(group))
      .map((group) => ({
        group,
        label: map.get(group)?.[0]?.group_label ?? group,
        items: map.get(group) ?? [],
      }))
  }, [workers])

  return (
    <div className="space-y-4">
      {grouped.map(({ group, label, items }) => (
        <section key={group}>
          <div
            className="mb-1.5 px-1 py-0.5 text-[11px] font-medium text-slate-600"
            title={label}
          >
            {label}
          </div>
          <div className="space-y-1">
            {items.map((worker) => {
              const selected = worker.name === selectedKey
              const status = worker.prompt_status[inputMode]
              const isCustom = status ? !status.use_default : false
              return (
                <button
                  key={worker.name}
                  type="button"
                  onClick={() => onSelect(worker.name)}
                  title={worker.title}
                  className={[
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition",
                    selected
                      ? "bg-blue-500/10 text-app-primary"
                      : "text-app-secondary hover:bg-app-surface-hover hover:text-app-primary",
                  ].join(" ")}
                >
                  <span className="min-w-0 flex-1 truncate">{worker.title}</span>
                  {isCustom ? (
                    <span
                      title="使用自定义 prompt"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-400"
                    />
                  ) : null}
                </button>
              )
            })}
          </div>
        </section>
      ))}
    </div>
  )
}

function PolicyBindingBar({
  settings,
  policies,
  policiesLoading,
  policiesError,
  saving,
  saveError,
  onSave,
}: {
  settings: ContextCompressionSettings
  policies: LlmExecutionPolicy[]
  policiesLoading: boolean
  policiesError: unknown
  saving: boolean
  saveError: unknown
  onSave: (policyGroupId: string | null, inputMode: ContextCompressionInputMode) => void
}) {
  const initial = settings.llm_policy_group_id ?? ""
  const initialInputMode = settings.input_mode
  const [draft, setDraft] = useState<string>(initial)
  const [inputModeDraft, setInputModeDraft] = useState<ContextCompressionInputMode>(initialInputMode)
  useEffect(() => {
    setDraft(initial)
  }, [initial])
  useEffect(() => {
    setInputModeDraft(initialInputMode)
  }, [initialInputMode])
  const dirty = draft !== initial || inputModeDraft !== initialInputMode

  const policyMissing = settings.llm_policy_group_status === "missing"

  const options = useMemo<DarkSelectOption[]>(() => {
    const policyOptions: DarkSelectOption[] = policies.map((policy) => {
      const baseLabel = policy.name && policy.name !== policy.policy_group_id
        ? `${policy.name} (${policy.policy_group_id})`
        : policy.policy_group_id
      return {
        value: policy.policy_group_id,
        label: policy.enabled ? baseLabel : `${baseLabel}（已禁用）`,
      }
    })
    if (policyMissing && initial && !policies.some((p) => p.policy_group_id === initial)) {
      policyOptions.push({ value: initial, label: `${initial}（已绑定但不在列表中）` })
    }
    return [{ value: "", label: "未选择（保存后压缩将无法运行）" }, ...policyOptions]
  }, [policies, policyMissing, initial])

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-app-border/80 bg-app-bg px-6 py-3">
      <label className="text-xs text-app-secondary">LLM 执行策略组</label>
      {policiesLoading ? (
        <div className="inline-flex h-9 items-center gap-2 rounded-lg border border-app-border/80 bg-app-surface/85 px-3 text-sm text-app-secondary">
          <Loader2 size={12} className="animate-spin" />
          加载中
        </div>
      ) : policiesError ? (
        <span className="text-xs text-red-400">策略列表加载失败</span>
      ) : (
        <DarkSelect
          value={draft}
          options={options}
          onChange={(next) => setDraft(next)}
          disabled={saving}
          containerClassName="min-w-[18rem]"
        />
      )}
      <label className="text-xs text-app-secondary">运行输入模式</label>
      <DarkSelect
        value={inputModeDraft}
        options={INPUT_MODE_SELECT_OPTIONS}
        onChange={(next) => setInputModeDraft(toInputMode(next))}
        disabled={saving}
        containerClassName="min-w-[15rem]"
      />
      <button
        type="button"
        onClick={() => onSave(draft ? draft : null, inputModeDraft)}
        disabled={!dirty || saving}
        className="inline-flex h-9 items-center gap-1 rounded-lg bg-blue-600 px-3 text-xs font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
      >
        {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
        保存
      </button>
      <PolicyStatusHint
        status={settings.llm_policy_group_status}
        message={settings.llm_policy_group_status_message}
      />
      <span className="text-xs text-app-muted">
        当前运行模式：{INPUT_MODE_LABELS[settings.input_mode]}
      </span>
      {saveError ? (
        <span className="text-xs text-red-400">
          {saveError instanceof Error ? saveError.message : "保存失败"}
        </span>
      ) : null}
    </div>
  )
}

function PolicyStatusHint({
  status,
  message,
}: {
  status: ContextCompressionPolicyStatus
  message: string | null
}) {
  if (status === "ok") return null
  if (status === "unset") {
    return <span className="text-xs text-amber-300">未选择策略组，压缩将无法运行</span>
  }
  return (
    <span className="inline-flex items-center gap-1 text-xs text-red-400" title={message ?? undefined}>
      <AlertCircle size={12} />
      {message ?? "策略组不可用"}
    </span>
  )
}

function WorkerDetailPanel({
  worker,
  promptDetail,
  promptLoading,
  promptError,
  runtimeInputMode,
  promptEditMode,
  onPromptEditModeChange,
  draftText,
  onDraftChange,
  dirty,
  saving,
  resetting,
  editorMessage,
  onSavePrompt,
  onResetPrompt,
  onDiscardEdit,
}: {
  worker: ContextCompressionWorker | null
  promptDetail: ContextCompressionWorkerPromptDetail | null
  promptLoading: boolean
  promptError: unknown
  runtimeInputMode: ContextCompressionInputMode
  promptEditMode: ContextCompressionInputMode
  onPromptEditModeChange: (mode: ContextCompressionInputMode) => void
  draftText: string
  onDraftChange: (value: string) => void
  dirty: boolean
  saving: boolean
  resetting: boolean
  editorMessage: { tone: "info" | "error"; text: string } | null
  onSavePrompt: () => void
  onResetPrompt: () => void
  onDiscardEdit: () => void
}) {
  if (!worker) {
    return (
      <div className="flex h-full items-center justify-center px-6 text-sm text-app-muted">
        请选择左侧 Worker 进行查看与编辑。
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 px-6 py-5">
      <div>
        <h2 className="text-lg font-semibold text-app-primary">{worker.title}</h2>
        <p className="mt-1 text-xs leading-5 text-app-secondary">{worker.description}</p>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-md border border-app-border/80 bg-app-surface/70 px-3 py-2 text-xs text-app-secondary">
        <label className="text-app-secondary">Prompt 编辑模式</label>
        <DarkSelect
          value={promptEditMode}
          options={INPUT_MODE_SELECT_OPTIONS}
          onChange={(next) => onPromptEditModeChange(toInputMode(next))}
          containerClassName="min-w-[15rem]"
        />
        <span className="text-app-muted">
          仅切换当前编辑的 prompt 变体；运行模式仍为 {INPUT_MODE_LABELS[runtimeInputMode]}。PG 只保存用户自定义 override，默认 prompt 来自当前代码版本。
        </span>
      </div>

      {promptError ? (
        <div className="flex items-start gap-2 rounded-md border border-red-400/30 bg-red-500/10 p-2 text-xs text-red-200">
          <AlertCircle size={12} className="mt-0.5 shrink-0" />
          <div>{promptError instanceof Error ? promptError.message : "Prompt 加载失败"}</div>
        </div>
      ) : null}

      {promptLoading || !promptDetail ? (
        <div className="flex flex-1 items-center justify-center text-sm text-app-muted">
          <Loader2 size={14} className="mr-2 animate-spin" />
          正在加载 prompt
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-app-muted">
            {promptDetail.use_default ? (
              <span className="rounded-md border border-app-border/80 bg-app-surface/85 px-2 py-0.5 text-app-secondary">
                使用内置默认
              </span>
            ) : (
              <span className="rounded-md border border-blue-400/30 bg-blue-500/10 px-2 py-0.5 text-blue-200">
                使用用户自定义 override
              </span>
            )}
            <span>当前变体：{INPUT_MODE_LABELS[promptEditMode]}</span>
            {promptDetail.updated_at ? (
              <span>override 更新于 {formatDateTime(promptDetail.updated_at)}</span>
            ) : null}
          </div>

          <div className="min-h-0 flex-1">
            <textarea
              value={draftText}
              onChange={(event) => onDraftChange(event.target.value)}
              spellCheck={false}
              className="h-full w-full resize-none rounded-md border border-app-border/80 bg-app-surface/80 px-3 py-2 font-mono text-sm leading-6 text-app-primary outline-none placeholder:text-app-subtle focus:border-app-border-strong"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onSavePrompt}
              disabled={!dirty || saving}
              className="inline-flex h-8 items-center gap-1 rounded-md bg-blue-600 px-3 text-xs font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
              保存
            </button>
            <button
              type="button"
              onClick={onDiscardEdit}
              disabled={!dirty}
              className="inline-flex h-8 items-center gap-1 rounded-md border border-app-border/80 bg-app-surface/80 px-3 text-xs text-app-secondary transition hover:border-app-border-strong disabled:cursor-not-allowed disabled:opacity-40"
              title="放弃当前编辑，恢复到服务器最新版本"
            >
              放弃编辑
            </button>
            <button
              type="button"
              onClick={onResetPrompt}
              disabled={resetting || promptDetail.use_default}
              className="ml-auto inline-flex h-8 items-center gap-1 rounded-md border border-app-border/80 bg-app-surface/80 px-3 text-xs text-app-secondary transition hover:border-amber-300/40 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
              title="清空 PG 中的用户自定义 override，恢复使用代码内置默认 prompt"
            >
              {resetting ? (
                <Loader2 size={12} className="animate-spin" />
              ) : (
                <RotateCcw size={12} />
              )}
              恢复内置默认
            </button>
          </div>

          {editorMessage ? (
            <div
              className={[
                "rounded-md border px-2.5 py-1.5 text-xs",
                editorMessage.tone === "info"
                  ? "border-emerald-400/20 bg-emerald-500/10 text-emerald-200"
                  : "border-red-400/30 bg-red-500/10 text-red-200",
              ].join(" ")}
            >
              {editorMessage.text}
            </div>
          ) : null}

          {!promptDetail.use_default &&
          promptDetail.default_text !== promptDetail.effective_text ? (
            <details className="rounded-md border border-app-border/80 bg-app-surface/70 px-3 py-2 text-xs text-app-secondary">
              <summary className="cursor-pointer text-app-secondary">
                查看当前代码内置默认 prompt（只读）
              </summary>
              <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-5 text-app-secondary">
                {promptDetail.default_text}
              </pre>
            </details>
          ) : null}
        </>
      )}
    </div>
  )
}

function formatDateTime(value: string): string {
  if (!value) return ""
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString()
}
