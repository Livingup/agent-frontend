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

export function createPerformanceLogWriter({ filePath, rotateLogIfNeeded, onError = () => undefined }) {
  let queue = []
  let flushTimer = null
  let flushing = null
  let droppedRecords = 0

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
    for (const item of records.slice(0, PERFORMANCE_LOG_BATCH_SIZE)) {
      if (!item || typeof item !== "object" || Array.isArray(item)) continue
      if (queue.length >= PERFORMANCE_LOG_QUEUE_MAX_RECORDS) {
        const disposableIndex = queue.findIndex((record) => record.category !== "error" && record.category !== "alert")
        queue.splice(disposableIndex >= 0 ? disposableIndex : 0, 1)
        droppedRecords += 1
      }
      queue.push(sanitizeValue(item))
    }
    if (queue.length >= PERFORMANCE_LOG_BATCH_SIZE) void flush()
    else scheduleFlush()
    return { ok: true, queued: queue.length }
  }

  async function drain() {
    if (droppedRecords > 0) {
      queue.unshift({
        schema_version: 1, timestamp: new Date().toISOString(), source: "electron-main",
        category: "monitor", name: "performance_log.records_dropped", value: droppedRecords, unit: "count",
      })
      droppedRecords = 0
    }
    while (queue.length > 0) {
      const batch = queue.splice(0, PERFORMANCE_LOG_BATCH_SIZE)
      try {
        await fs.mkdir(path.dirname(filePath), { recursive: true })
        await rotateLogIfNeeded(filePath)
        await fs.appendFile(filePath, `${batch.map((record) => JSON.stringify(record)).join("\n")}\n`, "utf8")
      } catch (error) {
        queue.unshift(...batch)
        onError(error)
        return
      }
    }
  }

  function flush() {
    if (flushTimer) clearTimeout(flushTimer)
    flushTimer = null
    if (flushing) return flushing
    flushing = drain().finally(() => {
      flushing = null
      if (queue.length > 0) scheduleFlush()
    })
    return flushing
  }

  return {
    append,
    flush,
    pendingCount: () => queue.length,
  }
}

export function createElectronMainPerformanceRecorder({ writer, app, BrowserWindow }) {
  const sessionId = `electron-main-${Date.now().toString(36)}-${process.pid}`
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

  function sample() {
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

  return {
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
