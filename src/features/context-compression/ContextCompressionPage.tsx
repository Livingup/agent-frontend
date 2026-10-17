import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Loader2, Save } from "lucide-react"
import ReactMarkdown from "react-markdown"

import {
  getContextCompressionSettings,
  getInnerBrainPrompt,
  updateContextCompressionSettings,
} from "@/features/context-compression/contextCompressionApi"
import { listLlmExecutionPolicies } from "@/features/settings/settingsApi"
import { DarkSelect, type DarkSelectOption } from "@/shared/components/DarkSelect"
import { useAppNotification } from "@/shared/interaction/AppInteractionProvider"

type CompressionMainTab = "policy" | "system_spec"

export function ContextCompressionPage() {
  const [activeTab, setActiveTab] = useState<CompressionMainTab>("policy")

  return (
    <div className="h-full bg-app-bg text-app-primary">
      {/* 顶栏 Tab */}
      <div className="border-b border-app-border/80 px-6 pt-4">
        <div className="flex gap-2">
          <CompressionMainTabButton
            active={activeTab === "policy"}
            onClick={() => setActiveTab("policy")}
          >
            内脑模型策略
          </CompressionMainTabButton>
          <CompressionMainTabButton
            active={activeTab === "system_spec"}
            onClick={() => setActiveTab("system_spec")}
          >
            内脑系统提示词
          </CompressionMainTabButton>
        </div>
      </div>

      {/* 内容区域 */}
      <div className="h-[calc(100%-3.25rem)] min-h-0 overflow-y-auto">
        {activeTab === "policy" ? <InnerBrainPolicyPanel /> : <SystemSpecPanel />}
      </div>
    </div>
  )
}

function CompressionMainTabButton({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={[
        "rounded-t-lg border px-4 py-2 text-sm font-medium transition focus:outline-none focus:ring-2 focus:ring-blue-400",
        active
          ? "border-app-border/80 border-b-app-bg bg-app-bg text-app-primary"
          : "border-transparent text-app-muted hover:bg-app-surface/85 hover:text-app-secondary",
      ].join(" ")}
    >
      {children}
    </button>
  )
}

/** 内脑模型策略面板 */
function InnerBrainPolicyPanel() {
  const queryClient = useQueryClient()
  const { notify } = useAppNotification()

  const settingsQuery = useQuery({
    queryKey: ["context-compression", "settings"],
    queryFn: getContextCompressionSettings,
  })
  const policiesQuery = useQuery({
    queryKey: ["llm", "execution-policies"],
    queryFn: listLlmExecutionPolicies,
  })

  const settings = settingsQuery.data
  const policies = policiesQuery.data ?? []

  const [selectedPolicyId, setSelectedPolicyId] = useState<string>("")
  const [isDirty, setIsDirty] = useState(false)

  useEffect(() => {
    if (settings) {
      setSelectedPolicyId(settings.llm_policy_group_id ?? "")
      setIsDirty(false)
    }
  }, [settings])

  const handleSelectPolicy = (value: string) => {
    setSelectedPolicyId(value)
    setIsDirty(value !== (settings?.llm_policy_group_id ?? ""))
  }

  const saveMutation = useMutation({
    mutationFn: (newPolicyId: string) =>
      updateContextCompressionSettings({
        llm_policy_group_id: newPolicyId ? newPolicyId : null,
      }),
    onSuccess: (updated) => {
      queryClient.setQueryData(["context-compression", "settings"], updated)
      void queryClient.invalidateQueries({ queryKey: ["context-compression", "settings"] })
      setIsDirty(false)
      notify({
        title: "保存成功",
        message: "内脑模型策略已更新。",
        tone: "success",
      })
    },
    onError: (error: Error) => {
      notify({
        title: "保存失败",
        message: error.message || "更新策略失败，请检查服务状态。",
        tone: "error",
      })
    },
  })

  const policyOptions: DarkSelectOption[] = useMemo(() => {
    const list: DarkSelectOption[] = [
      {
        value: "",
        label: "未配置（使用业务 Agent 的执行策略组）",
      },
    ]
    policies.forEach((p) => {
      list.push({
        value: p.policy_group_id,
        label: `${p.name || p.policy_group_id} (${p.policy_group_id})`,
      })
    })
    return list
  }, [policies])

  return (
    <div className="mx-auto max-w-4xl space-y-4 p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-app-primary">
            内脑模型策略
          </h2>
          <p className="mt-1 text-xs text-app-muted">
            配置内脑整理已解决问题时使用的 LLM 执行策略组。
          </p>
        </div>
        <button
          type="button"
          onClick={() => saveMutation.mutate(selectedPolicyId)}
          disabled={!isDirty || saveMutation.isPending}
          className="inline-flex items-center justify-center space-x-1.5 rounded-lg bg-blue-600 px-4 py-2 text-sm font-medium text-white shadow-sm transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saveMutation.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          <span>保存策略</span>
        </button>
      </div>

      <div className="space-y-2 pt-2">
        <label className="block text-xs font-medium text-app-secondary">
          LLM 服务商策略
        </label>
        <DarkSelect
          value={selectedPolicyId}
          onChange={handleSelectPolicy}
          options={policyOptions}
          placeholder="选择策略..."
        />
      </div>
    </div>
  )
}

/** 内脑系统提示词只读视图 */
function SystemSpecPanel() {
  const promptQuery = useQuery({
    queryKey: ["context-compression", "inner-brain-prompt"],
    queryFn: getInnerBrainPrompt,
  })
  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-4 p-6">
      <p className="text-xs text-app-muted">版本：{promptQuery.data?.prompt_version ?? "—"}</p>
      <div className="prose max-w-none overflow-y-auto rounded-lg border border-app-border/80 bg-app-surface p-6 text-xs leading-relaxed text-app-primary">
        <ReactMarkdown>{promptQuery.data?.prompt_text || (promptQuery.isError ? "无法加载内脑提示词" : "加载中…")}</ReactMarkdown>
      </div>
    </div>
  )
}
