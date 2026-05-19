import { useEffect, useMemo, useState, type FormEvent } from "react"
import { useMutation } from "@tanstack/react-query"
import { Check, Clipboard, Clock3, Code2, Database, FileJson, FileSearch, RadioTower, Search, ShieldCheck, type LucideIcon } from "lucide-react"
import { useSearchParams } from "react-router-dom"

import { getLlmHttpTrace, type LlmHttpTrace } from "@/features/logs/logsApi"
import { HttpError } from "@/shared/api/httpClient"

type MessageKind = "request" | "response"
type ViewMode = "raw" | "pretty"

export function LogsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const initialId = searchParams.get("id") ?? ""
  const [requestId, setRequestId] = useState(initialId)
  const [selectedKind, setSelectedKind] = useState<MessageKind>("request")
  const [viewMode, setViewMode] = useState<ViewMode>("raw")
  const [copied, setCopied] = useState(false)
  const traceMutation = useMutation({ mutationFn: getLlmHttpTrace })
  const trace = traceMutation.data

  useEffect(() => {
    if (initialId.trim()) {
      traceMutation.mutate(initialId.trim())
    }
  }, [])

  const displayedText = useMemo(() => {
    if (!trace) return ""
    if (selectedKind === "request") {
      if (viewMode === "raw") return trace.raw_request_text ?? buildRawRequest(trace)
      return prettyJson(trace.request_body_json, trace.request_body_text)
    }
    if (viewMode === "raw") return trace.raw_response_text ?? buildRawResponse(trace)
    return prettyJson(trace.response_body_json, trace.response_body_text ?? "")
  }, [selectedKind, trace, viewMode])

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const id = requestId.trim()
    if (!id) return
    setSearchParams({ id })
    traceMutation.mutate(id)
  }

  const handleCopy = () => {
    if (!displayedText) return
    void navigator.clipboard.writeText(displayedText).then(() => {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1200)
    })
  }

  return (
    <div className="flex h-full min-h-0 overflow-hidden bg-[#070b10] text-slate-100">
      <aside className="relative flex w-[360px] shrink-0 flex-col overflow-hidden border-r border-cyan-300/10 bg-[#081017]">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-48 bg-[radial-gradient(circle_at_20%_0%,rgba(34,211,238,0.20),transparent_38%),radial-gradient(circle_at_80%_10%,rgba(129,140,248,0.16),transparent_34%)]" />
        <div className="relative border-b border-white/10 px-5 py-5">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-300/20 bg-cyan-300/10 px-3 py-1 text-[11px] font-medium uppercase tracking-[0.24em] text-cyan-200">
            <RadioTower size={13} />
            Request Trace
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-white">日志查询</h1>
          <p className="mt-2 text-sm leading-5 text-slate-400">通过唯一 LLM Request ID 定位一次真实 HTTP exchange。</p>
        </div>
        <form onSubmit={handleSubmit} className="relative space-y-4 p-5">
          <div className="rounded-2xl border border-white/10 bg-white/[0.045] p-4 shadow-2xl shadow-black/20">
            <div className="mb-2 flex items-center justify-between">
              <label className="text-xs font-medium text-cyan-100" htmlFor="llm-request-id">
                LLM Request ID
              </label>
              <span className="rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-slate-500">exact match</span>
            </div>
            <textarea
              id="llm-request-id"
              value={requestId}
              onChange={(event) => setRequestId(event.target.value)}
              placeholder="llm-call-...:candidate-0:key-0:retry-0"
              rows={4}
              className="block w-full resize-none rounded-xl border border-cyan-200/10 bg-[#070b10]/80 px-3 py-3 font-mono text-xs leading-5 text-cyan-50 outline-none ring-0 transition placeholder:text-slate-600 focus:border-cyan-300/45 focus:bg-[#060a0f] focus:shadow-[0_0_0_3px_rgba(34,211,238,0.10)]"
            />
            <button
              type="submit"
              disabled={!requestId.trim() || traceMutation.isPending}
              className="mt-4 inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-4 text-sm font-semibold text-[#041018] shadow-lg shadow-cyan-500/20 transition hover:from-cyan-300 hover:to-blue-400 disabled:cursor-not-allowed disabled:from-slate-700 disabled:to-slate-700 disabled:text-slate-400 disabled:shadow-none"
            >
              <Search size={16} />
              {traceMutation.isPending ? "查询中..." : "查询 HTTP 报文"}
            </button>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <FeatureCard icon={Database} title="独立存储" description="SQLite trace DB" />
            <FeatureCard icon={ShieldCheck} title="安全展示" description="header/key 脱敏" />
            <FeatureCard icon={Code2} title="Raw 报文" description="HTTP line + body" />
            <FeatureCard icon={FileJson} title="Pretty JSON" description="结构化 body" />
          </div>
        </form>

        <div className="relative mt-auto border-t border-white/10 p-5">
          <div className="rounded-2xl border border-cyan-300/10 bg-cyan-300/[0.04] p-4">
            <div className="flex items-center gap-2 text-xs font-medium text-cyan-100">
              <ShieldCheck size={14} />
              安全边界
            </div>
            <p className="mt-2 text-xs leading-5 text-slate-500">HTTP 报文独立持久化，不混入 Agent Trace；敏感 header 与 URL key 在后端入库前已脱敏。</p>
          </div>
        </div>
      </aside>

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_18%_8%,rgba(56,189,248,0.13),transparent_30%),radial-gradient(circle_at_82%_16%,rgba(99,102,241,0.12),transparent_32%)]" />
        <div className="relative flex h-[76px] shrink-0 items-center justify-between border-b border-white/10 bg-[#090d12]/80 px-6 backdrop-blur">
          <div>
            <div className="flex items-center gap-2">
              <span className="rounded-lg border border-cyan-300/20 bg-cyan-300/10 p-1.5 text-cyan-200">
                <FileSearch size={16} />
              </span>
              <h2 className="text-base font-semibold tracking-tight text-white">LLM HTTP Request Trace</h2>
            </div>
            <p className="mt-1 text-xs text-slate-500">查看单次 LLM 调用的真实 HTTP 请求与响应。</p>
          </div>
          {trace ? <TraceStatus trace={trace} /> : null}
        </div>
        <div className="relative min-h-0 flex-1 overflow-auto p-6">
          {traceMutation.isError ? <ErrorPanel error={traceMutation.error} /> : trace ? (
            <div className="space-y-5">
              <TraceSummary trace={trace} />
              <div className="overflow-hidden rounded-2xl border border-white/10 bg-[#0b1118]/95 shadow-2xl shadow-black/30">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-white/[0.035] px-4 py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <SegmentedButton<MessageKind>
                      value={selectedKind}
                      onChange={setSelectedKind}
                      options={[
                        { value: "request", label: "Request" },
                        { value: "response", label: "Response" },
                      ]}
                    />
                    <SegmentedButton<ViewMode>
                      value={viewMode}
                      onChange={setViewMode}
                      options={[
                        { value: "raw", label: "Raw" },
                        { value: "pretty", label: "Pretty" },
                      ]}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="inline-flex h-9 items-center gap-2 rounded-xl border border-cyan-300/15 bg-cyan-300/[0.06] px-3 text-xs font-medium text-cyan-100 transition hover:border-cyan-300/30 hover:bg-cyan-300/[0.10]"
                  >
                    {copied ? <Check size={14} /> : <Clipboard size={14} />}
                    {copied ? "已复制" : "复制报文"}
                  </button>
                </div>
                <div className="border-b border-white/10 bg-[#070b10] px-4 py-2 font-mono text-[11px] text-slate-500">
                  {selectedKind === "request" ? trace.method : `HTTP ${trace.status_code ?? "pending"}`} · {viewMode.toUpperCase()} · {trace.llm_request_id}
                </div>
                <pre className="max-h-[calc(100vh-24rem)] min-h-[28rem] overflow-auto whitespace-pre-wrap break-words bg-[#05080c] p-5 font-mono text-xs leading-6 text-slate-300 selection:bg-cyan-300/20">
                  {displayedText || "无内容"}
                </pre>
              </div>
            </div>
          ) : (
            <EmptyState />
          )}
        </div>
      </main>
    </div>
  )
}

