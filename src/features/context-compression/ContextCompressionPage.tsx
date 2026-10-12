import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { Copy, Loader2, Save } from "lucide-react"
import mermaid from "mermaid"
import ReactMarkdown from "react-markdown"

import {
  getContextCompressionSettings,
  getObserverPrompt,
  updateContextCompressionSettings,
} from "@/features/context-compression/contextCompressionApi"
import { listLlmExecutionPolicies } from "@/features/settings/settingsApi"
import { DarkSelect, type DarkSelectOption } from "@/shared/components/DarkSelect"
import { useAppNotification } from "@/shared/interaction/AppInteractionProvider"

const MERMAID_SEQUENCE_CODE = `sequenceDiagram
    autonumber
    actor User as 用户 (User)
    participant Engine as 业务引擎 (Business Agent)
    participant ConvDB as 会话存储 (Conversation DB)
    participant Slicer as 增量切片器 (Unit Slicer)
    participant Observer as 上下文观察者 (Context Observer)
    participant NoteStore as Task Note 存储 (Note Store)
    participant Assembler as 上下文热组装 (Context Assembler)

    Note over User,Engine: 1. 业务轮次执行阶段 (Business Execution)
    User->>Engine: 发送任务指令或业务对话
    Engine->>Engine: 执行业务 Tool Calls & 多轮交互
    Engine->>ConvDB: 追加消息并持久化 task_note_tracking (Token/Index)
    ConvDB-->>Engine: 消息持久化完成

    Note over Engine,Slicer: 2. 物理断点切片判断 (80k Token / 步长门禁)
    Engine->>Slicer: 检查增量状态 (当前消息 vs covered_until_message_id)
    alt 未达到切片阈值 (增量 < 80k Tokens)
        Slicer-->>Engine: 维持现有短尾历史，前台无感
    else 达到切片阈值 (增量 >= 80k Tokens 或指定步长)
        Slicer->>ConvDB: 拉取增量切片 [covered_until + 1, current_boundary]
        ConvDB-->>Slicer: 返回增量历史消息
        
        Note over Slicer,Observer: 3. 异步后台触发观察者 (Async Observer Driving)
        Slicer->>Observer: 派发异步任务: 增量切片 + 当前 Task Note 快照
        Note over Observer: Observer 注入 system_note_update 提示词<br/>结合 5 大认知层级与 4 项原子工具分析切片
        
        loop 观察者工具调用更新
            Observer->>NoteStore: task_note_record_event / add_fact / update_phase
            NoteStore-->>Observer: 确认更新局部状态
        end
        
        Observer->>NoteStore: 提交版本推进 (Watermark 推进至 current_boundary)
        NoteStore->>ConvDB: 同步会话断点 watermark 水位
        NoteStore-->>Observer: Task Note 更新完成 (无感收敛)
    end

    Note over Engine,Assembler: 4. 下一轮上下文无感热组装 (Context Hot Replacement)
    User->>Engine: 下一轮任务提问
    Engine->>Assembler: 请求装配 Prompt 上下文
    Assembler->>NoteStore: 读取最新 Task Note (版本化结构化系统笔记)
    NoteStore-->>Assembler: 返回 Task Note 结构化文本
    Assembler->>ConvDB: 仅截取 covered_until_message_id 之后的短尾增量历史
    ConvDB-->>Assembler: 返回短尾增量消息
    Assembler->>Assembler: 动态注入 Task Note 系统段落 + 拼接短尾增量
    Assembler-->>Engine: 输出轻量级 Prompt (长历史物理压缩，彻底消除 Token 膨胀)
    Engine->>Engine: 开启高效推理与业务处理`

type CompressionMainTab = "policy" | "system_spec"
type SystemSpecSubTab = "prompt" | "sequence"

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
            观察者驱动策略
          </CompressionMainTabButton>
          <CompressionMainTabButton
            active={activeTab === "system_spec"}
            onClick={() => setActiveTab("system_spec")}
          >
            上下文压缩系统说明
          </CompressionMainTabButton>
        </div>
      </div>

      {/* 内容区域 */}
      <div className="h-[calc(100%-3.25rem)] min-h-0 overflow-y-auto">
        {activeTab === "policy" ? <ObserverPolicyPanel /> : <SystemSpecPanel />}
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

