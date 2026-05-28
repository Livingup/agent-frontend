import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react"
import { useMutation } from "@tanstack/react-query"
import { Check, ChevronDown, ChevronRight, Clipboard, FileSearch, Search } from "lucide-react"
import { useSearchParams } from "react-router-dom"

import { getLlmHttpTrace, type LlmHttpTrace } from "@/features/logs/logsApi"
import { HttpError } from "@/shared/api/httpClient"

type MessageKind = "request" | "response"
type ViewMode = "raw" | "pretty"
type PrettyPayload = {
  value: unknown
  text: string
}
type PrettyPayloadOptions = {
  parseSse?: boolean
}
type PrettySseEvent = {
  index: number
  event?: string
  id?: string
  retry?: number | string
  data?: unknown
  comments?: string[]
}
type JsonExpansionOverrides = Record<string, boolean>

const JSON_STRING_PREVIEW_LENGTH = 160
const JSON_INDENT_PX = 18

export function LogsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const initialId = searchParams.get("id") ?? ""
  const [requestId, setRequestId] = useState(initialId)
  const [selectedKind, setSelectedKind] = useState<MessageKind>("request")
  const [viewMode, setViewMode] = useState<ViewMode>("raw")
  const [copied, setCopied] = useState(false)
  const [jsonExpansionOverrides, setJsonExpansionOverrides] = useState<JsonExpansionOverrides>({})
  const traceMutation = useMutation({ mutationFn: getLlmHttpTrace })
  const trace = traceMutation.data

  useEffect(() => {
    if (initialId.trim()) {
      traceMutation.mutate(initialId.trim())
    }
  }, [])

  useEffect(() => {
    setJsonExpansionOverrides({})
  }, [selectedKind, trace?.llm_request_id, viewMode])

  const prettyPayload = useMemo(() => {
    if (!trace || viewMode !== "pretty") return null
    if (selectedKind === "request") return resolvePrettyPayload(trace.request_body_json, trace.request_body_text)
    return resolvePrettyPayload(trace.response_body_json, trace.response_body_text ?? "", {
      parseSse: trace.is_stream || trace.response_content_type?.includes("text/event-stream") === true,
    })
  }, [selectedKind, trace, viewMode])

  const displayedText = useMemo(() => {
    if (!trace) return ""
    if (selectedKind === "request") {
      if (viewMode === "raw") return trace.raw_request_text ?? buildRawRequest(trace)
      return prettyPayload?.text ?? ""
    }
    if (viewMode === "raw") return trace.raw_response_text ?? buildRawResponse(trace)
    return prettyPayload?.text ?? ""
  }, [prettyPayload, selectedKind, trace, viewMode])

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

  const handleToggleJsonNode = (path: string, value: unknown) => {
    setJsonExpansionOverrides((current) => ({
      ...current,
      [path]: !jsonNodeExpanded(path, value, current),
    }))
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-app-bg text-app-primary">
      <header className="shrink-0 border-b border-app-border/80 bg-app-bg px-5 py-4">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-sm font-semibold text-app-primary">LLM HTTP Request Trace</h1>
            <p className="mt-0.5 text-xs text-app-muted">查看单次 LLM 调用的真实 HTTP 请求和响应报文。</p>
          </div>
          {trace ? <TraceStatus trace={trace} /> : null}
        </div>
        <form onSubmit={handleSubmit} className="mt-4 flex min-w-0 items-center gap-2">
          <label className="sr-only" htmlFor="llm-request-id">
            LLM Request ID
          </label>
          <input
            id="llm-request-id"
            type="text"
            value={requestId}
            onChange={(event) => setRequestId(event.target.value)}
            placeholder="llm-call-...:candidate-0:key-0:retry-0"
            className="block h-9 min-w-0 flex-1 rounded-md border border-app-border/80 bg-app-surface/85 px-3 font-mono text-xs text-app-primary outline-none placeholder:text-app-subtle focus:border-app-border-strong"
          />
          <button
            type="submit"
            disabled={!requestId.trim() || traceMutation.isPending}
            className="inline-flex h-9 shrink-0 items-center justify-center gap-2 rounded-md bg-blue-600 px-4 text-sm font-medium text-white transition hover:bg-blue-500 disabled:cursor-not-allowed disabled:bg-app-selected disabled:text-app-muted"
          >
            <Search size={15} />
            {traceMutation.isPending ? "查询中" : "查询"}
          </button>
        </form>
      </header>
      <main className="min-h-0 flex-1 overflow-auto p-5">
        {traceMutation.isError ? <ErrorPanel error={traceMutation.error} /> : trace ? (
          <div className="space-y-4">
            <TraceSummary trace={trace} />
            <section className="overflow-hidden rounded-lg border border-app-border/80 bg-app-surface/80">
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
                  className="inline-flex h-8 items-center gap-2 rounded-md border border-app-border/80 px-3 text-xs text-app-secondary transition hover:bg-app-surface-hover hover:text-app-primary"
                >
                  {copied ? <Check size={14} /> : <Clipboard size={14} />}
                  {copied ? "已复制" : "复制"}
                </button>
              </div>
              <div className="break-all border-y border-app-border/80 bg-app-bg px-4 py-2 font-mono text-[11px] text-app-muted">
                {selectedKind === "request" ? trace.method : `HTTP ${trace.status_code ?? "pending"}`} · {viewMode.toUpperCase()} · {trace.llm_request_id}
              </div>
              {viewMode === "pretty" && prettyPayload ? (
                <JsonTree
                  value={prettyPayload.value}
                  expansionOverrides={jsonExpansionOverrides}
                  onToggle={handleToggleJsonNode}
                />
              ) : (
                <pre className="min-h-[24rem] whitespace-pre-wrap break-words bg-app-surface-muted p-4 font-mono text-xs leading-5 text-app-secondary">
                  {displayedText || "无内容"}
                </pre>
              )}
            </section>
          </div>
        ) : (
          <EmptyState />
        )}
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
    <section className="rounded-lg border border-app-border/80 bg-app-surface/80 p-4">
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
        <SummaryField
          label="Request ID"
          value={trace.llm_request_id}
          helper="单次 HTTP 请求尝试；用于精确查询日志。"
        />
        <SummaryField
          label="Call ID"
          value={trace.llm_call_id}
          helper="一次逻辑 LLM 调用；同一 call 下可包含多次 candidate/key/retry 请求。"
          muted
        />
      </div>
      <div className="mt-4 grid gap-x-5 gap-y-3 md:grid-cols-2 xl:grid-cols-5">
        {items.map(([label, value]) => (
          <div key={label} className="min-w-0">
            <div className="text-[11px] uppercase tracking-wide text-app-muted">{label}</div>
            <div className="mt-1 truncate font-mono text-xs text-app-primary" title={String(value ?? "-")}>{value ?? "-"}</div>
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

function SummaryField({
  label,
  value,
  helper,
  muted = false,
}: {
  label: string
  value: string
  helper: string
  muted?: boolean
}) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] uppercase tracking-wide text-app-muted">{label}</div>
      <div className={["mt-1 break-all font-mono text-xs", muted ? "text-app-secondary" : "text-app-primary"].join(" ")} title={value}>
        {value}
      </div>
      <div className="mt-1 text-[11px] leading-4 text-slate-600">{helper}</div>
    </div>
  )
}

function JsonTree({
  value,
  expansionOverrides,
  onToggle,
}: {
  value: unknown
  expansionOverrides: JsonExpansionOverrides
  onToggle: (path: string, value: unknown) => void
}) {
  return (
    <div className="min-h-[24rem] bg-app-surface-muted p-4 font-mono text-xs leading-5 text-app-secondary">
      <JsonNode
        value={value}
        path="$"
        depth={0}
        expansionOverrides={expansionOverrides}
        onToggle={onToggle}
      />
    </div>
  )
}

function JsonNode({
  value,
  path,
  depth,
  name,
  trailingComma = false,
  expansionOverrides,
  onToggle,
}: {
  value: unknown
  path: string
  depth: number
  name?: string
  trailingComma?: boolean
  expansionOverrides: JsonExpansionOverrides
  onToggle: (path: string, value: unknown) => void
}) {
  if (Array.isArray(value)) {
    return (
      <JsonArrayNode
        value={value}
        path={path}
        depth={depth}
        name={name}
        trailingComma={trailingComma}
        expansionOverrides={expansionOverrides}
        onToggle={onToggle}
      />
    )
  }
  if (isJsonObject(value)) {
    return (
      <JsonObjectNode
        value={value}
        path={path}
        depth={depth}
        name={name}
        trailingComma={trailingComma}
        expansionOverrides={expansionOverrides}
        onToggle={onToggle}
      />
    )
  }
  if (typeof value === "string") {
    return (
      <JsonStringNode
        value={value}
        path={path}
        depth={depth}
        name={name}
        trailingComma={trailingComma}
        expansionOverrides={expansionOverrides}
        onToggle={onToggle}
      />
    )
  }
  return <JsonPrimitiveLine value={value} depth={depth} name={name} trailingComma={trailingComma} />
}

function JsonObjectNode({
  value,
  path,
  depth,
  name,
  trailingComma,
  expansionOverrides,
  onToggle,
}: {
  value: Record<string, unknown>
  path: string
  depth: number
  name?: string
  trailingComma: boolean
  expansionOverrides: JsonExpansionOverrides
  onToggle: (path: string, value: unknown) => void
}) {
  const entries = Object.entries(value)
  const expanded = jsonNodeExpanded(path, value, expansionOverrides)
  if (!expanded) {
    return (
      <JsonToggleLine
        depth={depth}
        name={name}
        expanded={false}
        onToggle={() => onToggle(path, value)}
      >
        <span className="text-app-secondary">{`{ … }`}</span>
        <span className="ml-2 text-slate-600">{entries.length} fields</span>
        {trailingComma ? <span className="text-app-muted">,</span> : null}
      </JsonToggleLine>
    )
  }
  return (
    <>
      <JsonToggleLine depth={depth} name={name} expanded onToggle={() => onToggle(path, value)}>
        <span className="text-app-secondary">{"{"}</span>
      </JsonToggleLine>
      {entries.map(([key, child], index) => (
        <JsonNode
          key={jsonChildPath(path, key)}
          value={child}
          path={jsonChildPath(path, key)}
          depth={depth + 1}
          name={key}
          trailingComma={index < entries.length - 1}
          expansionOverrides={expansionOverrides}
          onToggle={onToggle}
        />
      ))}
      <JsonClosingLine depth={depth} token="}" trailingComma={trailingComma} />
    </>
  )
}

function JsonArrayNode({
  value,
  path,
  depth,
  name,
  trailingComma,
  expansionOverrides,
  onToggle,
}: {
  value: unknown[]
  path: string
  depth: number
  name?: string
  trailingComma: boolean
  expansionOverrides: JsonExpansionOverrides
  onToggle: (path: string, value: unknown) => void
}) {
  const expanded = jsonNodeExpanded(path, value, expansionOverrides)
  if (!expanded) {
    return (
      <JsonToggleLine
        depth={depth}
        name={name}
        expanded={false}
        onToggle={() => onToggle(path, value)}
      >
        <span className="text-app-secondary">[ … ]</span>
        <span className="ml-2 text-slate-600">{value.length} items</span>
        {trailingComma ? <span className="text-app-muted">,</span> : null}
      </JsonToggleLine>
    )
  }
  return (
    <>
      <JsonToggleLine depth={depth} name={name} expanded onToggle={() => onToggle(path, value)}>
        <span className="text-app-secondary">[</span>
      </JsonToggleLine>
      {value.map((child, index) => (
        <JsonNode
          key={jsonChildPath(path, index)}
          value={child}
          path={jsonChildPath(path, index)}
          depth={depth + 1}
          trailingComma={index < value.length - 1}
          expansionOverrides={expansionOverrides}
          onToggle={onToggle}
        />
      ))}
      <JsonClosingLine depth={depth} token="]" trailingComma={trailingComma} />
    </>
  )
}

function JsonStringNode({
  value,
  path,
  depth,
  name,
  trailingComma,
  expansionOverrides,
  onToggle,
}: {
  value: string
  path: string
  depth: number
  name?: string
  trailingComma: boolean
  expansionOverrides: JsonExpansionOverrides
  onToggle: (path: string, value: unknown) => void
}) {
  const expanded = jsonNodeExpanded(path, value, expansionOverrides)
  const displayedValue = expanded ? value : shortJsonString(value)
  return (
    <JsonToggleLine depth={depth} name={name} expanded={expanded} onToggle={() => onToggle(path, value)}>
      <span className="break-all text-emerald-400">{JSON.stringify(displayedValue)}</span>
      {!expanded && value.length > displayedValue.length ? <span className="ml-2 text-slate-600">{value.length} chars</span> : null}
      {trailingComma ? <span className="text-app-muted">,</span> : null}
    </JsonToggleLine>
  )
}

function JsonPrimitiveLine({
  value,
  depth,
  name,
  trailingComma,
}: {
  value: unknown
  depth: number
  name?: string
  trailingComma: boolean
}) {
  return (
    <div className="flex min-w-0 items-start gap-1" style={{ paddingLeft: depth * JSON_INDENT_PX }}>
      <span className="inline-block w-4 shrink-0" />
      {name !== undefined ? <JsonKey name={name} /> : null}
      <span className={jsonPrimitiveClassName(value)}>{String(value)}</span>
      {trailingComma ? <span className="text-app-muted">,</span> : null}
    </div>
  )
}

function JsonToggleLine({
  depth,
  name,
  expanded,
  onToggle,
  children,
}: {
  depth: number
  name?: string
  expanded: boolean
  onToggle: () => void
  children: ReactNode
}) {
  return (
    <div className="flex min-w-0 items-start gap-1" style={{ paddingLeft: depth * JSON_INDENT_PX }}>
      <button
        type="button"
        onClick={onToggle}
        className="mt-0.5 inline-flex h-4 w-4 shrink-0 items-center justify-center rounded text-app-muted transition hover:bg-app-selected hover:text-app-primary"
        aria-label={expanded ? "折叠字段" : "展开字段"}
      >
        {expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
      </button>
      {name !== undefined ? <JsonKey name={name} /> : null}
      <span className="min-w-0">{children}</span>
    </div>
  )
}

function JsonClosingLine({ depth, token, trailingComma }: { depth: number; token: string; trailingComma: boolean }) {
  return (
    <div className="flex items-start gap-1" style={{ paddingLeft: depth * JSON_INDENT_PX }}>
      <span className="inline-block w-4 shrink-0" />
      <span className="text-app-secondary">{token}</span>
      {trailingComma ? <span className="text-app-muted">,</span> : null}
    </div>
  )
}

function JsonKey({ name }: { name: string }) {
  return <span className="shrink-0 text-purple-300">{JSON.stringify(name)}:<span className="text-app-muted"> </span></span>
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
    <div className="inline-flex rounded-md border border-app-border/80 bg-app-surface/80 p-0.5">
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          onClick={() => onChange(option.value)}
          className={[
            "rounded px-2.5 py-1 text-xs transition",
            value === option.value ? "bg-app-selected text-white" : "text-app-muted hover:text-app-secondary",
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
    <div className="flex h-full min-h-[24rem] items-center justify-center rounded-lg border border-dashed border-app-border/80 bg-app-surface/70">
      <div className="max-w-sm text-center">
        <FileSearch className="mx-auto text-slate-600" size={34} />
        <div className="mt-3 text-sm font-medium text-app-secondary">输入 LLM Request ID 查询 HTTP 报文</div>
        <div className="mt-1 text-xs leading-5 text-slate-600">从 LLM 调用事件中复制 `llm_request_id`，在上方输入后精确查询。</div>
      </div>
    </div>
  )
}

function resolvePrettyPayload(parsed: unknown | null, fallback: string, options: PrettyPayloadOptions = {}): PrettyPayload {
  if (options.parseSse) {
    const sseValue = parseSsePayload(fallback) ?? (typeof parsed === "string" ? parseSsePayload(parsed) : null)
    if (sseValue) return { value: sseValue, text: JSON.stringify(sseValue, null, 2) }
  }
  if (parsed !== null && parsed !== undefined) {
    return { value: parsed, text: JSON.stringify(parsed, null, 2) }
  }
  try {
    const value = JSON.parse(fallback)
    return { value, text: JSON.stringify(value, null, 2) }
  } catch {
    return { value: fallback, text: fallback }
  }
}

function parseSsePayload(text: string): unknown | null {
  const trimmed = text.trim()
  if (trimmed.startsWith("\"")) {
    try {
      const decoded = JSON.parse(trimmed)
      if (typeof decoded === "string") {
        const decodedPayload = parseSsePayloadText(decoded)
        if (decodedPayload) return decodedPayload
      }
    } catch {
      return null
    }
  }
  const directPayload = parseSsePayloadText(text)
  if (directPayload) return directPayload
  try {
    const decoded = JSON.parse(trimmed)
    if (typeof decoded === "string") return parseSsePayloadText(decoded)
  } catch {
    return null
  }
  return null
}

function parseSsePayloadText(text: string): unknown | null {
  if (!looksLikeSseText(text)) return null
  const normalized = normalizeSseText(text)
  const blocks = normalized.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean)
  const events = blocks.map(parseSseEventBlock).filter((event): event is PrettySseEvent => event !== null)
  if (events.length === 0) return null
  return {
    format: "text/event-stream",
    event_count: events.length,
    events,
  }
}

function normalizeSseText(text: string): string {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n")
  if (normalized.includes("\n")) return normalized
  return normalized.replace(/\\r\\n/g, "\n").replace(/\\n/g, "\n")
}

function looksLikeSseText(text: string): boolean {
  const trimmed = normalizeSseText(text).trimStart()
  return trimmed.startsWith("event:") || trimmed.startsWith("data:") || trimmed.includes("\nevent:") || trimmed.includes("\ndata:")
}

function parseSseEventBlock(block: string, index: number): PrettySseEvent | null {
  const event: PrettySseEvent = { index }
  const dataLines: string[] = []
  const comments: string[] = []
  for (const line of block.split("\n")) {
    if (line.startsWith(":")) {
      comments.push(line.slice(1).trimStart())
      continue
    }
    const separatorIndex = line.indexOf(":")
    const field = separatorIndex >= 0 ? line.slice(0, separatorIndex) : line
    const rawValue = separatorIndex >= 0 ? line.slice(separatorIndex + 1) : ""
    const value = rawValue.startsWith(" ") ? rawValue.slice(1) : rawValue
    if (field === "event") event.event = value
    if (field === "id") event.id = value
    if (field === "retry") event.retry = Number.isFinite(Number(value)) && value.trim() !== "" ? Number(value) : value
    if (field === "data") dataLines.push(value)
  }
  if (comments.length > 0) event.comments = comments
  if (dataLines.length > 0) event.data = parseSseData(dataLines.join("\n"))
  if (!event.event && event.data === undefined && !event.id && event.retry === undefined && !event.comments) return null
  return event
}

function parseSseData(data: string): unknown {
  const trimmed = data.trim()
  if (!trimmed || trimmed === "[DONE]") return data
  try {
    return JSON.parse(trimmed)
  } catch {
    return data
  }
}

function jsonNodeExpanded(path: string, value: unknown, expansionOverrides: JsonExpansionOverrides): boolean {
  if (Object.prototype.hasOwnProperty.call(expansionOverrides, path)) {
    return expansionOverrides[path]
  }
  if (typeof value === "string") return value.length <= JSON_STRING_PREVIEW_LENGTH
  return true
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function jsonChildPath(path: string, key: string | number): string {
  return typeof key === "number" ? `${path}[${key}]` : `${path}[${JSON.stringify(key)}]`
}

function shortJsonString(value: string): string {
  if (value.length <= JSON_STRING_PREVIEW_LENGTH) return value
  return `${value.slice(0, JSON_STRING_PREVIEW_LENGTH)}…`
}

function jsonPrimitiveClassName(value: unknown): string {
  if (value === null) return "text-app-muted"
  if (typeof value === "number") return "text-amber-300"
  if (typeof value === "boolean") return "text-blue-300"
  return "text-app-secondary"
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
