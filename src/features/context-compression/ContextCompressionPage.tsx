import { Archive, Bot, Gauge, ShieldCheck } from "lucide-react"
import { Link } from "react-router-dom"

const settingCards = [
  {
    title: "触发策略",
    description: "压缩判断在每次实际 LLM 请求前执行，使用当前 resolved model 的 compression_threshold 或 context_window 派生阈值。",
    icon: Gauge,
  },
  {
    title: "Worker 模型策略",
    description: "压缩 Worker 使用上下文压缩 Agent 的默认 LLM 执行策略组，不复用当前任务 Agent 的候选模型。",
    icon: Bot,
  },
  {
    title: "递归防护",
    description: "上下文压缩 Agent 自身跳过压缩检测，避免 Worker 执行过程中递归触发上下文压缩。",
    icon: ShieldCheck,
  },
]

export function ContextCompressionPage() {
  return (
    <div className="h-full overflow-auto px-8 py-7 text-slate-100">
      <header className="mb-7 flex flex-col gap-3 border-b border-white/10 pb-6">
        <div className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-cyan-300/20 bg-cyan-400/10 text-cyan-200">
          <Archive size={22} />
        </div>
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">上下文压缩设置</h1>
          <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
            管理 AgentRuntime 上下文压缩能力的入口。当前版本的 Worker 提示词、Agent 默认策略和运行阈值由后端配置与 Agent/LLM 策略共同控制。
          </p>
        </div>
      </header>

      <section className="grid grid-cols-1 gap-4 xl:grid-cols-3">
        {settingCards.map((card) => (
          <article key={card.title} className="rounded-2xl border border-white/10 bg-white/[0.04] p-5 shadow-2xl shadow-black/10">
            <div className="mb-4 inline-flex h-10 w-10 items-center justify-center rounded-xl bg-white/8 text-cyan-100">
              <card.icon size={19} />
            </div>
            <h2 className="text-base font-semibold text-white">{card.title}</h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">{card.description}</p>
          </article>
        ))}
      </section>

      <section className="mt-6 rounded-2xl border border-white/10 bg-white/[0.035] p-5">
        <h2 className="text-base font-semibold text-white">配置入口</h2>
        <div className="mt-4 grid grid-cols-1 gap-3 lg:grid-cols-2">
          <Link
            to="/agents/definitions"
            className="rounded-xl border border-white/10 bg-white/[0.04] p-4 text-sm transition hover:border-cyan-300/30 hover:bg-cyan-400/10"
          >
            <div className="font-medium text-white">上下文压缩 Agent</div>
            <div className="mt-1 text-slate-400">配置 context_compression Agent 的默认 LLM 策略组。</div>
          </Link>
          <Link
            to="/llm/policies"
            className="rounded-xl border border-white/10 bg-white/[0.04] p-4 text-sm transition hover:border-cyan-300/30 hover:bg-cyan-400/10"
          >
            <div className="font-medium text-white">LLM 执行策略</div>
            <div className="mt-1 text-slate-400">维护 Worker 可使用的 provider/model 候选和 failover 顺序。</div>
          </Link>
        </div>
      </section>
    </div>
  )
}
