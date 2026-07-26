import { useEffect, useMemo, useRef, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { AlertCircle, Copy, Loader2, RotateCcw, Save } from "lucide-react"

import {
  type ContextCompressionPolicyStatus,
  type ContextCompressionProfileSummary,
  type ContextCompressionSettings,
  type ContextCompressionWorker,
  type ContextCompressionWorkerPromptDetail,
  getContextCompressionQualityAnalysisText,
  getContextCompressionSettings,
  getContextCompressionWorkerPrompt,
  listContextCompressionProfiles,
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
import { useAppConfirm, useAppNotification } from "@/shared/interaction/AppInteractionProvider"

export function ContextCompressionPage() {
  const queryClient = useQueryClient()
  const confirm = useAppConfirm()
  const { notify } = useAppNotification()
  const profileConfirmationRef = useRef<string | null>(null)

  const settingsQuery = useQuery({
    queryKey: ["context-compression", "settings"],
    queryFn: getContextCompressionSettings,
  })
  const profilesQuery = useQuery({
    queryKey: ["context-compression", "profiles"],
    queryFn: listContextCompressionProfiles,
  })
  const policiesQuery = useQuery({
    queryKey: ["llm", "execution-policies"],
    queryFn: listLlmExecutionPolicies,
  })

  const settings = settingsQuery.data
  const profiles = profilesQuery.data ?? []
  const policies = policiesQuery.data ?? []

  const [browsingProfileId, setBrowsingProfileId] = useState<string | null>(null)
  useEffect(() => {
    if (!settings) return
    if (browsingProfileId === null) {
      setBrowsingProfileId(settings.active_profile_id)
    }
  }, [settings, browsingProfileId])

  const activeProfileId = settings?.active_profile_id ?? null
  const currentBrowsingId = browsingProfileId ?? activeProfileId

  const workersQuery = useQuery({
    queryKey: ["context-compression", "workers", currentBrowsingId],
    queryFn: () => listContextCompressionWorkers(currentBrowsingId as string),
    enabled: Boolean(currentBrowsingId),
  })
  const workers = workersQuery.data ?? []

  const [selectedWorkerName, setSelectedWorkerName] = useState<string | null>(null)
  useEffect(() => {
    if (workers.length === 0) {
      setSelectedWorkerName(null)
      return
    }
    if (!selectedWorkerName || !workers.some((w) => w.name === selectedWorkerName)) {
      setSelectedWorkerName(workers[0].name)
    }
  }, [workers, selectedWorkerName])

  const promptQuery = useQuery({
    queryKey: ["context-compression", "worker-prompt", currentBrowsingId, selectedWorkerName],
    queryFn: () =>
      getContextCompressionWorkerPrompt(currentBrowsingId as string, selectedWorkerName as string),
    enabled: Boolean(currentBrowsingId && selectedWorkerName),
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
  }, [promptQuery.data, selectedWorkerName, currentBrowsingId])

  const dirty = draftText !== editorBaseline
  const compressionInteractionStateRef = useRef({
    browsingProfileId: currentBrowsingId,
    activeProfileId,
    selectedWorkerName,
    draftText,
    editorBaseline,
    llmPolicyGroupId: settings?.llm_policy_group_id ?? null,
    profileIds: profiles.map((profile) => profile.profile_id),
  })
  compressionInteractionStateRef.current = {
    browsingProfileId: currentBrowsingId,
    activeProfileId,
    selectedWorkerName,
    draftText,
    editorBaseline,
    llmPolicyGroupId: settings?.llm_policy_group_id ?? null,
    profileIds: profiles.map((profile) => profile.profile_id),
  }

  const settingsMutation = useMutation({
    mutationFn: updateContextCompressionSettings,
    onSuccess: (next) => {
      queryClient.setQueryData(["context-compression", "settings"], next)
      queryClient.invalidateQueries({ queryKey: ["context-compression", "profiles"] })
    },
  })
  const settingsMutationPendingRef = useRef(settingsMutation.isPending)
  settingsMutationPendingRef.current = settingsMutation.isPending

  const savePromptMutation = useMutation({
    mutationFn: ({
      profileId,
      worker,
      overrideText,
    }: {
      profileId: string
      worker: string
      overrideText: string
    }) =>
      updateContextCompressionWorkerPrompt(profileId, worker, {
        override_text: overrideText,
      }),
    onSuccess: (next) => {
      queryClient.setQueryData(
        ["context-compression", "worker-prompt", next.profile_id, next.worker_name],
        next,
      )
      queryClient.invalidateQueries({ queryKey: ["context-compression", "workers", next.profile_id] })
      setEditorBaseline(next.effective_text)
      setDraftText(next.effective_text)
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
    mutationFn: ({ profileId, worker }: { profileId: string; worker: string }) =>
      resetContextCompressionWorkerPrompt(profileId, worker),
    onSuccess: (next) => {
      queryClient.setQueryData(
        ["context-compression", "worker-prompt", next.profile_id, next.worker_name],
        next,
      )
      queryClient.invalidateQueries({ queryKey: ["context-compression", "workers", next.profile_id] })
      setEditorBaseline(next.effective_text)
      setDraftText(next.effective_text)
      setEditorMessage({
        tone: "info",
        text: "已清除自定义 override，当前使用代码内置默认 prompt。",
      })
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

  const requestBrowseProfile = async (profileId: string) => {
    const snapshot = { ...compressionInteractionStateRef.current }
    if (profileId === snapshot.browsingProfileId || profileConfirmationRef.current !== null) return
    profileConfirmationRef.current = `browse:${profileId}`
    try {
      if (snapshot.draftText !== snapshot.editorBaseline) {
        const confirmed = await confirm({
          title: "切换浏览套件",
          description: "当前 prompt 有未保存修改，切换浏览套件将丢弃编辑。",
          confirmLabel: "放弃修改并切换",
          cancelLabel: "继续编辑",
          tone: "warning",
        })
        if (!confirmed) return
      }
      const latest = compressionInteractionStateRef.current
      if (
        latest.browsingProfileId !== snapshot.browsingProfileId
        || latest.selectedWorkerName !== snapshot.selectedWorkerName
        || latest.draftText !== snapshot.draftText
        || latest.editorBaseline !== snapshot.editorBaseline
        || !latest.profileIds.includes(profileId)
      ) {
        notify({
          title: "未切换浏览套件",
          message: "确认期间当前套件、Worker 或 prompt 草稿已变化，请重新操作。",
          tone: "warning",
        })
        return
      }
      setBrowsingProfileId(profileId)
      setSelectedWorkerName(null)
      setEditorMessage(null)
    } finally {
      if (profileConfirmationRef.current === `browse:${profileId}`) profileConfirmationRef.current = null
    }
  }

  const activateProfile = async (profileId: string) => {
    const snapshot = { ...compressionInteractionStateRef.current }
    if (profileId === snapshot.activeProfileId || profileConfirmationRef.current !== null || settingsMutation.isPending) return
    profileConfirmationRef.current = `activate:${profileId}`
    try {
      const confirmed = await confirm({
        title: "设为当前生效套件",
        description: "该设置仅对之后新触发的压缩任务生效；进行中的压缩不会切换流水线。",
        confirmLabel: "设为当前生效",
        cancelLabel: "取消",
        tone: "primary",
      })
      if (!confirmed) return
      const latest = compressionInteractionStateRef.current
      if (
        latest.activeProfileId !== snapshot.activeProfileId
        || latest.llmPolicyGroupId !== snapshot.llmPolicyGroupId
        || !latest.profileIds.includes(profileId)
        || settingsMutationPendingRef.current
      ) {
        notify({
          title: "未切换生效套件",
          message: "确认期间上下文压缩设置或目标套件已变化，请重新操作。",
          tone: "warning",
        })
        return
      }
      settingsMutation.mutate({
        llm_policy_group_id: snapshot.llmPolicyGroupId,
        active_profile_id: profileId,
      })
    } finally {
      if (profileConfirmationRef.current === `activate:${profileId}`) profileConfirmationRef.current = null
    }
  }

  if (settingsQuery.isLoading || profilesQuery.isLoading) {
    return (
      <div className="flex h-full items-center justify-center bg-app-bg text-sm text-app-secondary">
        <Loader2 size={16} className="mr-2 animate-spin" />
        加载中…
      </div>
    )
  }

  if (settingsQuery.error || profilesQuery.error || !settings) {
    const err = settingsQuery.error || profilesQuery.error
    return (
      <div className="flex h-full items-center justify-center bg-app-bg px-6 text-sm text-red-400">
        <AlertCircle size={16} className="mr-2" />
        {err instanceof Error ? err.message : "加载失败"}
      </div>
    )
  }

  return (
    <div className="flex h-full flex-col bg-app-bg">
      <div className="border-b border-app-border/80 px-6 py-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <h1 className="text-base font-semibold text-app-primary">上下文压缩</h1>
            <p className="mt-1 text-xs text-app-secondary">
              浏览套件用于编辑角色 prompt；当前生效套件决定后续压缩任务使用的流水线。
            </p>
          </div>
          <div className="rounded-md border border-app-border/80 bg-app-surface/80 px-2.5 py-1 text-xs text-app-secondary">
            当前生效：
            <span className="ml-1 font-medium text-app-primary">{activeProfileId}</span>
          </div>
        </div>
        <ProfileCards
          profiles={profiles}
          activeProfileId={activeProfileId}
          browsingProfileId={currentBrowsingId}
          activating={settingsMutation.isPending}
          onBrowse={requestBrowseProfile}
          onActivate={activateProfile}
        />
        <QualityAnalysisTool />
      </div>

      <div className="flex min-h-0 flex-1">
        <aside className="h-full w-72 shrink-0 overflow-auto border-r border-app-border/80 bg-app-bg px-2 py-4">
          {workersQuery.isLoading ? (
            <div className="flex items-center gap-2 px-2 text-xs text-app-secondary">
              <Loader2 size={12} className="animate-spin" />
              加载角色…
            </div>
          ) : workersQuery.error ? (
            <div className="px-2 text-xs text-red-400">
              {workersQuery.error instanceof Error ? workersQuery.error.message : "角色加载失败"}
            </div>
          ) : (
            <WorkerList
              workers={workers}
              selectedKey={selectedWorkerName ?? ""}
              browsingProfileId={currentBrowsingId ?? ""}
              onSelect={setSelectedWorkerName}
            />
          )}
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
              settingsMutation.mutate({
                llm_policy_group_id: policyGroupId,
                active_profile_id: settings.active_profile_id,
              })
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
              dirty={dirty}
              saving={savePromptMutation.isPending}
              resetting={resetPromptMutation.isPending}
              editorMessage={editorMessage}
              onSavePrompt={() => {
                if (!selectedWorker || !currentBrowsingId) return
                if (!draftText.trim()) {
                  setEditorMessage({ tone: "error", text: "Prompt 不能为空。" })
                  return
                }
                savePromptMutation.mutate({
                  profileId: currentBrowsingId,
                  worker: selectedWorker.name,
                  overrideText: draftText,
                })
              }}
              onResetPrompt={() => {
                if (!selectedWorker || !currentBrowsingId) return
                resetPromptMutation.mutate({
                  profileId: currentBrowsingId,
                  worker: selectedWorker.name,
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
    </div>
  )
}

function ProfileCards({
  profiles,
  activeProfileId,
  browsingProfileId,
  activating,
  onBrowse,
  onActivate,
}: {
  profiles: ContextCompressionProfileSummary[]
  activeProfileId: string | null
  browsingProfileId: string | null
  activating: boolean
  onBrowse: (profileId: string) => void
  onActivate: (profileId: string) => void
}) {
  return (
    <div className="grid gap-3 md:grid-cols-2">
      {profiles.map((profile) => {
        const isActive = profile.profile_id === activeProfileId
        const isBrowsing = profile.profile_id === browsingProfileId
        const stageChips = profile.stage_summary
          .map((stage) => `${stage.mode === "serial" ? "串行" : "并行"}×${stage.worker_count}`)
          .join(" → ")
        return (
          <div
            key={profile.profile_id}
            className={[
              "rounded-lg border bg-app-surface/80 p-3 transition",
              isBrowsing ? "border-blue-400/50 ring-1 ring-blue-400/30" : "border-app-border/80",
            ].join(" ")}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-medium text-app-primary">{profile.title}</div>
                <div className="mt-1 text-xs leading-5 text-app-secondary">{profile.description}</div>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                {isActive ? (
                  <span className="rounded-md border border-emerald-400/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] text-emerald-200">
                    当前生效
                  </span>
                ) : null}
                {isBrowsing ? (
                  <span className="rounded-md border border-blue-400/30 bg-blue-500/10 px-2 py-0.5 text-[11px] text-blue-200">
                    浏览中
                  </span>
                ) : null}
              </div>
            </div>
            <div className="mt-2 text-[11px] text-app-muted">{stageChips || "无阶段摘要"}</div>
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => onBrowse(profile.profile_id)}
                className="inline-flex h-8 items-center rounded-md border border-app-border/80 bg-app-bg px-3 text-xs text-app-secondary transition hover:border-app-border-strong hover:text-app-primary"
              >
                浏览此套角色
              </button>
              <button
                type="button"
                disabled={isActive || activating}
                onClick={() => onActivate(profile.profile_id)}
                className="inline-flex h-8 items-center rounded-md bg-blue-600 px-3 text-xs font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {isActive ? "已是当前生效" : "设为当前生效"}
              </button>
            </div>
          </div>
        )
      })}
    </div>
  )
}

function WorkerList({
  workers,
  selectedKey,
  browsingProfileId,
  onSelect,
}: {
  workers: ContextCompressionWorker[]
  selectedKey: string
  browsingProfileId: string
  onSelect: (name: string) => void
}) {
  const grouped = useMemo(() => {
    const order: string[] = []
    const map = new Map<string, ContextCompressionWorker[]>()
    for (const worker of workers) {
      const key = worker.group_label || worker.group
      if (!map.has(key)) {
        map.set(key, [])
        order.push(key)
      }
      map.get(key)!.push(worker)
    }
    return order.map((label) => ({ label, items: map.get(label) ?? [] }))
  }, [workers])

  return (
    <div className="space-y-4">
      {grouped.map(({ label, items }) => (
        <section key={label}>
          <div className="mb-1.5 px-1 py-0.5 text-[11px] font-medium text-slate-600" title={label}>
            {label}
          </div>
          <div className="space-y-1">
            {items.map((worker) => {
              const selected = worker.name === selectedKey
              const status =
                worker.prompt_status[browsingProfileId] ??
                Object.values(worker.prompt_status)[0]
              const isCustom = status ? !status.use_default : false
              const modeLabel =
                worker.stage_mode === "serial"
                  ? "串行"
                  : worker.stage_mode === "parallel"
                    ? "并发"
                    : null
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
                  {modeLabel ? (
                    <span className="shrink-0 rounded border border-app-border/70 px-1 py-0.5 text-[10px] text-app-muted">
                      {modeLabel}
                    </span>
                  ) : null}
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

  const options = useMemo<DarkSelectOption[]>(() => {
    const policyOptions: DarkSelectOption[] = policies.map((policy) => {
      const baseLabel =
        policy.name && policy.name !== policy.policy_group_id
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
      <label className="text-xs text-app-secondary">LLM 执行策略组（全局共享）</label>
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
      <button
        type="button"
        onClick={() => onSave(draft ? draft : null)}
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
        <div className="mt-2 flex flex-wrap gap-2 text-[11px] text-app-muted">
          <span className="rounded border border-app-border/70 px-1.5 py-0.5">{worker.name}</span>
          {worker.stage_id ? (
            <span className="rounded border border-app-border/70 px-1.5 py-0.5">阶段 {worker.stage_id}</span>
          ) : null}
          {worker.input_builder ? (
            <span className="rounded border border-app-border/70 px-1.5 py-0.5">
              输入 {worker.input_builder === "native_history_with_upstream_sections" ? "历史 + 上游范围" : "原生历史"}
            </span>
          ) : null}
        </div>
        <p className="mt-1 text-xs text-app-muted">
          PG 只保存该 Profile 下的用户自定义 override；默认 prompt 来自当前代码版本。
        </p>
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
            >
              放弃编辑
            </button>
            <button
              type="button"
              onClick={onResetPrompt}
              disabled={resetting || promptDetail.use_default}
              className="ml-auto inline-flex h-8 items-center gap-1 rounded-md border border-app-border/80 bg-app-surface/80 px-3 text-xs text-app-secondary transition hover:border-amber-300/40 hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {resetting ? <Loader2 size={12} className="animate-spin" /> : <RotateCcw size={12} />}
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

          {!promptDetail.use_default && promptDetail.default_text !== promptDetail.effective_text ? (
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

function QualityAnalysisTool() {
  const [jobId, setJobId] = useState("")
  const [text, setText] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [copyHint, setCopyHint] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)

  const loadText = async () => {
    const trimmed = jobId.trim()
    if (!trimmed) {
      setError("请输入 job_id。")
      setText("")
      return
    }
    setLoading(true)
    setError(null)
    setCopyHint(null)
    try {
      const result = await getContextCompressionQualityAnalysisText(trimmed)
      setText(result.text)
    } catch (err) {
      setText("")
      setError(err instanceof Error ? err.message : "加载质量分析文本失败。")
    } finally {
      setLoading(false)
    }
  }

  const copyText = async () => {
    if (!text.trim()) return
    try {
      await navigator.clipboard.writeText(text)
      setCopyHint("已复制到剪贴板。")
    } catch {
      setCopyHint("复制失败，请手动全选文本。")
    }
  }

  return (
    <div className="mt-4 rounded-lg border border-app-border/80 bg-app-surface/70 p-3">
      <div className="mb-2 text-sm font-medium text-app-primary">压缩质量分析文本</div>
      <p className="mb-3 text-xs leading-5 text-app-secondary">
        输入已完成压缩的 job_id，生成可直接复制给 AI 的质量分析样本（native_history + 最终 Markdown）。
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input
          value={jobId}
          onChange={(event) => setJobId(event.target.value)}
          placeholder="ccjob-..."
          className="h-9 min-w-[18rem] flex-1 rounded-md border border-app-border/80 bg-app-bg px-3 text-sm text-app-primary outline-none placeholder:text-app-subtle focus:border-app-border-strong"
        />
        <button
          type="button"
          onClick={() => void loadText()}
          disabled={loading}
          className="inline-flex h-9 items-center gap-1 rounded-md bg-blue-600 px-3 text-xs font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {loading ? <Loader2 size={12} className="animate-spin" /> : null}
          生成文本
        </button>
        <button
          type="button"
          onClick={() => void copyText()}
          disabled={!text.trim()}
          className="inline-flex h-9 items-center gap-1 rounded-md border border-app-border/80 bg-app-bg px-3 text-xs text-app-secondary transition hover:border-app-border-strong hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Copy size={12} />
          一键复制
        </button>
      </div>
      {error ? <div className="mt-2 text-xs text-red-400">{error}</div> : null}
      {copyHint ? <div className="mt-2 text-xs text-emerald-300">{copyHint}</div> : null}
      {text ? (
        <textarea
          value={text}
          readOnly
          spellCheck={false}
          className="mt-3 h-56 w-full resize-y rounded-md border border-app-border/80 bg-app-bg px-3 py-2 font-mono text-[11px] leading-5 text-app-secondary outline-none"
        />
      ) : null}
    </div>
  )
}

function formatDateTime(value: string): string {
  if (!value) return ""
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return value
  return parsed.toLocaleString()
}
