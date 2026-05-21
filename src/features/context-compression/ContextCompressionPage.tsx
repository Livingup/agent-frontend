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

const WORKER_GROUP_ORDER: ContextCompressionWorkerGroup[] = [
  "section",
  "final_assembly",
  "final_verification",
]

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

  const inputMode: ContextCompressionInputMode = settings?.input_mode ?? "transcript_snapshot"

  const promptQuery = useQuery({
    queryKey: ["context-compression", "worker-prompt", selectedWorkerName, inputMode],
    queryFn: () =>
      getContextCompressionWorkerPrompt(selectedWorkerName as string, inputMode),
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
  }, [promptQuery.data, selectedWorkerName, inputMode])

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
      setEditorMessage({ tone: "info", text: "已保存自定义 prompt。" })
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
      setEditorMessage({ tone: "info", text: "已恢复内置默认 prompt。" })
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
      <div className="flex h-full items-center justify-center bg-[#101112] text-sm text-slate-400">
        <Loader2 size={16} className="mr-2 animate-spin" />
        加载中…
      </div>
    )
  }

  if (settingsQuery.error || workersQuery.error || !settings) {
    const err = settingsQuery.error || workersQuery.error
    return (
      <div className="flex h-full items-center justify-center bg-[#101112] px-6 text-sm text-red-400">
        <AlertCircle size={16} className="mr-2" />
        {err instanceof Error ? err.message : "加载失败"}
      </div>
    )
  }

  return (
    <div className="flex h-full bg-[#101112]">
      <aside className="h-full w-56 shrink-0 overflow-auto border-r border-white/10 bg-[#101112] px-2 py-4">
        <WorkerList
          workers={workers}
          selectedKey={selectedWorkerName ?? ""}
          onSelect={setSelectedWorkerName}
          inputMode={inputMode}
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
          onSave={(policyGroupId) =>
            settingsMutation.mutate({ llm_policy_group_id: policyGroupId })
          }
        />
        <div className="min-h-0 flex-1 overflow-auto">
          <WorkerDetailPanel
            worker={selectedWorker}
            promptDetail={promptQuery.data ?? null}
            promptLoading={promptQuery.isLoading}
            promptError={promptQuery.error}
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
                mode: inputMode,
                overrideText: draftText,
              })
            }}
            onResetPrompt={() => {
              if (!selectedWorker) return
              resetPromptMutation.mutate({
                worker: selectedWorker.name,
                mode: inputMode,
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
                      ? "bg-blue-500/10 text-slate-100"
                      : "text-slate-400 hover:bg-white/[0.06] hover:text-slate-200",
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
  onSave: (policyGroupId: string | null) => void
}) {
  const initial = settings.llm_policy_group_id ?? ""
  const [draft, setDraft] = useState<string>(initial)
  useEffect(() => {
    setDraft(initial)
  }, [initial])
  const dirty = draft !== initial

  const policyMissing = settings.llm_policy_group_status === "missing"

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-white/10 bg-[#101112] px-6 py-3">
      <h1 className="text-base font-semibold text-slate-100">上下文压缩</h1>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <label className="text-xs text-slate-400">LLM 执行策略组</label>
        {policiesLoading ? (
          <div className="inline-flex h-8 items-center gap-2 rounded-md border border-white/10 bg-white/[0.04] px-3 text-xs text-slate-400">
            <Loader2 size={12} className="animate-spin" />
            加载中
          </div>
        ) : policiesError ? (
          <span className="text-xs text-red-400">策略列表加载失败</span>
        ) : (
          <select
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            disabled={saving}
            className="h-8 min-w-[16rem] rounded-md border border-white/10 bg-white/[0.04] px-2 text-xs text-slate-100 outline-none focus:border-white/25"
          >
            <option value="">未选择（保存后压缩将无法运行）</option>
            {policies.map((policy) => (
              <option key={policy.policy_group_id} value={policy.policy_group_id}>
                {policy.name ? `${policy.name} (${policy.policy_group_id})` : policy.policy_group_id}
                {policy.enabled ? "" : "（已禁用）"}
              </option>
            ))}
            {policyMissing && initial && !policies.some((p) => p.policy_group_id === initial) ? (
              <option value={initial}>{`${initial}（已绑定但不在列表中）`}</option>
            ) : null}
          </select>
        )}
        <button
          type="button"
          onClick={() => onSave(draft ? draft : null)}
          disabled={!dirty || saving}
          className="inline-flex h-8 items-center gap-1 rounded-md bg-blue-600 px-3 text-xs font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? <Loader2 size={12} className="animate-spin" /> : <Save size={12} />}
          保存
        </button>
        <PolicyStatusHint
          status={settings.llm_policy_group_status}
          message={settings.llm_policy_group_status_message}
        />
        {saveError ? (
          <span className="text-xs text-red-400">
            {saveError instanceof Error ? saveError.message : "保存失败"}
          </span>
        ) : null}
      </div>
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
      <div className="flex h-full items-center justify-center px-6 text-sm text-slate-500">
        请选择左侧 Worker 进行查看与编辑。
      </div>
    )
  }

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 px-6 py-5">
      <div>
        <h2 className="text-lg font-semibold text-slate-100">{worker.title}</h2>
        <p className="mt-1 text-xs leading-5 text-slate-400">{worker.description}</p>
      </div>

      {promptError ? (
        <div className="flex items-start gap-2 rounded-md border border-red-400/30 bg-red-500/10 p-2 text-xs text-red-200">
          <AlertCircle size={12} className="mt-0.5 shrink-0" />
          <div>{promptError instanceof Error ? promptError.message : "Prompt 加载失败"}</div>
        </div>
      ) : null}

      {promptLoading || !promptDetail ? (
        <div className="flex flex-1 items-center justify-center text-sm text-slate-500">
          <Loader2 size={14} className="mr-2 animate-spin" />
          正在加载 prompt
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {promptDetail.use_default ? (
              <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-0.5 text-slate-300">
                使用内置默认
              </span>
            ) : (
              <span className="rounded-md border border-blue-400/30 bg-blue-500/10 px-2 py-0.5 text-blue-200">
                使用用户自定义
              </span>
            )}
            <span>更新于 {formatDateTime(promptDetail.updated_at)}</span>
          </div>

          <div className="min-h-0 flex-1">
            <textarea
              value={draftText}
              onChange={(event) => onDraftChange(event.target.value)}
              spellCheck={false}
              className="h-full w-full resize-none rounded-md border border-white/10 bg-white/[0.03] px-3 py-2 font-mono text-sm leading-6 text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/25"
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
              className="inline-flex h-8 items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-3 text-xs text-slate-300 transition hover:border-white/20 disabled:cursor-not-allowed disabled:opacity-40"
              title="放弃当前编辑，恢复到服务器最新版本"
            >
              放弃编辑
            </button>
            <button
              type="button"
              onClick={onResetPrompt}
              disabled={resetting || promptDetail.use_default}
              className="ml-auto inline-flex h-8 items-center gap-1 rounded-md border border-white/10 bg-white/[0.03] px-3 text-xs text-slate-300 transition hover:border-amber-300/40 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
              title="清空自定义内容，恢复为内置默认 prompt"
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
            <details className="rounded-md border border-white/10 bg-white/[0.02] px-3 py-2 text-xs text-slate-300">
              <summary className="cursor-pointer text-slate-300">
                查看内置默认 prompt（只读）
              </summary>
              <pre className="mt-2 max-h-72 overflow-auto whitespace-pre-wrap font-mono text-[11px] leading-5 text-slate-400">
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
