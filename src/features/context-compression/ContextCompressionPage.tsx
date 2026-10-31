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
            上下文压缩策略
          </CompressionMainTabButton>
          <CompressionMainTabButton
            active={activeTab === "system_spec"}
            onClick={() => setActiveTab("system_spec")}
          >
            自定义压缩系统提示词 (T0/T1/T2)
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

/** 上下文压缩策略面板 */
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

  const [selectedOpenAiCompactPolicyId, setSelectedOpenAiCompactPolicyId] = useState<string>("")
  const [isDirty, setIsDirty] = useState(false)

  useEffect(() => {
    if (settings) {
      setSelectedOpenAiCompactPolicyId(settings.openai_responses_compaction_policy_group_id ?? "")
      setIsDirty(false)
    }
  }, [settings])

  const handleSelectOpenAiCompactPolicy = (value: string) => {
    setSelectedOpenAiCompactPolicyId(value)
    setIsDirty(
      value !== (settings?.openai_responses_compaction_policy_group_id ?? "")
    )
  }

  const saveMutation = useMutation({
    mutationFn: (body: {
      llm_policy_group_id: string | null
      openai_responses_compaction_policy_group_id: string | null
    }) => updateContextCompressionSettings(body),
    onSuccess: (updated) => {
      queryClient.setQueryData(["context-compression", "settings"], updated)
      void queryClient.invalidateQueries({ queryKey: ["context-compression", "settings"] })
      setIsDirty(false)
      notify({
        title: "保存成功",
        message: "上下文压缩策略配置已更新。",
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

  const handleSave = () => {
    saveMutation.mutate({
      llm_policy_group_id: null,
      openai_responses_compaction_policy_group_id: selectedOpenAiCompactPolicyId ? selectedOpenAiCompactPolicyId : null,
    })
  }

  // OpenAI 云端流内压缩策略选项（仅过滤开启了云端压缩的策略组）
  const openAiCompactPolicyOptions: DarkSelectOption[] = useMemo(() => {
    const list: DarkSelectOption[] = [
      {
        value: "",
        label: "未配置（回退使用业务 Agent 自身绑定的策略组）",
      },
    ]
    policies
      .filter((p) => p.enable_openai_responses_compact)
      .forEach((p) => {
        list.push({
          value: p.policy_group_id,
          label: `${p.name || p.policy_group_id} (${p.policy_group_id})`,
        })
      })
    return list
  }, [policies])

  return (
    <div className="mx-auto max-w-4xl space-y-8 p-6">
      {/* 头部保存按钮与说明 */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between border-b border-app-border/80 pb-5">
        <div>
          <h2 className="text-base font-semibold text-app-primary">
            上下文压缩策略配置
          </h2>
          <p className="mt-1 text-xs text-app-muted">
            配置全局 OpenAI Responses 原生云端流内压缩策略组，并查看自定义上下文压缩（T0 / T1 / T2）的模型跟随规则。
          </p>
        </div>
        <button
          type="button"
          onClick={handleSave}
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

      {/* 模块一：OpenAI 官方云端流内压缩策略组（用户重点配置） */}
      <div className="space-y-3 rounded-xl border border-app-border/80 bg-app-surface/50 p-5">
        <div>
          <h3 className="text-sm font-semibold text-app-primary">
            OpenAI Responses 原生云端流内压缩策略组
          </h3>
          <p className="mt-1 text-xs text-app-muted leading-relaxed">
            配置用于向底层发送原生流内压缩触发（<code className="text-[11px] bg-app-bg px-1 py-0.5 rounded">compaction_trigger</code>）的全局执行策略组。
            实现云端压缩服务商与业务 Agent 大模型服务商的彻底解耦。即使业务 Agent 接入的是不支持原生压缩的中转服务商，也能通过此处的专用压缩策略组（支持多服务商候选、多 API Key 轮换与容灾重试）顺利完成流内上下文压缩。
          </p>
        </div>
        <div className="pt-2">
          <label className="block text-xs font-medium text-app-secondary mb-1.5">
            云端压缩执行策略组（仅列出已勾选“开启云端上下文压缩”的策略组）
          </label>
          <DarkSelect
            value={selectedOpenAiCompactPolicyId}
            onChange={handleSelectOpenAiCompactPolicy}
            options={openAiCompactPolicyOptions}
            placeholder="选择云端压缩策略组..."
          />
        </div>
      </div>

      {/* 模块二：自定义上下文压缩（T0 / T1 / T2）模型跟随策略说明 */}
      <div className="space-y-3 rounded-xl border border-app-border/80 bg-app-surface/50 p-5">
        <div>
          <h3 className="text-sm font-semibold text-app-primary">
            自定义上下文压缩模型策略（T0 / T1 / T2 自动跟随以命中缓存）
          </h3>
          <p className="mt-1 text-xs text-app-muted leading-relaxed">
            针对未启用云端流内压缩的模型渠道，系统采用三级自定义上下文压缩架构。为确保压缩分支会话最大化命中主会话的 Prompt Cache，自定义压缩不单独配置外部模型策略组，而是默认跟随对应 Agent 当前正在使用的模型策略与工具定义全集：
          </p>
        </div>
        <ul className="space-y-2 pt-1 text-xs text-app-secondary leading-relaxed list-disc pl-5">
          <li>
            <span className="font-medium text-app-primary">T0 父会话上下文提炼（context_extractor）</span>：
            创建子 Agent 时，若父会话历史达到 20k tokens 阈值，自动跟随<span className="font-medium text-app-primary">父 Agent 当前使用的模型策略</span>，直接复用父会话历史前缀缓存提炼子任务背景。
          </li>
          <li>
            <span className="font-medium text-app-primary">T1 问题段读写压缩（context_read_extractor）</span>：
            问题段调用 <code className="text-[11px] bg-app-bg px-1 py-0.5 rounded">resolve</code> 闭合后，自动跟随<span className="font-medium text-app-primary">当前 Agent 使用的模型策略</span>，对段内读调用进行异步提炼并合入 <code className="text-[11px] bg-app-bg px-1 py-0.5 rounded">file_modify</code> 累积净变化。
          </li>
          <li>
            <span className="font-medium text-app-primary">T2 全局高水位压缩（context_compactor）</span>：
            全部 T1 完成后上下文仍达到 350k tokens 高水位时，阻塞主会话并自动跟随<span className="font-medium text-app-primary">当前 Agent 使用的模型策略</span>，对已终结问题、挂起问题已闭合段及历史通信执行压缩裁剪至 200k 目标预算。
          </li>
        </ul>
      </div>
    </div>
  )
}

/** 自定义压缩系统提示词只读视图 */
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
