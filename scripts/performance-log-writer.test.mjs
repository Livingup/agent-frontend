import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"

import { createElectronMainPerformanceRecorder, createPerformanceLogWriter } from "../electron/performanceLog.mjs"

test("performance writer persists independent sanitized JSONL records", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "spread-performance-test-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const filePath = path.join(directory, "frontend-performance.jsonl")
  const writer = createPerformanceLogWriter({ filePath, rotateLogIfNeeded: async () => undefined })
  writer.append([{
    schema_version: 1, category: "span", name: "execution.reduce", value: 4,
    context: { access_token: "secret", message: "safe" },
  }])
  await writer.flush()
  const lines = (await readFile(filePath, "utf8")).trim().split("\n").map(JSON.parse)
  assert.equal(lines.length, 1)
  assert.equal(lines[0].context.access_token, "<redacted>")
  assert.equal(lines[0].context.message, "safe")
  assert.equal(writer.pendingCount(), 0)
})

test("electron main recorder captures main and per-process memory/cpu metrics", async () => {
  const writes = []
  const writer = { append: (records) => writes.push(...records), flush: async () => undefined }
  const app = {
    getVersion: () => "1.2.3", isPackaged: false,
    getAppMetrics: () => [{
      pid: 42, type: "renderer", memory: { workingSetSize: 128, peakWorkingSetSize: 256 },
      cpu: { percentCPUUsage: 7.5 },
    }],
  }
  const recorder = createElectronMainPerformanceRecorder({
    writer, app, BrowserWindow: { getAllWindows: () => [{}] },
  })
  recorder.start()
  await recorder.stop()
  assert.ok(writes.some((record) => record.name === "electron.main.rss"))
  const rendererMemory = writes.find((record) => record.name === "electron.process.working_set")
  assert.equal(rendererMemory.value, 128 * 1024)
  assert.equal(rendererMemory.context.process_type, "renderer")
  assert.equal(writes.find((record) => record.name === "electron.process.cpu").value, 7.5)
})

function networkRecorder() {
  const writes = []
  const recorder = createElectronMainPerformanceRecorder({
    writer: { append: (records) => writes.push(...records), flush: async () => undefined },
    app: { getVersion: () => "1.2.3", isPackaged: true },
    BrowserWindow: { getAllWindows: () => [] },
  })
  return { writes, recorder }
}

test("successful slow REST stays successful and carries the main-process envelope", () => {
  const { writes, recorder } = networkRecorder()
  recorder.recordNetworkEvent({
    type: "proxy.rest.error_slow", request_type: "rest", status: 201,
    duration_ms: 4_605, trace_id: "trace-slow-success",
  })
  assert.equal(writes.length, 1)
  const record = writes[0]
  assert.equal(record.name, "electron.proxy.slow")
  assert.equal(record.context.outcome, "success")
  assert.equal(record.context.phase, "response.complete")
  assert.equal(record.trace_id, "trace-slow-success")
  assert.equal(record.release, "1.2.3")
  assert.equal(record.mode, "production")
  assert.ok(record.session_id.startsWith("electron-main-"))
  assert.equal(typeof record.monotonic_ms, "number")
})

test("normal SSE lifetime is retained without a slow-request alarm", () => {
  const { writes, recorder } = networkRecorder()
  recorder.recordNetworkEvent({
    type: "proxy.sse.close", request_type: "sse", status: 200,
    duration_ms: 60_000, close_reason: "renderer_cancel",
  })
  assert.equal(writes.length, 1)
  assert.equal(writes[0].name, "electron.proxy.sse.closed")
  assert.equal(writes[0].severity, "info")
  assert.equal(writes[0].context.phase, "sse.lifetime")
})

test("SSE handshake latency uses its own threshold and event name", () => {
  const { writes, recorder } = networkRecorder()
  recorder.recordNetworkEvent({ type: "proxy.sse.open", request_type: "sse", status: 200, duration_ms: 1_500 })
  recorder.recordNetworkEvent({ type: "proxy.sse.open", request_type: "sse", status: 200, duration_ms: 3_000 })
  assert.equal(writes[0].name, "electron.proxy.sse.opened")
  assert.equal(writes[0].severity, "info")
  assert.equal(writes[1].name, "electron.proxy.sse.open_slow")
  assert.equal(writes[1].severity, "warning")
  assert.equal(writes[1].context.phase, "sse.handshake")
})

test("HTTP failures, transport errors and response headers have distinct semantics", () => {
  const { writes, recorder } = networkRecorder()
  recorder.recordNetworkEvent({ type: "proxy.rest.complete", request_type: "rest", status: 422, duration_ms: 12 })
  recorder.recordNetworkEvent({ type: "proxy.request.timeout", request_type: "rest", error_type: "TimeoutError", duration_ms: 5_000 })
  recorder.recordNetworkEvent({ type: "proxy.response.headers", request_type: "rest", status: 200, duration_ms: 1_500 })
  assert.equal(writes[0].name, "electron.proxy.failed")
  assert.equal(writes[0].context.outcome, "error")
  assert.equal(writes[1].context.outcome, "error")
  assert.equal(writes[2].name, "electron.proxy.headers.slow")
  assert.equal(writes[2].context.phase, "response.headers")
})

