import fs from "node:fs/promises"
import path from "node:path"

const PERFORMANCE_LOG_BATCH_SIZE = 100
const PERFORMANCE_LOG_QUEUE_MAX_RECORDS = 2_000
const PERFORMANCE_LOG_FLUSH_INTERVAL_MS = 1_000
const PERFORMANCE_METRICS_INTERVAL_MS = 15_000

function sanitizeValue(value, depth = 0) {
  if (value === null || value === undefined) return value
  if (typeof value === "string") return value.length > 4_000 ? `${value.slice(0, 4_000)}…` : value
  if (typeof value === "number") return Number.isFinite(value) ? value : 0
  if (typeof value === "boolean") return value
  if (depth >= 5) return "<truncated>"
  if (Array.isArray(value)) return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1))
  if (typeof value !== "object") return String(value)
  const result = {}
  for (const [key, item] of Object.entries(value)) {
    if (/(?:authorization|cookie|api[_-]?key|access[_-]?token|refresh[_-]?token)/i.test(key)) {
      result[key] = "<redacted>"
    } else {
      result[key] = sanitizeValue(item, depth + 1)
    }
  }
  return result
}

export function createPerformanceLogWriter({ filePath, rotateLogIfNeeded, onError = () => undefined, app }) {
  const sessionId = `electron-main-${Date.now().toString(36)}-${process.pid}`
  let queue = []
  let flushTimer = null
  let flushing = null
  let droppedRecords = 0
  let droppedTotal = 0
  let writeFailures = 0
  let consecutiveFailures = 0
  let writtenRecords = 0
  let inFlightRecords = 0
  let directoryReady = false
  let lastSuccessAt = null
  let lastFailureAt = null
  let lastFailureType = null
  let lastFlushDurationMs = 0
  let lastErrorNotificationMs = -Infinity

  function trimQueue() {
    while (queue.length > PERFORMANCE_LOG_QUEUE_MAX_RECORDS) {
      const disposableIndex = queue.findIndex((record) => record.category !== "error" && record.category !== "alert" && record.severity !== "error")
      queue.splice(disposableIndex >= 0 ? disposableIndex : 0, 1)
      droppedRecords += 1
      droppedTotal += 1
    }
  }

  function droppedRecord(value) {
    return {
      schema_version: 1, timestamp: new Date().toISOString(), monotonic_ms: performance.now(),
      source: "electron-main", session_id: sessionId, release: app?.getVersion() ?? "unknown",
      mode: app?.isPackaged ? "production" : "development",
      category: "monitor", name: "performance_log.records_dropped", value, unit: "count",
      context: { dropped_total: droppedTotal, queue_limit: PERFORMANCE_LOG_QUEUE_MAX_RECORDS },
    }
  }

  function scheduleFlush() {
    if (flushTimer || flushing) return
    flushTimer = setTimeout(() => {
      flushTimer = null
      void flush()
    }, PERFORMANCE_LOG_FLUSH_INTERVAL_MS)
    flushTimer.unref?.()
  }

  function append(records) {
    if (!Array.isArray(records)) return { ok: false, error: "records must be array" }
    const excess = Math.max(0, records.length - PERFORMANCE_LOG_BATCH_SIZE)
    droppedRecords += excess
    droppedTotal += excess
    for (const item of records.slice(0, PERFORMANCE_LOG_BATCH_SIZE)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue
      queue.push(sanitizeValue(item))
      trimQueue()
    }
    if (queue.length >= PERFORMANCE_LOG_BATCH_SIZE) void flush()
    else scheduleFlush()
    return { ok: true, queued: queue.length }
  }

  async function drain() {
    while (queue.length > 0 || droppedRecords > 0) {
      const droppedAtStart = droppedRecords
      const records = queue.splice(0, PERFORMANCE_LOG_BATCH_SIZE - (droppedAtStart > 0 ? 1 : 0))
      const batch = droppedAtStart > 0 ? [droppedRecord(droppedAtStart), ...records] : records
      inFlightRecords = batch.length
      const startedAt = performance.now()
      try {
        if (!directoryReady) {
          await fs.mkdir(path.dirname(filePath), { recursive: true })
          directoryReady = true
        }
        await rotateLogIfNeeded(filePath)
        await fs.appendFile(filePath, `${batch.map((record) => JSON.stringify(record)).join("\n")}\n`, "utf8")
        droppedRecords -= droppedAtStart
        writtenRecords += batch.length
        consecutiveFailures = 0
        lastSuccessAt = new Date().toISOString()
      } catch (error) {
        queue.unshift(...records)
        trimQueue()
        directoryReady = false
        writeFailures += 1
        consecutiveFailures += 1
        lastFailureAt = new Date().toISOString()
        lastFailureType = error?.name ?? "Error"
        if (performance.now() - lastErrorNotificationMs >= 60_000) {
          lastErrorNotificationMs = performance.now()
          try { onError(error) } catch { /* Diagnostic callbacks must not fail business IPC. */ }
        }
        return
      } finally {
        inFlightRecords = 0
        lastFlushDurationMs = performance.now() - startedAt
      }
    }
  }

  function flush() {
    if (flushTimer) clearTimeout(flushTimer)
    flushTimer = null
    if (flushing) return flushing
    flushing = drain().finally(() => {
      flushing = null
      if (queue.length > 0 || droppedRecords > 0) scheduleFlush()
    })
    return flushing
  }

  return {
    sessionId,
    append,
    flush,
    pendingCount: () => queue.length,
    snapshot: () => ({
      pending_records: queue.length, in_flight_records: inFlightRecords,
      queue_limit: PERFORMANCE_LOG_QUEUE_MAX_RECORDS, batch_limit: PERFORMANCE_LOG_BATCH_SIZE,
      dropped_records: droppedTotal, unreported_dropped_records: droppedRecords,
      write_failures: writeFailures, consecutive_failures: consecutiveFailures, written_records: writtenRecords,
      last_success_at: lastSuccessAt, last_failure_at: lastFailureAt, last_failure_type: lastFailureType,
      last_flush_duration_ms: lastFlushDurationMs, flushing: flushing !== null,
    }),
  }
}

