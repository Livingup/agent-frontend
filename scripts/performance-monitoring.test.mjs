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
