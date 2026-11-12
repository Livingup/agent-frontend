import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"
import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
let viteServer
let monitorModule

before(async () => {
  viteServer = await createServer({
    root: projectRoot, appType: "custom", logLevel: "silent", server: { middlewareMode: true },
  })
  monitorModule = await viteServer.ssrLoadModule("/src/shared/performance/performanceMonitor.ts")
})

after(async () => {
  await viteServer?.close()
})

function createHarness(options = {}) {
  let now = 0
  const writes = []
  const monitor = new monitorModule.PerformanceMonitor({
    now: () => now, timestamp: () => "2026-01-01T00:00:00.000Z", sessionId: "test-session",
    release: "test-release", mode: "test", sink: async (records) => { writes.push(...records); return { ok: true } },
    ...options,
  })
  return { monitor, writes, advance: (ms) => { now += ms } }
}

test("aggregates high-frequency measurements into bounded percentile records", async () => {
  const { monitor, writes } = createHarness()
  for (const value of [1, 2, 3, 100]) monitor.observe("span", "execution.reduce", value, { event_type: "llm.test" })
  await monitor.flush()
  const record = writes.find((item) => item.name === "execution.reduce")
  assert.equal(record.stats.count, 4)
  assert.equal(record.stats.total, 106)
  assert.equal(record.stats.mean, 26.5)
  assert.equal(record.stats.p95, 100)
  assert.equal(record.stats.sample_count, 4)
  assert.equal(record.context.event_type, "llm.test")
})

test("measureSync preserves return/error semantics and emits rate-limited slow alerts", () => {
  const { monitor, advance } = createHarness()
  advance(10)
  const result = monitor.measureSync("slow.operation", undefined, () => {
    advance(75)
    return "ok"
  })
  assert.equal(result, "ok")
  assert.throws(() => monitor.measureSync("slow.operation", undefined, () => {
    advance(1)
    throw new Error("expected")
  }), /expected/)
  monitor.flushAggregates()
  const snapshot = monitor.snapshot()
  const aggregated = snapshot.filter((item) => item.name === "slow.operation")
  assert.equal(aggregated.length, 1)
  assert.equal(aggregated[0].stats.count, 2)
  assert.equal(snapshot.filter((item) => item.name === "slow_sync_operation").length, 1)
})

test("queue overflow is bounded and the next successful flush records the drop", async () => {
  const { monitor, writes } = createHarness({ maxPendingRecords: 2 })
  monitor.record("stream", "one")
  monitor.record("stream", "two")
  monitor.record("stream", "three")
  await monitor.flush()
  assert.equal(monitor.snapshot().length, 3)
  assert.equal(writes.length, 3)
  assert.equal(writes[0].name, "records.dropped")
  assert.equal(writes[0].value, 1)
})

test("failed in-flight batches retain unreported drops and prioritize errors on requeue", async () => {
  let rejectFirst
  let calls = 0
  const attempts = []
  const delivered = []
  const { monitor, advance } = createHarness({
    maxPendingRecords: 2, batchSize: 2,
    sink: async (records) => {
      attempts.push(records)
      calls += 1
      if (calls === 1) return new Promise((_, reject) => { rejectFirst = reject })
      delivered.push(...records)
      return { ok: true }
    },
  })
  monitor.record("network", "important.failed", { severity: "error" })
  monitor.record("stream", "obsolete")
  monitor.record("stream", "replacement")
  const pending = monitor.flush()
  monitor.record("stream", "during.one")
  monitor.record("stream", "during.two")
  rejectFirst(new Error("bridge unavailable"))
  await pending
  assert.ok(monitor.pendingRecords.length <= 2)
  assert.equal(monitor.totalDroppedRecords, 3)
  assert.equal(monitor.droppedRecords, 3)
  assert.equal(monitor.inFlightRecords, 0)
  await monitor.flush()
  assert.equal(calls, 1, "failure backoff must prevent immediate retry")
  advance(10_000)
  await monitor.flush()
  assert.equal(delivered.find((record) => record.name === "records.dropped").value, 3)
  assert.ok(delivered.some((record) => record.name === "important.failed"))
  assert.ok(delivered.some((record) => record.name === "during.two"))
  assert.ok(attempts.every((records) => records.length <= 2))
  assert.equal(monitor.droppedRecords, 0)
  assert.equal(monitor.totalDroppedRecords, 3)
  assert.equal(monitor.sinkFailures, 1)
})

