export const PERFORMANCE_LOG_SCHEMA_VERSION = 1

export type PerformanceCategory =
  | "session"
  | "network"
  | "web_vital"
  | "long_task"
  | "interaction"
  | "render"
  | "memory"
  | "stream"
  | "span"
  | "gauge"
  | "error"
  | "alert"
  | "monitor"

export type PerformancePrimitive = string | number | boolean | null
export type PerformanceContext = Record<string, PerformancePrimitive | undefined>

export type PerformanceStats = {
  window_ms: number
  count: number
  total: number
  min: number
  max: number
  mean: number
  p50: number
  p95: number
  sample_count: number
  unit: string
}

export type PerformanceRecord = {
  schema_version: number
  timestamp: string
  monotonic_ms: number
  session_id: string
  source: "renderer"
  release: string
  mode: string
  category: PerformanceCategory
  name: string
  value?: number
  unit?: string
  duration_ms?: number
  severity?: "info" | "warning" | "error"
  trace_id?: string
  context?: Record<string, PerformancePrimitive>
  stats?: PerformanceStats
}

export type PerformanceGauge = {
  name: string
  value: number
  unit?: string
  context?: PerformanceContext
}

export type PerformanceLogWriteResult = { ok?: boolean; error?: string } | unknown
export type PerformanceLogSink = (records: PerformanceRecord[]) => Promise<PerformanceLogWriteResult>

type AggregateKey = string

type Aggregate = {
  category: PerformanceCategory
  name: string
  unit: string
  context?: Record<string, PerformancePrimitive>
  startedAt: number
  count: number
  total: number
  min: number
  max: number
  samples: number[]
}

type PerformanceMonitorOptions = {
  sink?: PerformanceLogSink
  now?: () => number
  timestamp?: () => string
  sessionId?: string
  release?: string
  mode?: string
  flushIntervalMs?: number
  aggregationIntervalMs?: number
  maxPendingRecords?: number
  batchSize?: number
  enabled?: boolean
}

const DEFAULT_FLUSH_INTERVAL_MS = 1_000
const DEFAULT_AGGREGATION_INTERVAL_MS = 5_000
const DEFAULT_MAX_PENDING_RECORDS = 2_000
const DEFAULT_BATCH_SIZE = 100
const MAX_SNAPSHOT_RECORDS = 1_000
const MAX_SAMPLES_PER_AGGREGATE = 128
const MAX_AGGREGATES = 500
const SINK_RETRY_BACKOFF_MS = 10_000
const ALERT_RATE_LIMIT_MS = 5_000

function defaultNow(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now()
}

function createSessionId(): string {
  const random = typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2)
  return `renderer-${Date.now().toString(36)}-${random}`
}

function finiteRound(value: number): number {
  return Number.isFinite(value) ? Math.round(value * 1000) / 1000 : 0
}

function percentile(samples: number[], ratio: number): number {
  if (samples.length === 0) return 0
  const sorted = [...samples].sort((left, right) => left - right)
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(sorted.length * ratio) - 1))]
}

function sanitizeContext(context?: PerformanceContext): Record<string, PerformancePrimitive> | undefined {
  if (!context) return undefined
  const sanitized: Record<string, PerformancePrimitive> = {}
  for (const key of Object.keys(context).sort()) {
    const value = context[key]
    if (value === undefined) continue
    if (/(?:authorization|cookie|api[_-]?key|access[_-]?token|refresh[_-]?token)/i.test(key)) {
      sanitized[key] = "<redacted>"
    } else if (typeof value === "number") {
      sanitized[key] = Number.isFinite(value) ? finiteRound(value) : 0
    } else if (typeof value === "string") {
      sanitized[key] = value.length > 500 ? `${value.slice(0, 500)}…` : value
    } else {
      sanitized[key] = value
    }
  }
  return Object.keys(sanitized).length > 0 ? sanitized : undefined
}

async function electronPerformanceSink(records: PerformanceRecord[]): Promise<PerformanceLogWriteResult> {
  if (typeof window === "undefined" || !window.spreadDesktop?.appendPerformanceLog) {
    throw new Error("performance_log_bridge_unavailable")
  }
  return window.spreadDesktop.appendPerformanceLog(records)
}

