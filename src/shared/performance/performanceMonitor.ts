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

type AggregateFamily = { base: Aggregate; variants: Map<string, Aggregate> }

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
const MAX_VARIANTS_PER_METRIC = 16
const MAX_ALERT_KEYS = 128
// IDs, paths, byte sizes, exact counts and timestamps are diagnostics, not series labels.
const AGGREGATE_DIMENSIONS = new Set([
  "event_type", "event_name", "entry_name", "initiator_type", "method", "operation", "request_type",
  "status", "ready_state", "profiler_id", "phase", "mode", "outcome", "background", "has_active_aggregation",
  "bubble_kind", "cache_tier", "text_length_bucket",
])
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

function aggregateDimensions(context?: PerformanceContext): Record<string, PerformancePrimitive> | undefined {
  if (!context) return undefined
  const keys = Object.keys(context).filter((key) => AGGREGATE_DIMENSIONS.has(key)).sort()
  let dimensions: Record<string, PerformancePrimitive> | undefined
  for (const key of keys) {
    const value = context[key]
    if (value === undefined || value === null || (typeof value === "number" && !Number.isFinite(value))) continue
    dimensions ??= {}
    dimensions[key] = typeof value === "string" && value.length > 64 ? "other" : value
  }
  return dimensions
}

function emptyAggregate(category: PerformanceCategory, name: string, unit: string, context?: Aggregate["context"]): Aggregate {
  return { category, name, unit, context, startedAt: 0, count: 0, total: 0,
    min: Number.POSITIVE_INFINITY, max: Number.NEGATIVE_INFINITY, samples: [] }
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
  private readonly families = new Map<string, AggregateFamily>()
  private aggregateSlots = 0
  private foldedObservations = 0
  private unattributedObservations = 0
  private nextCardinalityReportAt = 0
  private nextAlertSweepAt = 0
  private snapshotWriteIndex = 0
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
    this.snapshotRecords[this.snapshotWriteIndex] = record
    this.snapshotWriteIndex = (this.snapshotWriteIndex + 1) % MAX_SNAPSHOT_RECORDS
    this.pendingRecords.push(record)
    this.trimPendingRecords()
    this.scheduleFlush()
  }

  observe(category: PerformanceCategory, name: string, value: number, context?: PerformanceContext, unit = "ms"): void {
    if (!this.enabled || !Number.isFinite(value)) return
    const familyKey = JSON.stringify([category, name, unit])
    let family = this.families.get(familyKey)
    if (!family) {
      if (this.aggregateSlots >= MAX_AGGREGATES) {
        // No room even for this metric's identity. Count the omission; never mix units.
        this.unattributedObservations += 1
        return
      }
      family = { base: emptyAggregate(category, name, unit), variants: new Map() }
      this.families.set(familyKey, family)
      this.aggregateSlots += 1
    }
    let aggregate = family.base
    const dimensions = aggregateDimensions(context)
    if (dimensions) {
      const key = JSON.stringify(dimensions)
      const existing = family.variants.get(key)
      if (existing) aggregate = existing
      else if (family.variants.size < MAX_VARIANTS_PER_METRIC && this.aggregateSlots < MAX_AGGREGATES) {
        aggregate = emptyAggregate(category, name, unit, dimensions)
        family.variants.set(key, aggregate)
        this.aggregateSlots += 1
      } else {
        this.foldedObservations += 1
      }
    }
    if (!aggregate.count) aggregate.startedAt = this.now()
    aggregate.samples[aggregate.count % MAX_SAMPLES_PER_AGGREGATE] = value
    aggregate.count += 1
    aggregate.total += value
    aggregate.min = Math.min(aggregate.min, value)
    aggregate.max = Math.max(aggregate.max, value)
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
    if (!this.enabled) return
    const now = this.now()
    if (now >= this.nextAlertSweepAt) {
      for (const [key, at] of this.lastAlertAt) if (now - at >= ALERT_RATE_LIMIT_MS) this.lastAlertAt.delete(key)
      this.nextAlertSweepAt = now + ALERT_RATE_LIMIT_MS
    }
    const candidate = JSON.stringify([name, context?.operation, context?.profiler_id, context?.metric, context?.entry_name])
    const key = this.lastAlertAt.size < MAX_ALERT_KEYS - 1 || this.lastAlertAt.has(candidate) ? candidate : "overflow"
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
    const now = this.now()
    for (const { base, variants } of this.families.values()) {
      if (base.count) this.recordAggregate(base, now)
      for (const aggregate of variants.values()) this.recordAggregate(aggregate, now)
    }
    this.families.clear()
    this.aggregateSlots = 0
    if ((this.foldedObservations || this.unattributedObservations) && now >= this.nextCardinalityReportAt) {
      this.record("monitor", "aggregation.limited", {
        severity: "warning", unit: "count", value: this.foldedObservations + this.unattributedObservations,
        context: { folded: this.foldedObservations, unattributed: this.unattributedObservations },
      })
      this.foldedObservations = this.unattributedObservations = 0
      this.nextCardinalityReportAt = now + ALERT_RATE_LIMIT_MS
    }
  }

  private recordAggregate(aggregate: Aggregate, now: number): void {
    const samples = aggregate.samples.sort((a, b) => a - b)
    const stats: PerformanceStats = {
      window_ms: finiteRound(now - aggregate.startedAt), count: aggregate.count, total: finiteRound(aggregate.total),
      min: finiteRound(aggregate.min), max: finiteRound(aggregate.max), mean: finiteRound(aggregate.total / aggregate.count),
      p50: finiteRound(samples[Math.ceil(samples.length * 0.5) - 1]),
      p95: finiteRound(samples[Math.ceil(samples.length * 0.95) - 1]),
      sample_count: samples.length, unit: aggregate.unit,
    }
    this.record(aggregate.category, aggregate.name, { context: aggregate.context, stats })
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
        aggregate_groups: Array.from(this.families.values()).reduce((n, f) => n + f.variants.size + Number(f.base.count > 0), 0),
        gauge_providers: this.gaugeProviders.size,
      },
    })
  }

  snapshot(): PerformanceRecord[] {
    const length = this.snapshotRecords.length
    const oldest = length === MAX_SNAPSHOT_RECORDS ? this.snapshotWriteIndex : 0
    return Array.from({ length }, (_, i) => ({ ...this.snapshotRecords[(oldest + i) % length] }))
  }

  flush(): Promise<void> {
    this.flushAggregates()
    return this.flushPending()
  }

  private flushPending(): Promise<void> {
    if (this.flushing) return this.flushing
    if (this.flushTimer) clearTimeout(this.flushTimer)
    this.flushTimer = null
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
    const delay = Math.max(this.flushIntervalMs, this.sinkBackoffUntil - this.now())
    this.flushTimer = setTimeout(() => { void this.flushPending() }, delay)
  }
}

export const performanceMonitor = new PerformanceMonitor({ enabled: false })

export function performanceErrorContext(error: unknown): PerformanceContext {
  if (error instanceof Error) {
    return { error_name: error.name, error_message: error.message, error_stack: error.stack?.slice(0, 4_000) }
  }
  return { error_name: "UnknownError", error_message: typeof error === "string" ? error : JSON.stringify(error)?.slice(0, 500) }
}