test("single-record batches can report drops without losing the pending record", async () => {
  const { monitor, writes } = createHarness({ maxPendingRecords: 1, batchSize: 1 })
  monitor.record("stream", "old")
  monitor.record("stream", "new")
  await monitor.flush()
  assert.deepEqual(writes.map((record) => record.name), ["records.dropped", "new"])
  assert.equal(writes[0].value, 1)
  assert.equal(monitor.pendingRecords.length, 0)
  assert.equal(monitor.droppedRecords, 0)
})

test("negative sink acknowledgement retries rather than acknowledging lost records", async () => {
  let accept = false
  const delivered = []
  const { monitor, advance } = createHarness({
    maxPendingRecords: 1,
    sink: async (records) => {
      if (!accept) return { ok: false, error: "unavailable" }
      delivered.push(...records)
      return { ok: true }
    },
  })
  monitor.record("stream", "old")
  monitor.record("stream", "new")
  await monitor.flush()
  assert.equal(monitor.droppedRecords, 1)
  assert.equal(monitor.pendingRecords.length, 1)
  accept = true
  advance(10_000)
  await monitor.flush()
  assert.equal(delivered[0].name, "records.dropped")
  assert.equal(delivered[0].value, 1)
  assert.equal(delivered[1].name, "new")
})

test("successful drop reports do not acknowledge new loss that occurred in flight", async () => {
  let finishFirst
  let calls = 0
  const delivered = []
  const { monitor } = createHarness({
    maxPendingRecords: 1, batchSize: 2,
    sink: async (records) => {
      calls += 1
      if (calls === 1) await new Promise((resolve) => { finishFirst = resolve })
      delivered.push(...records)
      return { ok: true }
    },
  })
  monitor.record("stream", "old")
  monitor.record("stream", "first")
  const pending = monitor.flush()
  assert.equal(monitor.inFlightRecords, 2)
  monitor.record("stream", "second")
  monitor.record("stream", "third")
  finishFirst()
  await pending
  assert.deepEqual(delivered.filter((record) => record.name === "records.dropped").map((record) => record.value), [1, 1])
  assert.equal(monitor.totalDroppedRecords, 2)
  assert.equal(monitor.droppedRecords, 0)
  monitor.sampleGauges()
  const snapshot = monitor.snapshot().findLast((record) => record.name === "queue.snapshot")
  assert.equal(snapshot.context.total_dropped_records, 2)
  assert.equal(snapshot.context.in_flight_records, 0)
})

test("invalid or oversized capacity options cannot create an unbounded or zero-sized drain", async () => {
  for (const value of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 10_000]) {
    const { monitor, writes } = createHarness({ maxPendingRecords: value, batchSize: value })
    assert.equal(monitor.maxPendingRecords, 2_000)
    assert.equal(monitor.batchSize, 100)
    monitor.record("stream", "one")
    await monitor.flush()
    assert.equal(writes.length, 1)
  }
})

test("gauge providers are sampled, scoped and removable", () => {
  const { monitor } = createHarness()
  const unregister = monitor.registerGaugeProvider("chat", () => [{
    name: "chat.scene.messages", value: 1200, context: { scene_id: "scene-1" },
  }])
  monitor.sampleGauges()
  assert.equal(monitor.snapshot().find((item) => item.name === "chat.scene.messages").value, 1200)
  unregister()
  const count = monitor.snapshot().length
  monitor.sampleGauges()
  assert.equal(monitor.snapshot().length, count + 1)
})

test("disabled monitor bypasses measurement and keeps business return semantics", async () => {
  const { monitor, writes } = createHarness({ enabled: false })
  const result = monitor.measureSync("disabled.operation", undefined, () => "business-result")
  assert.equal(result, "business-result")
  monitor.observe("span", "disabled.operation", 100)
  monitor.record("error", "disabled.error")
  await monitor.flush()
  assert.equal(writes.length, 0)
  assert.equal(monitor.snapshot().length, 0)
})
