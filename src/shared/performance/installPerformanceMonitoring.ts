import { onCLS, onFCP, onINP, onLCP, onTTFB, type Metric } from "web-vitals"

import { subscribeRendererNetworkEvents, type RendererNetworkEvent } from "@/shared/network/networkTrace"
import { performanceErrorContext, performanceMonitor, type PerformanceRecord } from "@/shared/performance/performanceMonitor"

type PerformanceMemory = {
  usedJSHeapSize: number
  totalJSHeapSize: number
  jsHeapSizeLimit: number
}

type PerformanceWindow = Window & {
  __spreadPerformanceMonitoringInstalled?: boolean
  spreadPerformance?: {
    snapshot: () => PerformanceRecord[]
    flush: () => Promise<void>
    download: () => void
  }
}

function recordWebVital(metric: Metric): void {
  performanceMonitor.record("web_vital", metric.name.toLowerCase(), {
    value: metric.value,
    unit: metric.name === "CLS" ? "ratio" : "ms",
    context: {
      metric_id: metric.id,
      rating: metric.rating,
      delta: metric.delta,
      navigation_type: metric.navigationType,
    },
  })
  if (metric.rating === "poor") {
    performanceMonitor.alert("poor_web_vital", { metric: metric.name, rating: metric.rating }, metric.value, "warning", metric.name === "CLS" ? "ratio" : "ms")
  }
}

function recordNetworkEvent(record: RendererNetworkEvent): void {
  const context = {
    event_type: record.type,
    operation: record.operation,
    method: record.method,
    path: record.path,
    status: record.status,
    request_type: record.request_type,
    ready_state: record.ready_state,
  }
  const aggregateContext = { ...context, path: undefined }
  if (record.duration_ms !== undefined) {
    performanceMonitor.observe("network", "network.duration", record.duration_ms, aggregateContext)
  } else {
    performanceMonitor.increment("network.events", aggregateContext, 1, "network")
  }
  if (record.error_type || (record.duration_ms !== undefined && record.duration_ms >= 1_000)) {
    performanceMonitor.record("network", record.error_type ? "network.failed" : "network.slow", {
      duration_ms: record.duration_ms,
      severity: record.error_type ? "error" : "warning",
      trace_id: record.trace_id,
      context: {
        ...context,
        error_type: record.error_type,
        error_message: record.error_message,
        timeout_ms: record.timeout_ms,
        reconnect_delay_ms: record.reconnect_delay_ms,
        after_seq: record.after_seq,
        message_count: record.message_count,
      },
    })
  }
}

function observePerformanceEntryTypes(): () => void {
  if (typeof PerformanceObserver === "undefined") return () => undefined
  const observers: PerformanceObserver[] = []
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        performanceMonitor.observe("long_task", "longtask.duration", entry.duration, { entry_name: entry.name })
        if (entry.duration >= 200) {
          performanceMonitor.alert("severe_long_task", { entry_name: entry.name, start_time: entry.startTime }, entry.duration, "error")
        }
      }
    })
    observer.observe({ type: "longtask", buffered: true })
    observers.push(observer)
  } catch {
    // Unsupported entry types are ignored; web-vitals and explicit spans still provide coverage.
  }
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const eventEntry = entry as PerformanceEventTiming
        if (eventEntry.duration < 40) continue
        performanceMonitor.observe("interaction", "event.duration", eventEntry.duration, { event_name: eventEntry.name })
      }
    })
    observer.observe({ type: "event", durationThreshold: 40 } as PerformanceObserverInit)
    observers.push(observer)
  } catch {
    // Event Timing is Chromium/Electron dependent.
  }
  try {
    const observer = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        const resource = entry as PerformanceResourceTiming
        performanceMonitor.observe("network", "resource.duration", resource.duration, { initiator_type: resource.initiatorType })
      }
    })
    observer.observe({ type: "resource", buffered: true })
    observers.push(observer)
  } catch {
    // Resource timing is optional.
  }
  return () => {
    for (const observer of observers) observer.disconnect()
  }
}

