import { useEffect, useMemo, useState, type FormEvent } from "react"
import { useMutation } from "@tanstack/react-query"
import { Clipboard, FileSearch, Search } from "lucide-react"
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
        <div className="border-b border-white/10 px-4 py-4">
          <div className="flex items-center gap-2 text-sm font-medium text-slate-100">
            <FileSearch size={16} />
            日志查询
          </div>
          <p className="mt-1 text-xs text-slate-500">当前仅支持按唯一 LLM 请求 ID 查询 HTTP 报文。</p>
        </div>
        <form onSubmit={handleSubmit} className="space-y-3 px-4 py-4">
          <label className="block text-xs font-medium text-slate-400" htmlFor="llm-request-id">
            LLM Request ID
          </label>
          <textarea
            id="llm-request-id"
            value={requestId}
            onChange={(event) => setRequestId(event.target.value)}
            placeholder="llm-call-...:candidate-0:key-0:retry-0"
            rows={5}
            className="w-full resize-none rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-xs text-slate-100 outline-none placeholder:text-slate-600 focus:border-white/25"
          />
          <button
            type="submit"
            disabled={!requestId.trim() || traceMutation.isPending}
            className="inline-flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-sky-500/90 px-3 text-sm font-medium text-white transition hover:bg-sky-400 disabled:cursor-not-allowed disabled:bg-white/10 disabled:text-slate-500"
          >
            <Search size={15} />
            {traceMutation.isPending ? "查询中" : "查询"}
          </button>
        </form>
        <div className="mt-auto border-t border-white/10 px-4 py-3 text-xs text-slate-500">
          HTTP 报文独立存储，不混入 Agent Trace；敏感 header 与 URL key 已脱敏。
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-white/10 px-5">
          <div>
            <h1 className="text-sm font-semibold text-slate-100">LLM HTTP Request Trace</h1>
            <p className="mt-0.5 text-xs text-slate-500">按唯一请求 ID 查看单次 LLM HTTP 请求和响应报文。</p>
          </div>
          {trace ? <TraceStatus trace={trace} /> : null}
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-5">
          {traceMutation.isError ? <ErrorPanel error={traceMutation.error} /> : trace ? (
            <div className="space-y-4">
              <TraceSummary trace={trace} />
              <div className="overflow-hidden rounded-xl border border-white/10 bg-[#151719]">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 px-4 py-3">
                  <div className="flex items-center gap-2">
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
                    className="inline-flex h-8 items-center gap-2 rounded-lg border border-white/10 px-3 text-xs text-slate-300 transition hover:bg-white/[0.06] hover:text-white"
                  >
                    <Clipboard size={14} />
                    {copied ? "已复制" : "复制"}
                  </button>
                </div>
                <pre className="max-h-[calc(100vh-21rem)] min-h-[24rem] overflow-auto whitespace-pre-wrap break-words bg-[#0c0d0e] p-4 text-xs leading-5 text-slate-300">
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

function TraceStatus({ trace }: { trace: LlmHttpTrace }) {
  const tone = trace.status === "completed" ? "bg-emerald-500/15 text-emerald-300" : trace.status === "failed" ? "bg-rose-500/15 text-rose-300" : "bg-sky-500/15 text-sky-300"
  return <span className={["rounded-full px-2.5 py-1 text-xs", tone].join(" ")}>{trace.status}</span>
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
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
          <div className="text-[11px] uppercase tracking-wide text-slate-500">{label}</div>
          <div className="mt-1 truncate text-xs text-slate-200" title={String(value ?? "-")}>{value ?? "-"}</div>
        </div>
      ))}
      {trace.error_message ? (
        <div className="min-w-0 rounded-xl border border-rose-500/20 bg-rose-500/10 px-3 py-2 md:col-span-2 xl:col-span-5">
          <div className="text-[11px] uppercase tracking-wide text-rose-300">{trace.error_type ?? "Error"}</div>
          <div className="mt-1 text-xs text-rose-100">{trace.error_message}</div>
        </div>
      ) : null}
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
    <div className="inline-flex rounded-lg border border-white/10 bg-white/[0.03] p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={["rounded-md px-2.5 py-1 text-xs transition", value === option.value ? "bg-white/12 text-white" : "text-slate-500 hover:text-slate-200"].join(" ")}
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
    <div className="rounded-xl border border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
      {message}
    </div>
  )
}

function EmptyState() {
  return (
    <div className="flex h-full min-h-[24rem] items-center justify-center rounded-xl border border-dashed border-white/10 bg-white/[0.02]">
      <div className="text-center">
        <FileSearch className="mx-auto text-slate-600" size={36} />
        <div className="mt-3 text-sm text-slate-300">输入 LLM Request ID 查询 HTTP 报文</div>
        <div className="mt-1 text-xs text-slate-600">当前不提供列表和筛选，只支持精确 ID 查询。</div>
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