export class PerformanceMonitor {
  readonly sessionId: string
  private readonly sink: PerformanceLogSink
  private readonly now: () => number
  private readonly timestamp: () => string
  private readonly release: string
  private readonly mode: string
  private readonly flushIntervalMs: number
  private readonly aggregationIntervalMs: number
  private readonly maxPendingRecords: number
  private readonly batchSize: number
  private readonly aggregates = new Map<AggregateKey, Aggregate>()
  private readonly gaugeProviders = new Map<string, () => PerformanceGauge[]>()
  private readonly snapshotRecords: PerformanceRecord[] = []
  private readonly lastAlertAt = new Map<string, number>()
  private pendingRecords: PerformanceRecord[] = []
  private flushTimer: ReturnType<typeof setTimeout> | null = null
  private aggregateTimer: ReturnType<typeof setInterval> | null = null
  private gaugeTimer: ReturnType<typeof setInterval> | null = null
  private flushing: Promise<void> | null = null
  private started = false
  private droppedRecords = 0
  private totalDroppedRecords = 0
  private inFlightRecords = 0
  private sinkFailures = 0
  private sinkBackoffUntil = 0
  private enabled: boolean

  constructor(options: PerformanceMonitorOptions = {}) {
    this.enabled = options.enabled ?? true
    this.sink = options.sink ?? electronPerformanceSink
    this.now = options.now ?? defaultNow
    this.timestamp = options.timestamp ?? (() => new Date().toISOString())
    this.sessionId = options.sessionId ?? createSessionId()
    this.release = options.release ?? (typeof __APP_VERSION__ !== "undefined" ? __APP_VERSION__ : "unknown")
    this.mode = options.mode ?? (typeof import.meta !== "undefined" ? import.meta.env.MODE : "unknown")
    this.flushIntervalMs = options.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS
    this.aggregationIntervalMs = options.aggregationIntervalMs ?? DEFAULT_AGGREGATION_INTERVAL_MS
    this.maxPendingRecords = Number.isFinite(options.maxPendingRecords) && (options.maxPendingRecords ?? 0) >= 1
      ? Math.min(DEFAULT_MAX_PENDING_RECORDS, Math.floor(options.maxPendingRecords!)) : DEFAULT_MAX_PENDING_RECORDS
    this.batchSize = Number.isFinite(options.batchSize) && (options.batchSize ?? 0) >= 1
      ? Math.min(DEFAULT_BATCH_SIZE, Math.floor(options.batchSize!)) : DEFAULT_BATCH_SIZE
  }

  start(): void {
    if (this.started) return
    this.started = true
    this.enabled = true
    this.record("session", "renderer.started", {
      context: {
        hardware_concurrency: typeof navigator !== "undefined" ? navigator.hardwareConcurrency : null,
        user_agent: typeof navigator !== "undefined" ? navigator.userAgent : "unknown",
      },
    })
    this.aggregateTimer = setInterval(() => this.flushAggregates(), this.aggregationIntervalMs)
    this.gaugeTimer = setInterval(() => this.sampleGauges(), 15_000)
    this.scheduleFlush()
  }

  async stop(): Promise<void> {
    if (!this.started) return
    this.started = false
    if (this.aggregateTimer) clearInterval(this.aggregateTimer)
    if (this.gaugeTimer) clearInterval(this.gaugeTimer)
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.aggregateTimer = null
    this.gaugeTimer = null
    this.flushTimer = null
    this.flushAggregates()
    this.sampleGauges()
    this.record("session", "renderer.stopped")
    await this.flush()
    this.enabled = false
  }

