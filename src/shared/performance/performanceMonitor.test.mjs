import { afterEach, expect, it, vi } from "vitest"
import { PerformanceMonitor } from "./performanceMonitor"

afterEach(() => vi.useRealTimers())

function harness(options = {}) {
  const records = []
  const sink = vi.fn(async (batch) => { records.push(...batch) })
  const monitor = new PerformanceMonitor({ now: () => Date.now(), sink, ...options })
  return { monitor, records, sink }
}

it("folds 1200 payload lengths and 120 scope identities without materializing records in observe", async () => {
  const { monitor, records, sink } = harness({ now: () => 0 })
  for (let i = 0; i < 1200; i++) {
    monitor.observe("span", "sse.json.parse", i, {
      event_type: "communication.message", data_bytes: i + 10, scene_id: `scene-${i % 120}`,
      agent_instance_id: `agent-${i % 120}`, projection_event_count: i, event_count: i + 1, after_seq: i,
    })
  }
  expect(monitor.snapshot()).toHaveLength(0)
  expect(sink).not.toHaveBeenCalled()
  await monitor.flush()
  expect(sink).toHaveBeenCalledTimes(1)
  expect(records).toHaveLength(1)
  expect(records[0].context).toEqual({ event_type: "communication.message" })
  expect(records[0].stats).toMatchObject({ count: 1200, min: 0, max: 1199, total: 719400,
    mean: 599.5, sample_count: 128, p50: 1135, p95: 1193 })
})

it("caps even approved dimensions and dynamic metric names without mixing units or pressure flushing", async () => {
  const { monitor, records, sink } = harness({ now: () => 0 })
  for (let i = 0; i < 800; i++) {
    monitor.observe("span", "dynamic", i, { event_type: `type-${i}` })
    monitor.observe("span", "dynamic", 2, { event_type: `type-${i}` }, "count")
  }
  for (let i = 0; i < 800; i++) monitor.increment(`unknown-${i}`)
  expect(monitor.snapshot()).toHaveLength(0)
  expect(sink).not.toHaveBeenCalled()
  await monitor.flush()
  const stats = records.filter((r) => r.stats)
  const warnings = records.filter((r) => r.name === "aggregation.limited")
  expect(stats.length).toBeLessThanOrEqual(500)
  expect(warnings).toHaveLength(1)
  expect(warnings[0].context.folded).toBeGreaterThan(0)
  expect(warnings[0].context.unattributed).toBeGreaterThan(0)
  expect(stats.reduce((sum, r) => sum + r.stats.count, 0) + warnings[0].context.unattributed).toBe(2400)
  for (const [unit, expectedTotal] of [["ms", 319600], ["count", 1600]]) {
    const variants = stats.filter((r) => r.name === "dynamic" && r.stats.unit === unit)
    expect(variants.length).toBeLessThanOrEqual(17)
    expect(variants.reduce((sum, r) => sum + r.stats.count, 0)).toBe(800)
    expect(variants.reduce((sum, r) => sum + r.stats.total, 0)).toBe(expectedTotal)
    expect(variants.find((r) => !r.context).stats.count).toBeGreaterThan(750)
  }
  for (let i = 0; i < 100; i++) monitor.increment("another", { event_type: `t${i}` })
  await monitor.flush()
  expect(records.filter((r) => r.name === "aggregation.limited")).toHaveLength(1)
})

it("drains raw records independently of the configured aggregate window and flushes the tail on stop", async () => {
  vi.useFakeTimers()
  const { monitor, records, sink } = harness({ aggregationIntervalMs: 750, flushIntervalMs: 100 })
  monitor.start()
  try {
    for (let i = 0; i < 7; i++) {
      monitor.increment("burst", { event_count: i })
      monitor.record("session", "pulse")
      await vi.advanceTimersByTimeAsync(100)
    }
    expect(sink).toHaveBeenCalled()
    expect(records.some((r) => r.name === "burst")).toBe(false)
    await vi.advanceTimersByTimeAsync(150)
    expect(records.filter((r) => r.name === "burst").map((r) => r.stats.count)).toEqual([7])
    monitor.increment("burst")
  } finally {
    await monitor.stop()
  }
  expect(records.filter((r) => r.name === "burst").map((r) => r.stats.count)).toEqual([7, 1])
  expect(vi.getTimerCount()).toBe(0)
})

it("reports only one slow alert across scopes, with the sampled diagnostic still redacted", () => {
  let clock = 0
  const { monitor } = harness({ now: () => clock })
  for (let i = 0; i < 500; i++) {
    monitor.alert("slow", { operation: "reduce", scene_id: `scene-${i}`, api_key: "secret" }, 100)
  }
  clock = 5000
  monitor.alert("slow", { operation: "reduce", scene_id: "later" }, 70)
  expect(monitor.snapshot().map((r) => r.context.scene_id)).toEqual(["scene-0", "later"])
  expect(monitor.snapshot()[0].context.api_key).toBe("<redacted>")
})

it("returns the last 1000 raw records in chronological order across multiple wraps", () => {
  const { monitor } = harness()
  for (let i = 0; i < 2050; i++) monitor.record("session", "raw", { value: i })
  const snapshot = monitor.snapshot()
  expect(snapshot.map((r) => r.value)).toEqual(Array.from({ length: 1000 }, (_, i) => 1050 + i))
  snapshot[0].value = -1
  expect(monitor.snapshot()[0].value).toBe(1050)
})
