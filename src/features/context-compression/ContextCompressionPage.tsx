import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertCircle,
  Brain,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  FileCode,
  GitBranch,
  Loader2,
  RefreshCw,
  Save,
  Server,
  Sparkles,
  Wrench,
} from "lucide-react"
import ReactMarkdown from "react-markdown"

import {
  getContextCompressionSettings,
  getObserverPrompt,
  updateContextCompressionSettings,
} from "@/features/context-compression/contextCompressionApi"
import { listLlmExecutionPolicies } from "@/features/settings/settingsApi"
import { Badge } from "@/shared/components/Badge"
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
        Slicer->>ConvDB: 拉取 [covered_until + 1, current_boundary] 增量切片
        ConvDB-->>Slicer: 返回增量历史消息
        
        Note over Slicer,Observer: 3. 异步后台触发观察者 (Async Observer Driving)
        Slicer-)Observer: 派发异步任务: 增量切片 + 当前 Task Note 快照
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

type CompressionTab = "policy" | "system_spec"

export function ContextCompressionPage() {
  const [activeTab, setActiveTab] = useState<CompressionTab>("policy")

  return (
    <div className="h-full bg-app-bg text-app-primary">
      {/* 统一风格的顶栏 Tab */}
      <div className="border-b border-app-border/80 px-6 pt-4">
        <div className="flex gap-2">
          <CompressionTabButton
            active={activeTab === "policy"}
            onClick={() => setActiveTab("policy")}
          >
            观察者策略配置
          </CompressionTabButton>
          <CompressionTabButton
            active={activeTab === "system_spec"}
            onClick={() => setActiveTab("system_spec")}
          >
            上下文压缩系统说明
          </CompressionTabButton>
        </div>
      </div>

      {/* 主体面板容器 */}
      <div className="h-[calc(100%-3.25rem)] min-h-0 overflow-y-auto">
        {activeTab === "policy" ? <ObserverPolicyPanel /> : <SystemSpecPanel />}
      </div>
    </div>
  )
}