  record(category: PerformanceCategory, name: string, entry: {
    value?: number
    unit?: string
    duration_ms?: number
    severity?: "info" | "warning" | "error"
    trace_id?: string
    context?: PerformanceContext
    stats?: PerformanceStats
  } = {}): void {
    if (!this.enabled) return
    const context = sanitizeContext(entry.context)
    const record: PerformanceRecord = {
      schema_version: PERFORMANCE_LOG_SCHEMA_VERSION,
      timestamp: this.timestamp(),
      monotonic_ms: finiteRound(this.now()),
      session_id: this.sessionId,
      source: "renderer",
      release: this.release,
      mode: this.mode,
      category,
      name,
      ...(entry.value !== undefined ? { value: finiteRound(entry.value) } : {}),
      ...(entry.unit ? { unit: entry.unit } : {}),
      ...(entry.duration_ms !== undefined ? { duration_ms: finiteRound(entry.duration_ms) } : {}),
      ...(entry.severity ? { severity: entry.severity } : {}),
      ...(entry.trace_id ? { trace_id: entry.trace_id } : {}),
      ...(context ? { context } : {}),
      ...(entry.stats ? { stats: entry.stats } : {}),
    }
    this.snapshotRecords.push(record)
    if (this.snapshotRecords.length > MAX_SNAPSHOT_RECORDS) this.snapshotRecords.shift()
    this.pendingRecords.push(record)
    this.trimPendingRecords()
    this.scheduleFlush()
  }

  observe(category: PerformanceCategory, name: string, value: number, context?: PerformanceContext, unit = "ms"): void {
    if (!this.enabled || !Number.isFinite(value)) return
    const sanitizedContext = sanitizeContext(context)
    const key = JSON.stringify([category, name, unit, sanitizedContext])
    const now = this.now()
    let aggregate = this.aggregates.get(key)
    if (!aggregate) {
      if (this.aggregates.size >= MAX_AGGREGATES) this.flushAggregates()
      aggregate = {
        category, name, unit, context: sanitizedContext, startedAt: now,
        count: 0, total: 0, min: Number.POSITIVE_INFINITY, max: Number.NEGATIVE_INFINITY, samples: [],
      }
      this.aggregates.set(key, aggregate)
    }
    aggregate.count += 1
    aggregate.total += value
    aggregate.min = Math.min(aggregate.min, value)
    aggregate.max = Math.max(aggregate.max, value)
    aggregate.samples.push(value)
    if (aggregate.samples.length > MAX_SAMPLES_PER_AGGREGATE) aggregate.samples.shift()
  }

  increment(name: string, context?: PerformanceContext, count = 1, category: PerformanceCategory = "stream"): void {
    this.observe(category, name, count, context, "count")
  }

  measureSync<T>(name: string, context: PerformanceContext | undefined, operation: () => T): T {
    if (!this.enabled) return operation()
    const startedAt = this.now()
    try {
      return operation()
    } finally {
      const duration = this.now() - startedAt
      this.observe("span", name, duration, context)
      if (duration >= 50) {
        this.alert("slow_sync_operation", { ...context, operation: name }, duration)
      }
    }
  }

  alert(name: string, context: PerformanceContext | undefined, value?: number, severity: "warning" | "error" = "warning", unit = "ms"): void {
    const stableContext = context ? Object.fromEntries([
      "operation", "scene_id", "agent_instance_id", "profiler_id", "metric", "entry_name", "event_type",
    ].filter((key) => context[key] !== undefined).map((key) => [key, context[key]])) : undefined
    const key = JSON.stringify([name, sanitizeContext(stableContext)])
    const now = this.now()
    const previous = this.lastAlertAt.get(key) ?? Number.NEGATIVE_INFINITY
    if (now - previous < ALERT_RATE_LIMIT_MS) return
    this.lastAlertAt.set(key, now)
    this.record("alert", name, { value, unit: value !== undefined ? unit : undefined, severity, context })
  }

  registerGaugeProvider(id: string, provider: () => PerformanceGauge[]): () => void {
    this.gaugeProviders.set(id, provider)
    return () => {
      if (this.gaugeProviders.get(id) === provider) this.gaugeProviders.delete(id)
    }
  }

  flushAggregates(): void {
    if (this.aggregates.size === 0) return
    const now = this.now()
    const aggregates = Array.from(this.aggregates.values())
    this.aggregates.clear()
    for (const aggregate of aggregates) {
      const stats: PerformanceStats = {
        window_ms: finiteRound(now - aggregate.startedAt),
        count: aggregate.count,
        total: finiteRound(aggregate.total),
        min: finiteRound(aggregate.min),
        max: finiteRound(aggregate.max),
        mean: finiteRound(aggregate.total / Math.max(1, aggregate.count)),
        p50: finiteRound(percentile(aggregate.samples, 0.5)),
        p95: finiteRound(percentile(aggregate.samples, 0.95)),
        sample_count: aggregate.samples.length,
        unit: aggregate.unit,
      }
      this.record(aggregate.category, aggregate.name, { context: aggregate.context, stats })
    }
  }