test("fast REST and nonterminal timings do not create slow-request alarms", () => {
  const { writes, recorder } = networkRecorder()
  for (const event of [
    { type: "proxy.rest.complete", request_type: "rest", status: 200, duration_ms: 12 },
    { type: "proxy.rest.complete", request_type: "rest", status: 200, duration_ms: Infinity },
    { type: "proxy.request.start", request_type: "rest", duration_ms: 5_000 },
    { type: "proxy.rest.upstream_destroy", request_type: "rest", duration_ms: 5_000 },
  ]) recorder.recordNetworkEvent(event)
  assert.equal(writes.length, 0)
})

test("failed in-flight batches stay bounded and recover with accurate writer health", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "spread-writer-retry-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const filePath = path.join(directory, "frontend-performance.jsonl")
  let rejectFirst
  let entered
  const firstAttempt = new Promise((_, reject) => { rejectFirst = reject })
  const started = new Promise((resolve) => { entered = resolve })
  let attempts = 0
  let errorCallbacks = 0
  const writer = createPerformanceLogWriter({
    filePath,
    app: { getVersion: () => "9.8.7", isPackaged: true },
    rotateLogIfNeeded: async () => {
      attempts += 1
      if (attempts === 1) { entered(); await firstAttempt }
    },
    onError: () => { errorCallbacks += 1; throw new Error("diagnostic callback failure") },
  })
  writer.append(Array.from({ length: 100 }, (_, i) => ({
    category: i === 0 ? "error" : "span", name: i === 0 ? "keep-important-error" : "initial",
  })))
  await started
  for (let batch = 0; batch < 22; batch += 1) {
    writer.append(Array.from({ length: 100 }, () => ({ category: "span", name: "incoming" })))
  }
  const failedFlush = writer.flush()
  rejectFirst(new Error("simulated disk failure"))
  await failedFlush
  const failed = writer.snapshot()
  assert.equal(failed.pending_records, 2_000)
  assert.equal(failed.in_flight_records, 0)
  assert.equal(failed.dropped_records, 300)
  assert.equal(failed.write_failures, 1)
  assert.equal(failed.consecutive_failures, 1)
  assert.equal(errorCallbacks, 1)
  await writer.flush()
  const recovered = writer.snapshot()
  assert.equal(recovered.pending_records, 0)
  assert.equal(recovered.unreported_dropped_records, 0)
  assert.equal(recovered.consecutive_failures, 0)
  assert.equal(recovered.write_failures, 1)
  assert.ok(recovered.last_success_at)
  const records = (await readFile(filePath, "utf8")).trim().split("\n").map(JSON.parse)
  assert.ok(records.some((record) => record.name === "keep-important-error"))
  const dropped = records.filter((record) => record.name === "performance_log.records_dropped")
  assert.equal(dropped.reduce((sum, record) => sum + record.value, 0), 300)
  assert.equal(dropped[0].release, "9.8.7")
  assert.equal(dropped[0].mode, "production")
  assert.equal(dropped[0].session_id, writer.sessionId)
  assert.equal(typeof dropped[0].monotonic_ms, "number")
})

test("writer health is sampled on the existing main-process metrics timer", async () => {
  const writes = []
  const health = { pending_records: 17, write_failures: 2, dropped_records: 3 }
  const recorder = createElectronMainPerformanceRecorder({
    writer: {
      sessionId: "electron-main-test-session",
      append: (records) => writes.push(...records), flush: async () => undefined, snapshot: () => health,
    },
    app: { getVersion: () => "1.2.3", isPackaged: true, getAppMetrics: () => [] },
    BrowserWindow: { getAllWindows: () => [] },
  })
  recorder.start()
  await recorder.stop()
  const record = writes.find((item) => item.name === "electron.performance_writer.health")
  assert.equal(record.value, 17)
  assert.deepEqual(record.context, health)
  assert.equal(record.session_id, "electron-main-test-session")
})

test("electron main recorder writes sanitized low-cardinality lasp_desktop.command span metrics", () => {
  const { writes, recorder } = networkRecorder()
  recorder.recordLaspDesktopMetric({
    name: "lasp_desktop.command",
    action: "session.reset",
    outcome: "ok",
    total_ms: 42.5,
    lock_wait_ms: 5.2,
    prep_ms: 12.1,
    renderer_ms: 24.8,
  })
  recorder.recordLaspDesktopMetric({
    name: "lasp_desktop.command",
    action: "unlisted_secret_action",
    outcome: "weird_outcome",
    total_ms: 10,
    lock_wait_ms: 1,
    prep_ms: 2,
    renderer_ms: 3,
    workspace_path: "G:/should/not/appear",
    command_id: "cmd-secret",
  })
  assert.equal(writes.length, 2)
  assert.equal(writes[0].category, "span")
  assert.equal(writes[0].name, "lasp_desktop.command")
  assert.equal(writes[0].duration_ms, 42.5)
  assert.equal(writes[0].severity, "info")
  assert.deepEqual(writes[0].context, {
    action: "session.reset",
    outcome: "ok",
    lock_wait_ms: 5.2,
    prep_ms: 12.1,
    renderer_ms: 24.8,
  })
  assert.equal(writes[1].context.action, "other")
  assert.equal(writes[1].context.outcome, "error")
  assert.equal(writes[1].context.workspace_path, undefined)
  assert.equal(writes[1].context.command_id, undefined)
  assert.equal(writes[1].severity, "error")
})