function CompressionTabButton({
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

/** 观察者驱动策略配置面板 */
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
        message: "上下文观察者 LLM 驱动策略已更新。",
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

  const isOk = settings?.llm_policy_group_status === "valid"
  const isUnset = settings?.llm_policy_group_status === "not_configured"
  const toneClass = isOk
    ? "border-emerald-200 bg-emerald-50 text-emerald-900"
    : isUnset
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : "border-red-200 bg-red-50 text-red-800"

  const statusLabel = isOk ? "可用" : isUnset ? "未配置专属策略" : settings?.llm_policy_group_status ?? "未知"

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      {/* 当前状态卡片 */}
      <section className={["rounded-2xl border p-5 shadow-sm transition", toneClass].join(" ")}>
        <div className="flex items-center justify-between">
          <div className="text-xs font-semibold uppercase tracking-wider text-app-muted">
            观察者策略运行状态
          </div>
          <button
            type="button"
            onClick={() => {
              void settingsQuery.refetch()
              void policiesQuery.refetch()
            }}
            disabled={settingsQuery.isFetching}
            className="inline-flex items-center space-x-1 rounded border border-current/20 bg-white/60 px-2 py-0.5 text-xs font-medium transition hover:bg-white/90"
          >
            <RefreshCw className={`h-3 w-3 ${settingsQuery.isFetching ? "animate-spin" : ""}`} />
            <span>刷新</span>
          </button>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-lg font-semibold">{statusLabel}</span>
          {settings?.llm_policy_group_id ? (
            <span className="rounded-full bg-white/80 px-2.5 py-0.5 font-mono text-xs font-medium text-app-primary shadow-xs">
              {settings.llm_policy_group_id}
            </span>
          ) : null}
        </div>

        {settings?.llm_policy_group_status_message && (
          <div className="mt-2 text-xs leading-5 text-red-600">
            {settings.llm_policy_group_status_message}
          </div>
        )}

        <div className="mt-4 grid gap-3 text-xs sm:grid-cols-2">
          <div className="rounded-lg bg-white/70 p-3 shadow-xs">
            <div className="text-app-muted">当前首选驱动模型</div>
            <div className="mt-1 font-medium text-app-primary">
              {settings?.active_candidate ? (
                <>
                  <span>{settings.active_candidate.model_alias || settings.active_candidate.model_id}</span>
                  <span className="ml-1.5 font-mono text-[11px] text-app-muted">
                    ({settings.active_candidate.provider_id} / {settings.active_candidate.model_binding_id})
                  </span>
                </>
              ) : (
                <span className="text-app-muted">暂无候选模型（将回退到全局默认模型）</span>
              )}
            </div>
          </div>
          <div className="rounded-lg bg-white/70 p-3 shadow-xs">
            <div className="text-app-muted">最后配置更新时间</div>
            <div className="mt-1 font-medium text-app-primary">
              {settings?.updated_at ? new Date(settings.updated_at).toLocaleString() : "使用系统内置设置"}
            </div>
          </div>
        </div>
      </section>

      {/* 策略选择与操作卡片 */}
      <section className="rounded-2xl border border-app-border/80 bg-app-surface/88 p-6 shadow-sm">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-app-primary">
              观察者（Context Observer）LLM 驱动策略
            </h2>
            <p className="mt-1 text-xs text-app-muted">
              指定长上下文观察者运行时代调用的 LLM 执行策略组（建议配置高并发、低延迟或轻量推理策略）。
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
            <span>保存策略设置</span>
          </button>
        </div>

        <div className="mt-5 space-y-3">
          <label className="block text-xs font-medium text-app-secondary">
            选择 LLM 执行策略组 (Execution Policy Group)
          </label>
          <DarkSelect
            value={selectedPolicyId}
            onChange={handleSelectPolicy}
            options={policyOptions}
            placeholder="选择 LLM 执行策略组..."
          />
          {isDirty && (
            <div className="flex items-center space-x-1.5 text-xs text-amber-600">
              <AlertCircle className="h-3.5 w-3.5" />
              <span>检测到策略选择变更，点击上方“保存策略设置”以使新策略在下次观察者触发时生效。</span>
            </div>
          )}
        </div>
      </section>

      {/* 运行机制小贴士 */}
      <section className="rounded-2xl border border-app-border/70 bg-app-surface-muted/50 p-5">
        <div className="flex items-start space-x-3">
          <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
          <div className="space-y-1.5 text-xs text-app-secondary">
            <div className="font-semibold text-app-primary">关于观察者触发与运行机制：</div>
            <p>
              1. <strong>增量物理门禁</strong>：前台业务 Agent 执行期间，系统持续累计自上次断点（
              <code className="rounded bg-app-surface px-1 py-0.5 font-mono text-blue-700">covered_until_message_id</code>
              ）以来的增量 Token。累计达 80k 物理阈值时，自动触发后台切片。
            </p>
            <p>
              2. <strong>子 Agent 专属首开基线</strong>：如果当前正在运行派生子 Agent，其首开切片仅锚定子 Agent 本身对话的增量，不重复对继承的祖父/父级历史重切。
            </p>
            <p>
              3. <strong>原子状态推进</strong>：观察者仅通过 4 项只增式工具记录事实，更新完成后原子推进 Watermark 水位线，确保前台上下文热替换平滑无感。
            </p>
          </div>
        </div>
      </section>
    </div>
  )
}