export function createElectronMainPerformanceRecorder({ writer, app, BrowserWindow }) {
  const sessionId = writer.sessionId ?? `electron-main-${Date.now().toString(36)}-${process.pid}`
  let timer = null

  function baseRecord(category, name, value, unit, context) {
    return {
      schema_version: 1,
      timestamp: new Date().toISOString(),
      monotonic_ms: Math.round(performance.now() * 1000) / 1000,
      session_id: sessionId,
      source: "electron-main",
      release: app.getVersion(),
      mode: app.isPackaged ? "production" : "development",
      category,
      name,
      value,
      unit,
      context,
    }
  }

  function recordNetworkEvent(event) {
    if (!event || typeof event !== "object" || Array.isArray(event)) return
    const type = String(event.type || "")
    const durationMs = Number.isFinite(event.duration_ms) && event.duration_ms >= 0 ? event.duration_ms : undefined
    const status = Number.isFinite(event.status) ? event.status : undefined
    const isSse = event.request_type === "sse" || type.startsWith("proxy.sse.")
    const isSseOpen = type === "proxy.sse.open"
    const isSseClose = type === "proxy.sse.close"
    const isHeaders = type === "proxy.response.headers"
    const isRestComplete = ["proxy.rest.complete", "proxy.rest.slow", "proxy.rest.error_slow"].includes(type)
    // A severity label such as error_slow is not a failed response.
    const isError = Boolean(event.error_type) || /(?:^|[._])(?:error|failed|timeout)$/.test(type) || (status !== undefined && status >= 400)
    const isSlow = durationMs !== undefined && (
      isSseOpen ? durationMs >= 3_000 : !isSse && (isHeaders || isRestComplete) && durationMs >= 1_000
    )
    if (!isError && !isSlow && !isSseOpen && !isSseClose) return
    const phase = isSseOpen ? "sse.handshake" : isSseClose ? "sse.lifetime"
      : isHeaders ? "response.headers" : isRestComplete ? "response.complete"
        : type.endsWith(".upstream_destroy") ? "upstream.destroy" : "request.failure"
    const name = isSse
      ? isError ? "electron.proxy.sse.failed" : isSlow ? "electron.proxy.sse.open_slow"
        : isSseOpen ? "electron.proxy.sse.opened" : "electron.proxy.sse.closed"
      : isHeaders ? isError ? "electron.proxy.headers.failed" : "electron.proxy.headers.slow"
        : isError ? "electron.proxy.failed" : "electron.proxy.slow"
    const context = { ...sanitizeValue(event), phase, outcome: isError ? "error" : "success" }
    writer.append([{
      ...baseRecord("network", name, durationMs ?? (status ?? 1), durationMs !== undefined ? "ms" : "count", context),
      trace_id: event.trace_id,
      duration_ms: durationMs,
      severity: isError || (!isSse && isSlow && durationMs >= 3_000) ? "error" : isSlow ? "warning" : "info",
    }])
  }

  function sample() {
    if (typeof writer.snapshot === "function") {
      const health = writer.snapshot()
      writer.append([baseRecord("monitor", "electron.performance_writer.health", health.pending_records, "count", health)])
    }
    const usage = process.memoryUsage()
    writer.append([baseRecord("memory", "electron.main.rss", usage.rss, "bytes", {
      rss_bytes: usage.rss, heap_used_bytes: usage.heapUsed, heap_total_bytes: usage.heapTotal,
      external_bytes: usage.external, array_buffers_bytes: usage.arrayBuffers,
      window_count: BrowserWindow.getAllWindows().length, pid: process.pid,
    })])
    for (const metric of app.getAppMetrics()) {
      const memory = metric.memory ?? {}
      const workingSetKb = memory.workingSetSize ?? metric.workingSetSize ?? 0
      writer.append([baseRecord("memory", "electron.process.working_set", workingSetKb * 1024, "bytes", {
        pid: metric.pid, process_type: metric.type, working_set_kb: workingSetKb,
        peak_working_set_kb: memory.peakWorkingSetSize, private_bytes_kb: memory.privateBytes,
      })])
      writer.append([baseRecord("gauge", "electron.process.cpu", metric.cpu?.percentCPUUsage ?? 0, "percent", {
        pid: metric.pid, process_type: metric.type,
      })])
    }
  }

  const SAFE_LASP_ACTIONS = new Set([
    "session.create", "session.send_message", "session.respond_interaction",
    "session.interrupt", "session.reset", "session.delete", "ensure_workspace",
  ])
  const SAFE_LASP_OUTCOMES = new Set(["ok", "timeout", "expired", "busy", "offline", "error"])

  function recordLaspDesktopMetric(metric) {
    if (!metric || typeof metric !== "object" || Array.isArray(metric)) return
    const action = SAFE_LASP_ACTIONS.has(metric.action) ? metric.action : "other"
    const outcome = SAFE_LASP_OUTCOMES.has(metric.outcome) ? metric.outcome : "error"
    const num = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v * 1000) / 1000 : 0)
    const totalMs = num(metric.total_ms)
    const severity = outcome === "ok"
      ? (totalMs >= 3_000 ? "warning" : "info")
      : (outcome === "timeout" || outcome === "expired" || outcome === "busy" ? "warning" : "error")
    writer.append([{
      ...baseRecord("span", "lasp_desktop.command", totalMs, "ms", {
        action,
        outcome,
        lock_wait_ms: num(metric.lock_wait_ms),
        prep_ms: num(metric.prep_ms),
        renderer_ms: num(metric.renderer_ms),
      }),
      duration_ms: totalMs,
      severity,
    }])
  }

  return {
    recordNetworkEvent,
    recordLaspDesktopMetric,
    start() {
      if (timer) return
      writer.append([baseRecord("session", "electron.main.monitoring_started", undefined, undefined, {
        pid: process.pid, window_count: BrowserWindow.getAllWindows().length,
      })])
      sample()
      timer = setInterval(sample, PERFORMANCE_METRICS_INTERVAL_MS)
      timer.unref?.()
    },
    async stop() {
      if (timer) clearInterval(timer)
      timer = null
      await writer.flush()
    },
  }
}