function FeatureCard({ icon: Icon, title, description }: { icon: LucideIcon; title: string; description: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.035] p-3">
      <div className="flex items-center gap-2 text-xs font-medium text-slate-200">
        <span className="rounded-lg bg-cyan-300/10 p-1 text-cyan-200">
          <Icon size={13} />
        </span>
        {title}
      </div>
      <div className="mt-1 text-[11px] text-slate-600">{description}</div>
    </div>
  )
}

function TraceStatus({ trace }: { trace: LlmHttpTrace }) {
  const tone = trace.status === "completed"
    ? "border-emerald-300/20 bg-emerald-300/10 text-emerald-200"
    : trace.status === "failed"
      ? "border-rose-300/20 bg-rose-300/10 text-rose-200"
      : "border-cyan-300/20 bg-cyan-300/10 text-cyan-200"
  return <span className={["rounded-full border px-3 py-1 text-xs font-medium", tone].join(" ")}>{trace.status}</span>
}

function TraceSummary({ trace }: { trace: LlmHttpTrace }) {
  const items: Array<{ label: string; value: string; icon: LucideIcon }> = [
    { label: "Request ID", value: trace.llm_request_id, icon: FileSearch },
    { label: "Provider", value: trace.provider_id ?? "-", icon: Database },
    { label: "Model", value: trace.model_alias ?? trace.model_id ?? "-", icon: Code2 },
    { label: "HTTP", value: `${trace.method} ${trace.status_code ?? "pending"}`, icon: RadioTower },
    { label: "Duration", value: trace.duration_ms == null ? "-" : `${trace.duration_ms}ms`, icon: Clock3 },
    { label: "Stream", value: trace.is_stream ? `yes${trace.sse_event_count == null ? "" : ` · ${trace.sse_event_count} events`}` : "no", icon: FileJson },
  ]
  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
      {items.map((item) => (
        <div key={item.label} className="min-w-0 rounded-2xl border border-white/10 bg-[#0b1118]/90 p-4 shadow-lg shadow-black/15">
          <div className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.18em] text-slate-500">
            <span className="rounded-lg bg-white/[0.05] p-1 text-cyan-200">
              <item.icon size={13} />
            </span>
            {item.label}
          </div>
          <div className="mt-3 truncate font-mono text-xs text-slate-100" title={item.value}>{item.value}</div>
        </div>
      ))}
      <div className="min-w-0 rounded-2xl border border-white/10 bg-[#0b1118]/90 p-4 shadow-lg shadow-black/15 md:col-span-2 xl:col-span-3">
        <div className="grid gap-3 text-xs md:grid-cols-3">
          <MetaLine label="Call ID" value={trace.llm_call_id} />
          <MetaLine label="Started" value={formatDateTime(trace.started_at)} />
          <MetaLine label="Completed" value={trace.completed_at ? formatDateTime(trace.completed_at) : "-"} />
        </div>
      </div>
      {trace.error_message ? (
        <div className="min-w-0 rounded-2xl border border-rose-300/20 bg-rose-300/10 p-4 md:col-span-2 xl:col-span-3">
          <div className="text-[11px] font-medium uppercase tracking-[0.18em] text-rose-200">{trace.error_type ?? "Error"}</div>
          <div className="mt-2 text-xs leading-5 text-rose-50">{trace.error_message}</div>
        </div>
      ) : null}
    </div>
  )
}

function MetaLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-[0.18em] text-slate-600">{label}</div>
      <div className="mt-1 truncate font-mono text-slate-300" title={value}>{value}</div>
    </div>
  )
}

function SegmentedButton<T extends string>({
  value,
  onChange,
  options,
}: {
  value: T
  onChange: (value: T) => void
  options: Array<{ value: T; label: string }>
}) {
  return (
    <div className="inline-flex rounded-xl border border-white/10 bg-[#05080c] p-1">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={[
            "rounded-lg px-3 py-1.5 text-xs font-medium transition",
            value === option.value ? "bg-cyan-300/15 text-cyan-100 shadow-sm shadow-cyan-500/10" : "text-slate-500 hover:text-slate-200",
          ].join(" ")}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

function ErrorPanel({ error }: { error: unknown }) {
  const message = error instanceof HttpError ? error.message : error instanceof Error ? error.message : "查询失败"
  return (
    <div className="rounded-2xl border border-rose-300/20 bg-rose-300/10 p-5 text-sm text-rose-50 shadow-2xl shadow-rose-950/20">
      {message}
    </div>
  )
}

function EmptyState() {
  return (
    <div className="grid min-h-[calc(100vh-10rem)] place-items-center">
      <div className="relative w-full max-w-3xl overflow-hidden rounded-[28px] border border-white/10 bg-[#0b1118]/90 p-8 shadow-2xl shadow-black/30">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_30%_0%,rgba(34,211,238,0.18),transparent_35%),radial-gradient(circle_at_75%_100%,rgba(99,102,241,0.16),transparent_38%)]" />
        <div className="relative mx-auto flex max-w-lg flex-col items-center text-center">
          <div className="rounded-3xl border border-cyan-300/20 bg-cyan-300/10 p-5 text-cyan-100 shadow-lg shadow-cyan-500/10">
            <FileSearch size={42} />
          </div>
          <h3 className="mt-6 text-xl font-semibold text-white">输入 Request ID 开始追踪</h3>
          <p className="mt-2 text-sm leading-6 text-slate-400">这里展示单次 LLM 调用的完整 HTTP 请求行、headers、body、响应状态、SSE 原文和错误信息。</p>
          <div className="mt-6 grid w-full gap-3 text-left sm:grid-cols-3">
            <MiniStep index="01" title="复制 ID" description="从 LLM 事件中复制 llm_request_id" />
            <MiniStep index="02" title="精确查询" description="后端按主键读取独立 trace" />
            <MiniStep index="03" title="查看报文" description="Raw/Pretty 双视图定位问题" />
          </div>
        </div>
      </div>
    </div>
  )
}

function MiniStep({ index, title, description }: { index: string; title: string; description: string }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
      <div className="font-mono text-[11px] text-cyan-200">{index}</div>
      <div className="mt-2 text-sm font-medium text-slate-100">{title}</div>
      <div className="mt-1 text-xs leading-5 text-slate-500">{description}</div>
    </div>
  )
}

function prettyJson(parsed: unknown | null, fallback: string): string {
  if (parsed !== null && parsed !== undefined) return JSON.stringify(parsed, null, 2)
  try {
    return JSON.stringify(JSON.parse(fallback), null, 2)
  } catch {
    return fallback
  }
}

function buildRawRequest(trace: LlmHttpTrace): string {
  const headers = Object.entries(trace.request_headers).map(([key, value]) => `${key}: ${value}`).join("\n")
  return `${trace.method} ${trace.url}\n${headers}\n\n${trace.request_body_text}`
}

function buildRawResponse(trace: LlmHttpTrace): string {
  const headers = Object.entries(trace.response_headers).map(([key, value]) => `${key}: ${value}`).join("\n")
  return `HTTP ${trace.status_code ?? "unknown"}\n${headers}\n\n${trace.response_body_text ?? ""}`
}

function formatDateTime(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return value
  return date.toLocaleString()
}