/** 上下文压缩系统说明面板（包含时序图与系统提示词） */
function SystemSpecPanel() {
  const { notify } = useAppNotification()
  const [subTab, setSubTab] = useState<"sequence" | "prompt">("sequence")
  const [copiedCode, setCopiedCode] = useState(false)
  const [promptViewMode, setPromptViewMode] = useState<"rendered" | "raw">("rendered")

  const observerPromptQuery = useQuery({
    queryKey: ["context-compression", "observer-prompt"],
    queryFn: getObserverPrompt,
  })
  const observerPrompt = observerPromptQuery.data

  const copyMermaid = () => {
    void navigator.clipboard.writeText(MERMAID_SEQUENCE_CODE)
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2000)
    notify({
      title: "已复制",
      message: "Mermaid 时序图源码已复制到剪贴板。",
      tone: "success",
    })
  }

  const copyPromptText = () => {
    if (!observerPrompt?.prompt_text) return
    void navigator.clipboard.writeText(observerPrompt.prompt_text)
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2000)
    notify({
      title: "已复制",
      message: "观察者系统提示词全文已复制到剪贴板。",
      tone: "success",
    })
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-6">
      {/* 二级选项卡切换 */}
      <div className="flex items-center justify-between border-b border-app-border/70 pb-3">
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setSubTab("sequence")}
            className={[
              "rounded-lg px-3 py-1.5 text-xs font-medium transition",
              subTab === "sequence"
                ? "bg-app-primary text-white shadow-xs"
                : "text-app-muted hover:bg-app-surface hover:text-app-primary",
            ].join(" ")}
          >
            Task Note 更新完整时序图
          </button>
          <button
            type="button"
            onClick={() => setSubTab("prompt")}
            className={[
              "rounded-lg px-3 py-1.5 text-xs font-medium transition",
              subTab === "prompt"
                ? "bg-app-primary text-white shadow-xs"
                : "text-app-muted hover:bg-app-surface hover:text-app-primary",
            ].join(" ")}
          >
            观察者系统提示词 (system_note_update)
          </button>
        </div>
      </div>

      {/* SUBTAB 1: 时序图与架构说明 */}
      {subTab === "sequence" && (
        <div className="space-y-6">
          {/* 4 步执行流程卡片 */}
          <section className="rounded-2xl border border-app-border/80 bg-app-surface/88 p-6 shadow-sm">
            <h2 className="text-base font-semibold text-app-primary">
              Task Note 生命周期与 4 大执行阶段
            </h2>
            <p className="mt-1 text-xs text-app-muted">
              解构长历史会话中业务轮次执行、80k 物理切片门禁、后台异步提炼与前台无感热组装的全闭环。
            </p>

            <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4">
                <div className="flex items-center space-x-2 text-xs font-semibold text-blue-700">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-blue-200 text-xs">
                    1
                  </span>
                  <span>业务轮次执行</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-blue-900/80">
                  前台业务 Agent 执行工具调用，消息持久化至 SQLite，并累积增量 Token 与消息 Index。
                </p>
              </div>

              <div className="rounded-xl border border-sky-200 bg-sky-50/60 p-4">
                <div className="flex items-center space-x-2 text-xs font-semibold text-sky-700">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sky-200 text-xs">
                    2
                  </span>
                  <span>80k 物理切片门禁</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-sky-900/80">
                  Slicer 持续比对断点水位。当增量达 80k Tokens，计算物理断点区间并派发异步提炼任务。
                </p>
              </div>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-4">
                <div className="flex items-center space-x-2 text-xs font-semibold text-emerald-700">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-200 text-xs">
                    3
                  </span>
                  <span>观察者异步提炼</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-emerald-900/80">
                  Observer 装配 5 大认知层级提示词与 4 大原子工具，提炼增量事实并推进 Watermark 水位。
                </p>
              </div>

              <div className="rounded-xl border border-purple-200 bg-purple-50/60 p-4">
                <div className="flex items-center space-x-2 text-xs font-semibold text-purple-700">
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-purple-200 text-xs">
                    4
                  </span>
                  <span>上下文无感热组装</span>
                </div>
                <p className="mt-2 text-xs leading-relaxed text-purple-900/80">
                  后续轮次中，Assembler 仅挂载最新结构化 Task Note + 短尾增量历史，物理压缩 90%+ 历史 Token！
                </p>
              </div>
            </div>
          </section>

          {/* Mermaid 时序图源码展示 */}
          <section className="rounded-2xl border border-app-border/80 bg-app-surface/88 p-6 shadow-sm">
            <div className="flex items-center justify-between border-b border-app-border/70 pb-3">
              <div className="flex items-center space-x-2">
                <Code2 className="h-4 w-4 text-blue-600" />
                <h3 className="text-sm font-semibold text-app-primary">
                  Task Note 更新完整时序图 (Mermaid UML Sequence)
                </h3>
              </div>
              <button
                type="button"
                onClick={copyMermaid}
                className="inline-flex items-center space-x-1.5 rounded-lg border border-app-border/80 bg-app-surface px-3 py-1.5 text-xs font-medium text-app-secondary transition hover:bg-app-surface-hover hover:text-app-primary shadow-2xs"
              >
                {copiedCode ? (
                  <Check className="h-3.5 w-3.5 text-emerald-600" />
                ) : (
                  <Copy className="h-3.5 w-3.5 text-app-muted" />
                )}
                <span>{copiedCode ? "已复制" : "复制 Mermaid 源码"}</span>
              </button>
            </div>

            <div className="mt-4 overflow-hidden rounded-xl border border-app-border/80 bg-white">
              <div className="flex items-center justify-between border-b border-app-border/70 bg-app-surface-muted/40 px-4 py-2 text-xs text-app-muted">
                <span className="font-mono">sequenceDiagram (UML)</span>
                <span>包含 7 大系统角色与 4 大处理阶段</span>
              </div>
              <pre className="max-h-[480px] overflow-auto p-4 font-mono text-xs leading-relaxed text-app-primary">
                <code>{MERMAID_SEQUENCE_CODE}</code>
              </pre>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-app-border/70 bg-app-surface-muted/30 p-3.5">
                <div className="text-xs text-app-muted">物理断点滑动窗口</div>
                <div className="mt-1 text-sm font-semibold text-app-primary">80,000 Tokens / 独立切片</div>
                <div className="mt-0.5 text-[11px] text-app-muted">精准定位 covered_until_message_id</div>
              </div>
              <div className="rounded-xl border border-app-border/70 bg-app-surface-muted/30 p-3.5">
                <div className="text-xs text-app-muted">观察者更新方式</div>
                <div className="mt-1 text-sm font-semibold text-emerald-700">异步非阻塞 (Async Background)</div>
                <div className="mt-0.5 text-[11px] text-app-muted">前台流式交互 0 延迟打断</div>
              </div>
              <div className="rounded-xl border border-app-border/70 bg-app-surface-muted/30 p-3.5">
                <div className="text-xs text-app-muted">上下文热替换效果</div>
                <div className="mt-1 text-sm font-semibold text-blue-700">100% 结构化语义保真</div>
                <div className="mt-0.5 text-[11px] text-app-muted">杜绝历史信息稀释与漂移</div>
              </div>
            </div>
          </section>
        </div>
      )}

      {/* SUBTAB 2: 观察者系统提示词说明 */}
      {subTab === "prompt" && (
        <div className="space-y-6">
          <section className="rounded-2xl border border-app-border/80 bg-app-surface/88 p-6 shadow-sm">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex items-center space-x-2">
                  <h2 className="text-base font-semibold text-app-primary">
                    {observerPrompt?.name || "上下文观察者（Context Observer）系统提示词"}
                  </h2>
                  <Badge tone="blue">system_note_update.md</Badge>
                </div>
                <p className="mt-1 text-xs text-app-muted">
                  指导上下文观察者将增量切片提炼为五大认知层级、维护多层继承断代识别并规范使用 4 项原子工具。
                </p>
              </div>

              <div className="flex items-center space-x-2">
                <div className="flex rounded-lg border border-app-border/80 bg-app-surface p-0.5">
                  <button
                    type="button"
                    onClick={() => setPromptViewMode("rendered")}
                    className={[
                      "rounded px-2.5 py-1 text-xs font-medium transition",
                      promptViewMode === "rendered"
                        ? "bg-app-primary text-white shadow-2xs"
                        : "text-app-muted hover:text-app-primary",
                    ].join(" ")}
                  >
                    排版渲染
                  </button>
                  <button
                    type="button"
                    onClick={() => setPromptViewMode("raw")}
                    className={[
                      "rounded px-2.5 py-1 text-xs font-medium transition",
                      promptViewMode === "raw"
                        ? "bg-app-primary text-white shadow-2xs"
                        : "text-app-muted hover:text-app-primary",
                    ].join(" ")}
                  >
                    Markdown 源码
                  </button>
                </div>

                <button
                  type="button"
                  onClick={copyPromptText}
                  className="inline-flex items-center space-x-1.5 rounded-lg border border-app-border/80 bg-app-surface px-3 py-1.5 text-xs font-medium text-app-secondary transition hover:bg-app-surface-hover hover:text-app-primary shadow-2xs"
                >
                  <Copy className="h-3.5 w-3.5 text-app-muted" />
                  <span>复制全文</span>
                </button>
              </div>
            </div>

            {/* 专属 4 项原子工具徽标 */}
            <div className="mt-5 border-t border-app-border/70 pt-4">
              <div className="text-xs font-medium text-app-muted">观察者专属 4 项原子工具约束：</div>
              <div className="mt-2 flex flex-wrap gap-2">
                {(
                  observerPrompt?.tools || [
                    "task_note_record_event",
                    "task_note_add_fact",
                    "task_note_resolve_item",
                    "task_note_update_phase",
                  ]
                ).map((tool) => (
                  <span
                    key={tool}
                    className="inline-flex items-center space-x-1 rounded-md border border-blue-200 bg-blue-50/80 px-2.5 py-1 font-mono text-xs text-blue-800"
                  >
                    <Wrench className="h-3 w-3 text-blue-500" />
                    <span>{tool}</span>
                  </span>
                ))}
              </div>
            </div>

            {/* 3 大核心要点 */}
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-app-border/70 bg-app-surface-muted/30 p-3.5">
                <div className="text-xs font-semibold text-app-primary">1. 五大认知层级提炼</div>
                <div className="mt-1 text-[11px] text-app-muted">
                  涵盖核心使命、执行计划、设计决策、客观知识事实与多 Agent 有状态协作资源。
                </div>
              </div>
              <div className="rounded-xl border border-app-border/70 bg-app-surface-muted/30 p-3.5">
                <div className="text-xs font-semibold text-app-primary">2. 多层继承断代识别</div>
                <div className="mt-1 text-[11px] text-app-muted">
                  精确隔离祖父 Agent 历史、直接父级委派目标与当前 Agent 的执行上下文，防止认知串线。
                </div>
              </div>
              <div className="rounded-xl border border-app-border/70 bg-app-surface-muted/30 p-3.5">
                <div className="text-xs font-semibold text-app-primary">3. 增量事实防篡改</div>
                <div className="mt-1 text-[11px] text-app-muted">
                  严格以实际 Tool Execution 结果与客观事实为准，拒绝未验证推测进入长期系统笔记。
                </div>
              </div>
            </div>
          </section>

          {/* 提示词查看器 */}
          <section className="rounded-2xl border border-app-border/80 bg-app-surface/88 p-6 shadow-sm">
            <div className="flex items-center justify-between border-b border-app-border/70 pb-3 text-xs text-app-muted">
              <span>系统提示词文档正文</span>
              {observerPrompt?.updated_at && (
                <span>最后修改时间: {new Date(observerPrompt.updated_at).toLocaleString()}</span>
              )}
            </div>

            <div className="mt-4">
              {observerPromptQuery.isLoading ? (
                <div className="flex h-64 items-center justify-center">
                  <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                </div>
              ) : promptViewMode === "rendered" ? (
                <div className="prose prose-slate max-w-none rounded-xl border border-app-border/70 bg-white p-6 text-xs leading-relaxed text-app-primary">
                  <ReactMarkdown>
                    {observerPrompt?.prompt_text || "未加载到提示词内容"}
                  </ReactMarkdown>
                </div>
              ) : (
                <pre className="max-h-[600px] overflow-auto rounded-xl border border-app-border/70 bg-white p-4 font-mono text-xs leading-relaxed text-app-primary">
                  <code>{observerPrompt?.prompt_text || "未加载到提示词内容"}</code>
                </pre>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  )
}
