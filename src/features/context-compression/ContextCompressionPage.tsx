import { useEffect, useMemo, useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import {
  AlertCircle,
  ArrowRight,
  Brain,
  Check,
  CheckCircle2,
  Code2,
  Copy,
  Cpu,
  Database,
  Eye,
  FileCode,
  FileText,
  GitBranch,
  Layers,
  Loader2,
  RefreshCw,
  Save,
  Server,
  Sparkles,
  Wrench,
  Zap,
} from "lucide-react"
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

export function ContextCompressionPage() {
  const queryClient = useQueryClient()
  const { notify } = useAppNotification()

  const [activeTab, setActiveTab] = useState<"policy" | "architecture" | "prompt">("policy")
  const [copiedCode, setCopiedCode] = useState(false)
  const [promptViewMode, setPromptViewMode] = useState<"rendered" | "raw">("rendered")

  // 1. 设置与策略查询
  const settingsQuery = useQuery({
    queryKey: ["context-compression", "settings"],
    queryFn: getContextCompressionSettings,
  })
  const policiesQuery = useQuery({
    queryKey: ["llm", "execution-policies"],
    queryFn: listLlmExecutionPolicies,
  })
  const observerPromptQuery = useQuery({
    queryKey: ["context-compression", "observer-prompt"],
    queryFn: getObserverPrompt,
  })

  const settings = settingsQuery.data
  const policies = policiesQuery.data ?? []
  const observerPrompt = observerPromptQuery.data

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

  // 保存策略 Mutation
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

  // 策略选择项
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

  const copyMermaid = () => {
    void navigator.clipboard.writeText(MERMAID_SEQUENCE_CODE)
    setCopiedCode(true)
    setTimeout(() => setCopiedCode(false), 2000)
    notify({
      title: "已复制",
      message: "Mermaid 时序图代码已复制到剪贴板。",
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
    <div className="flex h-full flex-col overflow-hidden bg-stone-950 text-stone-200">
      {/* 顶部 Header */}
      <div className="border-b border-stone-800 bg-stone-900/60 px-6 py-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-amber-500/10 text-amber-400 ring-1 ring-amber-500/20">
              <Brain className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h1 className="text-lg font-semibold tracking-tight text-stone-100">
                  上下文压缩与观察者系统
                </h1>
                <span className="rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-400 ring-1 ring-emerald-500/20">
                  Task Note 认知分层架构
                </span>
              </div>
              <p className="text-xs text-stone-400">
                通过异步上下文观察者（Context Observer）提炼增量记忆，前台无感热组装，彻底杜绝长会话 Token 爆炸
              </p>
            </div>
          </div>

          {/* 刷新与状态 */}
          <div className="flex items-center space-x-3">
            <button
              onClick={() => {
                void settingsQuery.refetch()
                void policiesQuery.refetch()
                void observerPromptQuery.refetch()
              }}
              disabled={settingsQuery.isFetching}
              className="inline-flex items-center space-x-1.5 rounded-lg border border-stone-800 bg-stone-900 px-3 py-1.5 text-xs font-medium text-stone-300 transition hover:bg-stone-800 hover:text-stone-100 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${settingsQuery.isFetching ? "animate-spin text-amber-400" : ""}`}
              />
              <span>刷新</span>
            </button>
          </div>
        </div>

        {/* 导航 Tab */}
        <div className="mt-4 flex space-x-2 border-t border-stone-800/80 pt-3">
          <button
            onClick={() => setActiveTab("policy")}
            className={`inline-flex items-center space-x-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              activeTab === "policy"
                ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30"
                : "text-stone-400 hover:bg-stone-900 hover:text-stone-200"
            }`}
          >
            <Cpu className="h-4 w-4" />
            <span>观察者驱动策略 (Policies)</span>
          </button>
          <button
            onClick={() => setActiveTab("architecture")}
            className={`inline-flex items-center space-x-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              activeTab === "architecture"
                ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30"
                : "text-stone-400 hover:bg-stone-900 hover:text-stone-200"
            }`}
          >
            <GitBranch className="h-4 w-4" />
            <span>系统架构与执行时序 (Sequence Diagram)</span>
          </button>
          <button
            onClick={() => setActiveTab("prompt")}
            className={`inline-flex items-center space-x-2 rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
              activeTab === "prompt"
                ? "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30"
                : "text-stone-400 hover:bg-stone-900 hover:text-stone-200"
            }`}
          >
            <FileCode className="h-4 w-4" />
            <span>观察者系统提示词 (System Prompt)</span>
          </button>
        </div>
      </div>

      {/* 主体内容区域 */}
      <div className="flex-1 overflow-y-auto p-6">
        {/* TAB 1: 策略配置 */}
        {activeTab === "policy" && (
          <div className="mx-auto max-w-4xl space-y-6">
            {/* 策略选择卡片 */}
            <div className="rounded-xl border border-stone-800 bg-stone-900/40 p-6 backdrop-blur">
              <div className="flex items-start justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-stone-100">
                    观察者（Context Observer）LLM 驱动策略
                  </h2>
                  <p className="mt-1 text-xs text-stone-400">
                    为上下文观察者配置专属 LLM 执行策略组（例如专用于快速摘要、高吞吐或低成本的模型策略）。
                  </p>
                </div>
                <button
                  onClick={() => saveMutation.mutate(selectedPolicyId)}
                  disabled={!isDirty || saveMutation.isPending}
                  className="inline-flex items-center space-x-1.5 rounded-lg bg-amber-600 px-4 py-2 text-xs font-medium text-white shadow-sm transition hover:bg-amber-500 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {saveMutation.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  <span>保存策略设置</span>
                </button>
              </div>

              <div className="mt-6 space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-stone-300">
                    选择 LLM 执行策略组 (Execution Policy Group)
                  </label>
                  <DarkSelect
                    value={selectedPolicyId}
                    onChange={handleSelectPolicy}
                    options={policyOptions}
                    placeholder="选择 LLM 策略组..."
                  />
                </div>

                {isDirty && (
                  <div className="flex items-center space-x-2 text-xs text-amber-400">
                    <AlertCircle className="h-3.5 w-3.5" />
                    <span>检测到策略选择变更，点击上方“保存策略设置”以使新策略在下次观察者启动时生效。</span>
                  </div>
                )}
              </div>
            </div>

            {/* 当前策略状态与首选模型卡片 */}
            <div className="rounded-xl border border-stone-800 bg-stone-900/40 p-6 backdrop-blur">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-stone-400">
                运行时解析状态 (Runtime Resolution)
              </h3>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* 状态徽章卡片 */}
                <div className="rounded-lg border border-stone-800/80 bg-stone-950/60 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-stone-400">策略健康度</span>
                    {settings?.llm_policy_group_status === "valid" ? (
                      <span className="inline-flex items-center space-x-1 rounded-full bg-emerald-500/10 px-2 py-0.5 text-xs font-medium text-emerald-400 ring-1 ring-emerald-500/20">
                        <CheckCircle2 className="h-3 w-3" />
                        <span>健康就绪 (Valid)</span>
                      </span>
                    ) : settings?.llm_policy_group_status === "not_configured" ? (
                      <span className="inline-flex items-center space-x-1 rounded-full bg-amber-500/10 px-2 py-0.5 text-xs font-medium text-amber-400 ring-1 ring-amber-500/20">
                        <AlertCircle className="h-3 w-3" />
                        <span>未绑定专属策略</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center space-x-1 rounded-full bg-red-500/10 px-2 py-0.5 text-xs font-medium text-red-400 ring-1 ring-red-500/20">
                        <AlertCircle className="h-3 w-3" />
                        <span>{settings?.llm_policy_group_status || "未知异常"}</span>
                      </span>
                    )}
                  </div>
                  <div className="mt-3">
                    <div className="text-xs text-stone-500">当前绑定策略标识</div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-stone-200">
                      {settings?.llm_policy_group_id || "未指定 (Default)"}
                    </div>
                  </div>
                  {settings?.llm_policy_group_status_message && (
                    <div className="mt-2 text-xs text-red-400">
                      {settings.llm_policy_group_status_message}
                    </div>
                  )}
                </div>

                {/* 首选模型卡片 */}
                <div className="rounded-lg border border-stone-800/80 bg-stone-950/60 p-4">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-stone-400">当前首选驱动模型</span>
                    <Server className="h-3.5 w-3.5 text-stone-500" />
                  </div>
                  {settings?.active_candidate ? (
                    <div className="mt-3 space-y-1.5">
                      <div>
                        <div className="text-xs text-stone-500">Provider & 模型别名</div>
                        <div className="mt-0.5 text-sm font-semibold text-amber-300">
                          {settings.active_candidate.model_alias ||
                            settings.active_candidate.model_id}
                          <span className="ml-2 font-mono text-xs text-stone-400">
                            ({settings.active_candidate.provider_id})
                          </span>
                        </div>
                      </div>
                      <div className="text-xs font-mono text-stone-500">
                        Binding: {settings.active_candidate.model_binding_id}
                      </div>
                    </div>
                  ) : (
                    <div className="mt-3 text-xs text-stone-500">
                      暂无解析出的候选模型（请确保策略已配置且 Provider 凭证有效）
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* 观察者执行机制小贴士 */}
            <div className="rounded-xl border border-stone-800/70 bg-stone-900/30 p-5">
              <div className="flex items-start space-x-3">
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
                <div className="space-y-1 text-xs text-stone-400">
                  <p className="font-medium text-stone-300">关于观察者触发与运行机制：</p>
                  <p>
                    1. <strong>增量物理门禁</strong>：前台业务 Agent 执行期间，系统会持续计算自上次断点（
                    <code className="text-amber-400">covered_until_message_id</code>）以来的增量 Token。当增量累计达 80k 物理阈值时，自动触发异步切片。
                  </p>
                  <p>
                    2. <strong>子 Agent 专属首开基线</strong>：如果当前正在运行的是派生子 Agent，其首开切片将仅锚定子 Agent 对话自身的增量，不重复对继承的祖父/父级历史重切。
                  </p>
                  <p>
                    3. <strong>原子状态推进</strong>：观察者仅通过 4 项只增式工具记录事实，更新完成后原子推进 Watermark 水位线，确保前台上下文热替换平滑无感。
                  </p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 2: 系统架构与完整时序图 */}
        {activeTab === "architecture" && (
          <div className="mx-auto max-w-5xl space-y-6">
            {/* 阶段泳道流程图说明 */}
            <div className="rounded-xl border border-stone-800 bg-stone-900/40 p-6 backdrop-blur">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-stone-100">
                    Task Note 上下文压缩系统执行流程
                  </h2>
                  <p className="mt-1 text-xs text-stone-400">
                    解构长历史会话生命周期中的 4 大核心阶段：业务轮次执行、物理断点切片、后台异步提炼与前台无感热组装。
                  </p>
                </div>
              </div>

              {/* 四步流程图 */}
              <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-4">
                <div className="rounded-lg border border-stone-800 bg-stone-950/60 p-4">
                  <div className="flex items-center space-x-2 text-xs font-semibold text-amber-400">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-500/20 text-xs">
                      1
                    </span>
                    <span>业务轮次执行</span>
                  </div>
                  <p className="mt-2 text-xs text-stone-400">
                    用户发起提问，业务 Agent 驱动工具。消息持久化至 SQLite，并同步累积增量 Token 与消息 Index。
                  </p>
                </div>

                <div className="rounded-lg border border-stone-800 bg-stone-950/60 p-4">
                  <div className="flex items-center space-x-2 text-xs font-semibold text-sky-400">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-sky-500/20 text-xs">
                      2
                    </span>
                    <span>80k 物理切片门禁</span>
                  </div>
                  <p className="mt-2 text-xs text-stone-400">
                    Slicer 实时比对水位线。当增量达 80k Tokens，计算物理断点区间并派发异步提炼任务，前台继续无感流式交互。
                  </p>
                </div>

                <div className="rounded-lg border border-stone-800 bg-stone-950/60 p-4">
                  <div className="flex items-center space-x-2 text-xs font-semibold text-emerald-400">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500/20 text-xs">
                      3
                    </span>
                    <span>观察者异步提炼</span>
                  </div>
                  <p className="mt-2 text-xs text-stone-400">
                    Observer 装配 5 大认知层级提示词与 4 大原子工具，提炼并记录增量事实，推进 Watermark 水位线。
                  </p>
                </div>

                <div className="rounded-lg border border-stone-800 bg-stone-950/60 p-4">
                  <div className="flex items-center space-x-2 text-xs font-semibold text-purple-400">
                    <span className="flex h-5 w-5 items-center justify-center rounded-full bg-purple-500/20 text-xs">
                      4
                    </span>
                    <span>上下文无感热组装</span>
                  </div>
                  <p className="mt-2 text-xs text-stone-400">
                    后续轮次中，Assembler 仅挂载最新结构化 Task Note + 短尾增量历史，物理压缩 90%+ 历史 Token！
                  </p>
                </div>
              </div>
            </div>

            {/* Mermaid 完整交互时序图 */}
            <div className="rounded-xl border border-stone-800 bg-stone-900/40 p-6 backdrop-blur">
              <div className="flex items-center justify-between border-b border-stone-800 pb-4">
                <div className="flex items-center space-x-2">
                  <Code2 className="h-4 w-4 text-amber-400" />
                  <h3 className="text-sm font-semibold text-stone-100">
                    Task Note 更新完整时序图 (Mermaid Sequence)
                  </h3>
                </div>
                <button
                  onClick={copyMermaid}
                  className="inline-flex items-center space-x-1.5 rounded-lg border border-stone-800 bg-stone-950 px-3 py-1.5 text-xs font-medium text-stone-300 transition hover:bg-stone-800 hover:text-stone-100"
                >
                  {copiedCode ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedCode ? "已复制" : "复制 Mermaid 源码"}</span>
                </button>
              </div>

              {/* 源码预览与高亮 */}
              <div className="mt-4 overflow-hidden rounded-lg border border-stone-800/80 bg-stone-950">
                <div className="flex items-center justify-between border-b border-stone-800/60 bg-stone-900/50 px-4 py-2 text-xs text-stone-400">
                  <span className="font-mono">sequenceDiagram (UML)</span>
                  <span className="text-[11px] text-stone-500">
                    包含 7 大系统角色与 4 大处理阶段
                  </span>
                </div>
                <pre className="max-h-[500px] overflow-auto p-4 font-mono text-xs leading-relaxed text-stone-300">
                  <code>{MERMAID_SEQUENCE_CODE}</code>
                </pre>
              </div>

              {/* 核心架构优势指标 */}
              <div className="mt-6 grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="rounded-lg border border-stone-800/60 bg-stone-950/40 p-3">
                  <div className="text-xs text-stone-500">物理断点滑动窗口</div>
                  <div className="mt-1 text-sm font-semibold text-stone-200">
                    80,000 Tokens / 独立切片
                  </div>
                  <div className="mt-0.5 text-[11px] text-stone-500">
                    精准定位 covered_until_message_id
                  </div>
                </div>
                <div className="rounded-lg border border-stone-800/60 bg-stone-950/40 p-3">
                  <div className="text-xs text-stone-500">观察者更新方式</div>
                  <div className="mt-1 text-sm font-semibold text-emerald-400">
                    异步非阻塞 (Async Background)
                  </div>
                  <div className="mt-0.5 text-[11px] text-stone-500">
                    前台流式交互 0 延迟打断
                  </div>
                </div>
                <div className="rounded-lg border border-stone-800/60 bg-stone-950/40 p-3">
                  <div className="text-xs text-stone-500">上下文热替换效果</div>
                  <div className="mt-1 text-sm font-semibold text-amber-300">
                    100% 结构化语义保真
                  </div>
                  <div className="mt-0.5 text-[11px] text-stone-500">
                    杜绝历史信息稀释与漂移
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: 观察者系统提示词说明 */}
        {activeTab === "prompt" && (
          <div className="mx-auto max-w-5xl space-y-6">
            {/* 提示词说明卡片 */}
            <div className="rounded-xl border border-stone-800 bg-stone-900/40 p-6 backdrop-blur">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                  <div className="flex items-center space-x-2">
                    <h2 className="text-sm font-semibold text-stone-100">
                      {observerPrompt?.name || "上下文观察者（Context Observer）系统提示词"}
                    </h2>
                    <span className="rounded bg-stone-800 px-1.5 py-0.5 font-mono text-[11px] text-amber-400">
                      system_note_update.md
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-stone-400">
                    指导上下文观察者将增量切片提炼为五大认知层级、维护多层继承断代识别并规范使用 4 项原子工具。
                  </p>
                </div>

                <div className="flex items-center space-x-2">
                  <div className="flex rounded-lg border border-stone-800 bg-stone-950 p-0.5">
                    <button
                      onClick={() => setPromptViewMode("rendered")}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                        promptViewMode === "rendered"
                          ? "bg-amber-600 text-white"
                          : "text-stone-400 hover:text-stone-200"
                      }`}
                    >
                      排版渲染
                    </button>
                    <button
                      onClick={() => setPromptViewMode("raw")}
                      className={`rounded px-2.5 py-1 text-xs font-medium transition ${
                        promptViewMode === "raw"
                          ? "bg-amber-600 text-white"
                          : "text-stone-400 hover:text-stone-200"
                      }`}
                    >
                      Markdown 源码
                    </button>
                  </div>

                  <button
                    onClick={copyPromptText}
                    className="inline-flex items-center space-x-1.5 rounded-lg border border-stone-800 bg-stone-950 px-3 py-1.5 text-xs font-medium text-stone-300 transition hover:bg-stone-800 hover:text-stone-100"
                  >
                    <Copy className="h-3.5 w-3.5" />
                    <span>复制全文</span>
                  </button>
                </div>
              </div>

              {/* 核心规范徽章与工具清单 */}
              <div className="mt-6 border-t border-stone-800 pt-4">
                <div className="text-xs font-medium text-stone-400">
                  观察者专属 4 项原子工具约束：
                </div>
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
                      className="inline-flex items-center space-x-1 rounded-md border border-stone-800 bg-stone-950 px-2.5 py-1 font-mono text-xs text-amber-300"
                    >
                      <Wrench className="h-3 w-3 text-stone-500" />
                      <span>{tool}</span>
                    </span>
                  ))}
                </div>
              </div>

              {/* 认知分层核心要点 */}
              <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="rounded-lg border border-stone-800/80 bg-stone-950/50 p-3">
                  <div className="text-xs font-semibold text-stone-200">1. 五大认知层级提炼</div>
                  <div className="mt-1 text-[11px] text-stone-400">
                    涵盖核心使命、执行计划、设计决策、客观知识事实与多 Agent 有状态协作资源。
                  </div>
                </div>
                <div className="rounded-lg border border-stone-800/80 bg-stone-950/50 p-3">
                  <div className="text-xs font-semibold text-stone-200">2. 多层继承断代识别</div>
                  <div className="mt-1 text-[11px] text-stone-400">
                    精确隔离祖父 Agent 历史、直接父级委派目标与当前 Agent 的执行上下文，防止认知串线。
                  </div>
                </div>
                <div className="rounded-lg border border-stone-800/80 bg-stone-950/50 p-3">
                  <div className="text-xs font-semibold text-stone-200">3. 增量事实防篡改</div>
                  <div className="mt-1 text-[11px] text-stone-400">
                    严格以实际 Tool Execution 结果与客观事实为准，拒绝未验证推测进入长期系统笔记。
                  </div>
                </div>
              </div>
            </div>

            {/* 提示词全文查看器 */}
            <div className="rounded-xl border border-stone-800 bg-stone-900/40 p-6 backdrop-blur">
              <div className="flex items-center justify-between border-b border-stone-800 pb-3 text-xs text-stone-400">
                <span>提示词文件内容</span>
                {observerPrompt?.updated_at && (
                  <span>最后更新: {new Date(observerPrompt.updated_at).toLocaleString()}</span>
                )}
              </div>

              <div className="mt-4">
                {observerPromptQuery.isLoading ? (
                  <div className="flex h-64 items-center justify-center">
                    <Loader2 className="h-6 w-6 animate-spin text-amber-400" />
                  </div>
                ) : promptViewMode === "rendered" ? (
                  <div className="prose prose-invert max-w-none text-xs leading-relaxed text-stone-300">
                    <ReactMarkdown>
                      {observerPrompt?.prompt_text || "未加载到提示词内容"}
                    </ReactMarkdown>
                  </div>
                ) : (
                  <pre className="max-h-[600px] overflow-auto rounded-lg border border-stone-800/80 bg-stone-950 p-4 font-mono text-xs leading-relaxed text-stone-300">
                    <code>{observerPrompt?.prompt_text || "未加载到提示词内容"}</code>
                  </pre>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