function CompressionSubTabButton({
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
        "rounded-lg px-3.5 py-1.5 text-xs font-medium transition focus:outline-none focus:ring-2 focus:ring-blue-400",
        active
          ? "border border-blue-200 bg-blue-50 font-semibold text-blue-700 shadow-2xs"
          : "border border-transparent text-app-muted hover:bg-app-surface hover:text-app-primary",
      ].join(" ")}
    >
      {children}
    </button>
  )
}

/** 观察者驱动策略面板 */
function ObserverPolicyPanel() {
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
        message: "观察者驱动策略已更新。",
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
        label: "未配置（使用系统全局默认策略）",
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
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <section className="rounded-2xl border border-app-border/80 bg-app-surface/88 p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-app-primary">
              观察者驱动策略
            </h2>
            <p className="mt-1 text-xs text-app-muted">
              配置上下文观察者运行时所使用的 LLM 服务商策略。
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

        <div className="mt-5 space-y-2">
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
      </section>
    </div>
  )
}

/** 上下文压缩系统说明面板 */
function SystemSpecPanel() {
  const { notify } = useAppNotification()
  const [subTab, setSubTab] = useState<SystemSpecSubTab>("sequence")
  const [sequenceViewMode, setSequenceViewMode] = useState<"diagram" | "code">("diagram")

  const observerPromptQuery = useQuery({
    queryKey: ["context-compression", "observer-prompt"],
    queryFn: getObserverPrompt,
  })
  const observerPrompt = observerPromptQuery.data

  const copyText = (text: string, label: string) => {
    void navigator.clipboard.writeText(text)
    notify({
      title: "已复制",
      message: `${label}已复制到剪贴板。`,
      tone: "success",
    })
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      {/* 二级选项卡：Task Note 更新时序图 / 观察者系统提示词 */}
      <div className="flex items-center justify-between border-b border-app-border/70 pb-3">
        <div className="flex gap-2">
          <CompressionSubTabButton
            active={subTab === "sequence"}
            onClick={() => setSubTab("sequence")}
          >
            Task Note 更新时序图
          </CompressionSubTabButton>
          <CompressionSubTabButton
            active={subTab === "prompt"}
            onClick={() => setSubTab("prompt")}
          >
            观察者系统提示词
          </CompressionSubTabButton>
        </div>
      </div>

      {/* Task Note 更新时序图 */}
      {subTab === "sequence" && (
        <section className="rounded-2xl border border-app-border/80 bg-app-surface/88 p-6 shadow-sm">
          <div className="flex items-center justify-between border-b border-app-border/70 pb-3">
            <h3 className="text-sm font-semibold text-app-primary">
              Task Note 更新时序图
            </h3>
            <div className="flex items-center space-x-2">
              <div className="flex rounded-lg border border-app-border/80 bg-app-surface p-0.5">
                <button
                  type="button"
                  onClick={() => setSequenceViewMode("diagram")}
                  className={[
                    "rounded px-2.5 py-1 text-xs font-medium transition",
                    sequenceViewMode === "diagram"
                      ? "bg-blue-600 text-white shadow-2xs"
                      : "text-app-muted hover:text-app-primary",
                  ].join(" ")}
                >
                  图形视图
                </button>
                <button
                  type="button"
                  onClick={() => setSequenceViewMode("code")}
                  className={[
                    "rounded px-2.5 py-1 text-xs font-medium transition",
                    sequenceViewMode === "code"
                      ? "bg-blue-600 text-white shadow-2xs"
                      : "text-app-muted hover:text-app-primary",
                  ].join(" ")}
                >
                  代码视图
                </button>
              </div>

              <button
                type="button"
                onClick={() => copyText(MERMAID_SEQUENCE_CODE, "Task Note 更新时序图")}
                className="inline-flex items-center space-x-1.5 rounded-lg border border-app-border/80 bg-app-surface px-3 py-1.5 text-xs font-medium text-app-secondary transition hover:bg-app-surface-hover hover:text-app-primary shadow-2xs"
              >
                <Copy className="h-3.5 w-3.5 text-app-muted" />
                <span>复制时序图</span>
              </button>
            </div>
          </div>

          <div className="mt-4">
            {sequenceViewMode === "diagram" ? (
              <MermaidViewer chart={MERMAID_SEQUENCE_CODE} />
            ) : (
              <div className="overflow-hidden rounded-xl border border-app-border/70 bg-white">
                <pre className="max-h-[560px] overflow-auto p-4 font-mono text-xs leading-relaxed text-app-primary">
                  <code>{MERMAID_SEQUENCE_CODE}</code>
                </pre>
              </div>
            )}
          </div>
        </section>
      )}

      {/* 观察者系统提示词 */}
      {subTab === "prompt" && (
        <section className="rounded-2xl border border-app-border/80 bg-app-surface/88 p-6 shadow-sm">
          <div className="flex items-center justify-between border-b border-app-border/70 pb-3">
            <h3 className="text-sm font-semibold text-app-primary">
              观察者系统提示词
            </h3>
            <button
              type="button"
              onClick={() => copyText(observerPrompt?.prompt_text || "", "观察者系统提示词")}
              className="inline-flex items-center space-x-1.5 rounded-lg border border-app-border/80 bg-app-surface px-3 py-1.5 text-xs font-medium text-app-secondary transition hover:bg-app-surface-hover hover:text-app-primary shadow-2xs"
            >
              <Copy className="h-3.5 w-3.5 text-app-muted" />
              <span>复制提示词</span>
            </button>
          </div>

          <div className="mt-4">
            {observerPromptQuery.isLoading ? (
              <div className="flex h-48 items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
              </div>
            ) : (
              <div className="prose prose-slate max-w-none rounded-xl border border-app-border/70 bg-white p-6 text-xs leading-relaxed text-app-primary">
                <ReactMarkdown>
                  {observerPrompt?.prompt_text || "未加载到提示词内容"}
                </ReactMarkdown>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  )
}

/** 真正的 Mermaid SVG 图形渲染器 */
function MermaidViewer({ chart }: { chart: string }) {
  const [svgContent, setSvgContent] = useState<string>("")
  const [renderError, setRenderError] = useState<string | null>(null)
  const [rendering, setRendering] = useState(true)

  useEffect(() => {
    let active = true
    mermaid.initialize({
      startOnLoad: false,
      theme: "default",
      securityLevel: "loose",
      fontFamily: "Inter, ui-sans-serif, system-ui, sans-serif",
    })

    const chartId = `mermaid-seq-${Math.random().toString(36).substring(2, 9)}`
    mermaid
      .render(chartId, chart)
      .then(({ svg }) => {
        if (active) {
          setSvgContent(svg)
          setRenderError(null)
          setRendering(false)
        }
      })
      .catch((err) => {
        if (active) {
          console.error("Mermaid 渲染异常:", err)
          setRenderError(err?.message || "渲染时序图失败")
          setRendering(false)
        }
      })

    return () => {
      active = false
    }
  }, [chart])

  if (rendering) {
    return (
      <div className="flex h-64 items-center justify-center rounded-xl border border-app-border/70 bg-white p-6">
        <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
      </div>
    )
  }

  if (renderError) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-xs text-red-700">
        <div className="font-semibold">时序图渲染失败</div>
        <div className="mt-1">{renderError}</div>
      </div>
    )
  }

  return (
    <div
      className="flex justify-center overflow-x-auto rounded-xl border border-app-border/70 bg-white p-6 shadow-2xs"
      dangerouslySetInnerHTML={{ __html: svgContent }}
    />
  )
}