  sampleGauges(): void {
    for (const [providerId, provider] of this.gaugeProviders) {
      try {
        const gauges = provider()
        for (const gauge of gauges.slice(0, 500)) {
          this.record("gauge", gauge.name, { value: gauge.value, unit: gauge.unit ?? "count", context: gauge.context })
        }
      } catch (error) {
        this.record("error", "performance.gauge_failed", {
          severity: "error",
          context: { provider_id: providerId, error_message: error instanceof Error ? error.message : String(error) },
        })
      }
    }
    this.record("monitor", "queue.snapshot", {
      context: {
        pending_records: this.pendingRecords.length,
        in_flight_records: this.inFlightRecords,
        dropped_records: this.droppedRecords,
        total_dropped_records: this.totalDroppedRecords,
        sink_failures: this.sinkFailures,
        aggregate_groups: this.aggregates.size,
        gauge_providers: this.gaugeProviders.size,
      },
    })
  }

  snapshot(): PerformanceRecord[] {
    return this.snapshotRecords.map((record) => ({ ...record }))
  }

  flush(): Promise<void> {
    if (this.flushing) return this.flushing
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = null
    this.flushAggregates()
    if ((this.pendingRecords.length === 0 && this.droppedRecords === 0) || this.now() < this.sinkBackoffUntil) return Promise.resolve()
    this.flushing = this.drain().finally(() => {
      this.flushing = null
      if ((this.pendingRecords.length > 0 || this.droppedRecords > 0) && this.started) this.scheduleFlush()
    })
    return this.flushing
  }

  private trimPendingRecords(): void {
    while (this.pendingRecords.length > this.maxPendingRecords) {
      const disposableIndex = this.pendingRecords.findIndex((item) => (
        item.category !== "error" && item.category !== "alert" && item.severity !== "error"
      ))
      this.pendingRecords.splice(disposableIndex >= 0 ? disposableIndex : 0, 1)
      this.droppedRecords += 1
      this.totalDroppedRecords += 1
    }
  }

  private async drain(): Promise<void> {
    while (this.pendingRecords.length > 0 || this.droppedRecords > 0) {
      const reportedDrops = this.droppedRecords
      const records = this.pendingRecords.splice(0, this.batchSize - (reportedDrops > 0 ? 1 : 0))
      const batch = reportedDrops > 0
        ? [this.makeMonitorRecord("records.dropped", reportedDrops), ...records]
        : records
      this.inFlightRecords = batch.length
      try {
        const result = await this.sink(batch)
        if (result && typeof result === "object" && "ok" in result && result.ok === false) {
          throw new Error("error" in result ? String(result.error) : "performance_log_write_failed")
        }
        // Acknowledge this report only; drops that occurred during await remain pending.
        this.droppedRecords -= reportedDrops
      } catch {
        this.sinkFailures += 1
        this.pendingRecords.unshift(...records)
        this.trimPendingRecords()
        this.sinkBackoffUntil = this.now() + SINK_RETRY_BACKOFF_MS
        return
      } finally {
        this.inFlightRecords = 0
      }
    }
  }

  private makeMonitorRecord(name: string, value: number): PerformanceRecord {
    return {
      schema_version: PERFORMANCE_LOG_SCHEMA_VERSION,
      timestamp: this.timestamp(), monotonic_ms: finiteRound(this.now()), session_id: this.sessionId,
      source: "renderer", release: this.release, mode: this.mode, category: "monitor", name, value, unit: "count",
    }
  }

  private scheduleFlush(): void {
    if (!this.started || this.flushTimer || this.flushing) return
    this.flushTimer = setTimeout(() => { void this.flush() }, this.flushIntervalMs)
  }
}

export const performanceMonitor = new PerformanceMonitor({ enabled: false })

export function performanceErrorContext(error: unknown): PerformanceContext {
  if (error instanceof Error) {
    return { error_name: error.name, error_message: error.message, error_stack: error.stack?.slice(0, 4_000) }
  }
  return { error_name: "UnknownError", error_message: typeof error === "string" ? error : JSON.stringify(error)?.slice(0, 500) }
}