function installErrorAndLifecycleListeners(): () => void {
  const onError = (event: ErrorEvent) => {
    performanceMonitor.record("error", "window.error", {
      severity: "error",
      context: { ...performanceErrorContext(event.error ?? event.message), source: event.filename, line: event.lineno, column: event.colno },
    })
  }
  const onUnhandledRejection = (event: PromiseRejectionEvent) => {
    performanceMonitor.record("error", "window.unhandled_rejection", {
      severity: "error",
      context: performanceErrorContext(event.reason),
    })
  }
  const onVisibilityChange = () => {
    performanceMonitor.record("session", "visibility.changed", {
      context: { visibility: document.visibilityState, focused: document.hasFocus() },
    })
  }
  const onPageHide = () => {
    performanceMonitor.record("session", "page.hidden")
    void performanceMonitor.flush()
  }
  window.addEventListener("error", onError)
  window.addEventListener("unhandledrejection", onUnhandledRejection)
  document.addEventListener("visibilitychange", onVisibilityChange)
  window.addEventListener("pagehide", onPageHide)
  return () => {
    window.removeEventListener("error", onError)
    window.removeEventListener("unhandledrejection", onUnhandledRejection)
    document.removeEventListener("visibilitychange", onVisibilityChange)
    window.removeEventListener("pagehide", onPageHide)
  }
}

function startFrameSampling(): () => void {
  let animationFrameId: number | null = null
  const sample = () => {
    if (document.visibilityState !== "visible") return
    const startedAt = performance.now()
    let previousFrameAt: number | null = null
    const frame = (now: number) => {
      if (previousFrameAt !== null) {
        performanceMonitor.observe("render", "frames.interval", now - previousFrameAt, undefined)
      }
      previousFrameAt = now
      if (now - startedAt < 2_000) {
        animationFrameId = requestAnimationFrame(frame)
      } else {
        animationFrameId = null
      }
    }
    animationFrameId = requestAnimationFrame(frame)
  }
  const timer = setInterval(sample, 30_000)
  return () => {
    clearInterval(timer)
    if (animationFrameId !== null) cancelAnimationFrame(animationFrameId)
  }
}

function downloadSnapshot(): void {
  const content = performanceMonitor.snapshot().map((record) => JSON.stringify(record)).join("\n")
  const url = URL.createObjectURL(new Blob([content], { type: "application/x-ndjson" }))
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = `frontend-performance-${performanceMonitor.sessionId}.jsonl`
  anchor.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

export function installPerformanceMonitoring(): void {
  const performanceWindow = window as PerformanceWindow
  if (performanceWindow.__spreadPerformanceMonitoringInstalled) return
  performanceWindow.__spreadPerformanceMonitoringInstalled = true
  performanceMonitor.start()
  onLCP(recordWebVital, { reportAllChanges: true })
  onCLS(recordWebVital, { reportAllChanges: true })
  onINP(recordWebVital, { reportAllChanges: true })
  onFCP(recordWebVital)
  onTTFB(recordWebVital)
  const disconnectObservers = observePerformanceEntryTypes()
  const removeListeners = installErrorAndLifecycleListeners()
  const unsubscribeNetwork = subscribeRendererNetworkEvents(recordNetworkEvent)
  const stopFrameSampling = startFrameSampling()
  const memoryTimer = setInterval(() => {
    const memory = (performance as Performance & { memory?: PerformanceMemory }).memory
    if (!memory) return
    performanceMonitor.record("memory", "renderer.js_heap", {
      value: memory.usedJSHeapSize,
      unit: "bytes",
      context: {
        used_bytes: memory.usedJSHeapSize,
        total_bytes: memory.totalJSHeapSize,
        limit_bytes: memory.jsHeapSizeLimit,
        usage_ratio: memory.jsHeapSizeLimit > 0 ? memory.usedJSHeapSize / memory.jsHeapSizeLimit : 0,
        visibility: document.visibilityState,
      },
    })
  }, 15_000)
  performanceWindow.spreadPerformance = {
    snapshot: () => performanceMonitor.snapshot(),
    flush: () => performanceMonitor.flush(),
    download: downloadSnapshot,
  }
  window.addEventListener("beforeunload", () => {
    clearInterval(memoryTimer)
    stopFrameSampling()
    disconnectObservers()
    removeListeners()
    unsubscribeNetwork()
    void performanceMonitor.stop()
  }, { once: true })
}
