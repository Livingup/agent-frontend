import { useEffect, useMemo, useState, type FormEvent } from "react"
import { useMutation } from "@tanstack/react-query"
import { Check, Clipboard, FileSearch, Search } from "lucide-react"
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
    <div className="flex h-full min-h-0 bg-[#101112] text-slate-100">
      <aside className="flex w-80 shrink-0 flex-col border-r border-white/10 bg-[#141719]">
        <form onSubmit={handleSubmit} className="space-y-4 border-b border-white/10 p-4">
          <div>
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <FileSearch size={16} />
              日志查询
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-500">按唯一 LLM Request ID 查询一次 HTTP 请求与响应。</p>
          </div>
          <div className="space-y-2">
            <label className="block text-xs font-medium text-slate-400" htmlFor="llm-request-id">
              LLM Request ID
            </label>
            <textarea
              id="llm-request-id"
              value={requestId}
              onChange={(event) => setRequestId(event.target.value)}
              placeholder="llm-call-...:candidate-0:key-0:retry-0"
              rows={5}
              className="block w-full resize-none rounded-md border border-white/10 bg-white/[0.04] px-3 py-2 font-mono text-xs leading-5 text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/20"
            />
          </div>
          <button
            type="submit"
            disabled={!requestId.trim() || traceMutation.isPending}
            className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-3 text-sm font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-slate-500"
          >
            <Search size={15} />
            {traceMutation.isPending ? "查询中" : "查询"}
          </button>
        </form>
        <div className="space-y-3 p-4 text-xs leading-5 text-slate-500">
          <div className="rounded-md bg-white/[0.03] p-3">
            当前只支持精确 ID 查询，不提供日志列表和筛选。
          </div>
          <div className="rounded-md bg-white/[0.03] p-3">
            HTTP 报文独立存储；敏感 header 与 URL key 在后端入库前脱敏。
          </div>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 bg-[#101112] px-5">
          <div>
            <h1 className="text-sm font-semibold text-slate-100">LLM HTTP Request Trace</h1>
            <p className="mt-0.5 text-xs text-slate-500">查看单次 LLM 调用的真实 HTTP 请求和响应报文。</p>
          </div>
          {trace ? <TraceStatus trace={trace} /> : null}
        </header>
        <div className="min-h-0 flex-1 overflow-auto p-5">
          {traceMutation.isError ? <ErrorPanel error={traceMutation.error} /> : trace ? (
            <div className="space-y-4">
              <TraceSummary trace={trace} />
              <section className="overflow-hidden rounded-lg border border-white/10 bg-white/[0.03]">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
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
                    className="inline-flex h-8 items-center gap-2 rounded-md border border-white/10 px-3 text-xs text-slate-300 transition hover:bg-white/[0.06] hover:text-white"
                  >
                    {copied ? <Check size={14} /> : <Clipboard size={14} />}
                    {copied ? "已复制" : "复制"}
                  </button>
                </div>
                <div className="border-y border-white/10 bg-[#101112] px-4 py-2 font-mono text-[11px] text-slate-500">
                  {selectedKind === "request" ? trace.method : `HTTP ${trace.status_code ?? "pending"}`} · {viewMode.toUpperCase()} · {trace.llm_request_id}
                </div>
                <pre className="max-h-[calc(100vh-21rem)] min-h-[24rem] overflow-auto whitespace-pre-wrap break-words bg-black/30 p-4 font-mono text-xs leading-5 text-slate-300">
                  {displayedText || "无内容"}
                </pre>
              </section>
            </div>
          ) : (
            <EmptyState />
          )}
        </div>
      </main>
    </div>
  )
}

function TraceStatus({ trace }: { trace: LlmHttpTrace }) {
  const tone = trace.status === "completed" ? "bg-green-500/20 text-green-400" : trace.status === "failed" ? "bg-red-500/20 text-red-400" : "bg-blue-500/20 text-blue-300"
  return <span className={["rounded-full px-2.5 py-1 text-xs font-medium", tone].join(" ")}>{trace.status}</span>
}

function TraceSummary({ trace }: { trace: LlmHttpTrace }) {
  const items = [
    ["Request ID", trace.llm_request_id],
    ["Call ID", trace.llm_call_id],
    ["Provider", trace.provider_id],
    ["Model", trace.model_alias ?? trace.model_id],
    ["API", trace.api_format],
    ["HTTP", `${trace.method} ${trace.status_code ?? "pending"}`],
    ["Duration", trace.duration_ms == null ? "-" : `${trace.duration_ms}ms`],
    ["Stream", trace.is_stream ? `yes${trace.sse_event_count == null ? "" : ` · ${trace.sse_event_count} events`}` : "no"],
    ["Started", formatDateTime(trace.started_at)],
    ["Completed", trace.completed_at ? formatDateTime(trace.completed_at) : "-"],
  ]
  return (
    <section className="rounded-lg border border-white/10 bg-white/[0.03] p-4">
      <div className="grid gap-x-5 gap-y-3 md:grid-cols-2 xl:grid-cols-5">
        {items.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
            <div className="mt-1 truncate font-mono text-xs text-slate-200" title={String(value ?? "-")}>{value ?? "-"}</div>
          </div>
        ))}
      </div>
      {trace.error_message ? (
        <div className="mt-4 rounded-md border border-red-500/20 bg-red-500/10 px-3 py-2">
          <div className="text-[11px] uppercase tracking-wide text-red-300">{trace.error_type ?? "Error"}</div>
          <div className="mt-1 text-xs leading-5 text-red-100">{trace.error_message}</div>
        </div>
      ) : null}
    </section>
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
    <div className="inline-flex rounded-md border border-white/10 bg-white/[0.03] p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={[
            "rounded px-2.5 py-1 text-xs transition",
            value === option.value ? "bg-white/12 text-white" : "text-slate-500 hover:text-slate-300",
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
    <div className="rounded-lg border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm text-red-100">
      {message}
    </div>
  )
}

function EmptyState() {
  return (
    <div className="flex h-full min-h-[24rem] items-center justify-center rounded-lg border border-dashed border-white/10 bg-white/[0.02]">
      <div className="max-w-sm text-center">
        <FileSearch className="mx-auto text-slate-600" size={34} />
        <div className="mt-3 text-sm font-medium text-slate-300">输入 LLM Request ID 查询 HTTP 报文</div>
        <div className="mt-1 text-xs leading-5 text-slate-600">从 LLM 调用事件中复制 `llm_request_id`，在左侧输入后精确查询。</div>
      </div>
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
