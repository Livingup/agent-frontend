import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { createSceneCommunicationManager } from "./sceneCommunication"
import { IDLE_COMMUNICATION_HEALTH_STATE } from "./communicationHealth"
import { listCommunicationMessagesWithMeta } from "../api/communicationApi"

vi.mock("../api/communicationApi", async (load) => ({
  ...await load(), listCommunicationMessagesWithMeta: vi.fn(),
}))

class Source extends EventTarget {
  static OPEN = 1
  static CLOSED = 2
  static latest
  readyState = Source.OPEN
  constructor(url) { super(); this.url = url; Source.latest = this }
  close() { this.readyState = Source.CLOSED }
  frame(type, data) { this.dispatchEvent(new MessageEvent(type, { data: JSON.stringify(data) })) }
  message(event) { this.frame("communication.message", event) }
}

const event = (seq, stream = "stream") => ({
  seq, stream_id: stream, message_id: `m${seq}`, type: "terminal.output.delta",
  created_at: new Date(seq).toISOString(), metadata: { agent_instance_id: `agent-${seq % 120}` }, payload: {},
})

const managers = []
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "performance", "setTimeout", "clearTimeout", "setInterval", "clearInterval"] })
  vi.stubGlobal("EventSource", Source)
  vi.spyOn(console, "debug").mockImplementation(() => {})
  listCommunicationMessagesWithMeta.mockReset().mockResolvedValue({ messages: [], runtimeBootId: "boot" })
})
afterEach(() => {
  for (const manager of managers.splice(0)) { manager.closeAllEventClients(); manager.clearAllPendingEvents() }
  vi.unstubAllGlobals(); vi.restoreAllMocks(); vi.useRealTimers()
})

function harness(overrides = {}) {
  let health = { ...IDLE_COMMUNICATION_HEALTH_STATE }
  const appendEvents = vi.fn()
  const updateCommunicationHealth = vi.fn((_scene, update) => { health = update(health) })
  const callbacks = { appendEvents, updateCommunicationHealth, getCommunicationHealth: () => health,
    requestReattach: vi.fn(), getSceneStreamId: () => "stream", markSceneDirty: vi.fn(), isSceneAlive: () => true,
    isLifecycleBackground: () => false, fetchCommunicationGap: vi.fn(), detectStaleScene: () => false,
    chatDebug: () => {}, onGenerationReset: vi.fn(), ...overrides,
  }
  const manager = createSceneCommunicationManager(callbacks)
  managers.push(manager)
  manager.connectEventStream("scene", "http://test.invalid/events")
  const source = Source.latest
  updateCommunicationHealth.mockClear()
  return { manager, callbacks, source, seqs: () => appendEvents.mock.calls.flatMap(([, batch]) => batch.map((e) => e.seq)) }
}

it("coalesces sustained foreground bursts without skipping or reordering interleaved agents", () => {
  const { manager, callbacks, source, seqs } = harness()
  let seq = 0
  for (let frame = 0; frame < 12; frame++) {
    for (let slot = 0; slot < 20; slot++) source.message(event(++seq))
    expect(manager.getCursor("scene")).toBe(seq) // transport accepts the frame before UI catches up
    vi.advanceTimersByTime(16)
  }
  vi.advanceTimersByTime(100)
  const batches = callbacks.appendEvents.mock.calls.map(([, batch]) => batch.length)
  console.info("Scene burst: 240 messages, batch sizes:", batches.join(","), "health publications:", callbacks.updateCommunicationHealth.mock.calls.length)
  expect(seqs()).toEqual(Array.from({ length: seq }, (_, i) => i + 1))
  expect(batches).toEqual([60, 60, 60, 60])
  expect(callbacks.updateCommunicationHealth).toHaveBeenCalledTimes(4)
  expect(callbacks.getCommunicationHealth().lastEventAt).toBe(event(seq).created_at)
  expect(console.debug.mock.calls.some(([line]) => line.includes(" sse.event "))).toBe(false)
})

it("compares an open probe with its request-time cursor and ignores a superseded open", async () => {
  const { manager, callbacks, source } = harness()
  const probes = []
  listCommunicationMessagesWithMeta.mockImplementation(() => new Promise((resolve) => probes.push(resolve)))
  source.onopen(); source.message(event(1)); source.message(event(2))
  probes.shift()({ messages: [], runtimeBootId: "same" }); await Promise.resolve()
  expect(manager.getCursor("scene")).toBe(2)
  expect(callbacks.requestReattach).not.toHaveBeenCalled()
  source.onopen()
  manager.connectEventStream("scene", "http://test.invalid/new-events")
  probes.shift()({ messages: [], runtimeBootId: "old" }); await Promise.resolve()
  expect(callbacks.onGenerationReset).not.toHaveBeenCalled()
  Source.latest.onopen()
  probes.shift()({ messages: [event(1)], runtimeBootId: "same" }); await Promise.resolve()
  expect(callbacks.requestReattach).toHaveBeenCalledTimes(1)
  expect(manager.getCursor("scene")).toBe(1)
})

it("retains explicitly enabled, redacted diagnostics without reading storage per frame", async () => {
  const getItem = vi.fn(() => "1")
  vi.stubGlobal("window", { localStorage: { getItem } })
  vi.resetModules()
  const { chatTimelineDebug } = await import("./chatTimelineDebug")
  getItem.mockClear(); console.debug.mockClear()
  for (let i = 0; i < 3; i++) chatTimelineDebug("sse.event", { seq: i, token: "secret", text: "private" })
  expect(getItem).not.toHaveBeenCalled()
  expect(console.debug).toHaveBeenCalledTimes(3)
  expect(console.debug.mock.calls.at(-1)[0]).toContain('"seq":2')
  expect(console.debug.mock.calls.flat().join(" ")).not.toMatch(/secret|private/)
})

it("preserves the sparse 16ms deadline, background 250ms deadline, immediate 200 cap and teardown", () => {
  let background = false
  const { manager, callbacks, source, seqs } = harness({ isLifecycleBackground: () => background })
  source.message(event(1)); vi.advanceTimersByTime(15); expect(seqs()).toEqual([])
  vi.advanceTimersByTime(1); expect(seqs()).toEqual([1])
  background = true
  source.message(event(2)); vi.advanceTimersByTime(249); expect(seqs()).toEqual([1])
  vi.advanceTimersByTime(1); expect(seqs()).toEqual([1, 2])
  for (let i = 3; i <= 401; i++) source.message(event(i))
  expect(callbacks.appendEvents.mock.calls.map(([, batch]) => batch.length)).toEqual([1, 1, 200])
  manager.flushPendingEvents("scene"); expect(seqs()).toEqual(Array.from({ length: 401 }, (_, i) => i + 1))
  source.message(event(402)); manager.clearPendingEvents("scene")
  vi.advanceTimersByTime(1000); expect(seqs().at(-1)).toBe(401)
  expect(vi.getTimerCount()).toBe(0)
})

it("uses the enqueued after_seq for reconnect; replay and live frames deliver the gap exactly once", async () => {
  let finishReplay
  const { manager, callbacks, source, seqs } = harness({ fetchCommunicationGap: vi.fn(() => new Promise((resolve) => { finishReplay = resolve })) })
  source.message(event(1)); source.message(event(4)); source.message(event(4)); source.message(event(5))
  expect(manager.getCursor("scene")).toBe(1)
  expect(callbacks.fetchCommunicationGap).toHaveBeenCalledTimes(1)
  expect(callbacks.fetchCommunicationGap).toHaveBeenCalledWith("stream", { after_seq: 1, limit: 4000 })
  finishReplay([event(3), event(2), event(4)]); await Promise.resolve()
  expect(manager.getCursor("scene")).toBe(5)
  source.close(); source.onerror(new Event("error"))
  await vi.advanceTimersByTimeAsync(1000)
  expect(new URL(Source.latest.url).searchParams.get("after_seq")).toBe("5")
  Source.latest.message(event(5)); Source.latest.message(event(6)); manager.flushPendingEvents("scene")
  expect(seqs()).toEqual([1, 2, 3, 4, 5, 6])
})

it("finishes an old pending batch before boot reset; late old replay cannot advance the new generation", async () => {
  let finishReplay
  const delivered = []
  let boot = "old"
  const { manager, callbacks, source } = harness({
    appendEvents: (_scene, batch) => delivered.push(...batch.map((e) => `${boot}:${e.seq}`)),
    onGenerationReset: (_scene, gen) => { boot = gen.bootId },
    fetchCommunicationGap: () => new Promise((resolve) => { finishReplay = resolve }),
  })
  listCommunicationMessagesWithMeta.mockResolvedValue({ messages: [], runtimeBootId: "new" })
  source.frame("communication.ping", { runtime_boot_id: "old" })
  source.message(event(40)); source.message(event(43))
  source.frame("communication.ping", { runtime_boot_id: "new" }); await Promise.resolve()
  expect(manager.getCursor("scene")).toBe(0)
  source.message(event(1)); finishReplay([event(41), event(42)]); await Promise.resolve()
  manager.flushPendingEvents("scene")
  expect(manager.getCursor("scene")).toBe(1)
  expect(delivered).toEqual(["old:40", "new:1"])
  expect(callbacks.requestReattach).toHaveBeenCalledTimes(1)
})

it.each(["bytes", "records"])("bounds an unresolved SSE gap by %s and replays every observed seq, including late arrivals", async (mode) => {
  const pages = []
  const fetchCommunicationGap = vi.fn((_stream, query) => new Promise((reply) => pages.push({ ...query, reply })))
  const { manager, callbacks, source, seqs } = harness({ fetchCommunicationGap })
  source.message(event(1)); source.message(event(3))
  const stale = pages.shift()
  const last = mode === "bytes" ? 4 : 1027
  if (mode === "bytes") source.message({ ...event(4), payload: { chunk: "界".repeat(710_000) } })
  else for (let seq = 4; seq <= last; seq++) source.message(event(seq))
  expect(manager.getCursor("scene")).toBe(1)
  expect(manager.attachCheckpoint("scene", last + 50)).toBe(1)
  expect(pages[0].after_seq).toBe(1)
  source.message(event(last + 1)); source.message(event(last + 2))
  stale.reply([event(last + 90)]); await Promise.resolve()
  while (pages.length) {
    const { after_seq, limit, reply } = pages.shift()
    expect(limit).toBeGreaterThan(0); expect(limit).toBeLessThanOrEqual(128)
    reply(Array.from({ length: Math.min(limit, last + 2 - after_seq) }, (_, i) => event(after_seq + i + 1)))
    await Promise.resolve()
  }
  expect(manager.getCursor("scene")).toBe(last + 2)
  expect(seqs()).toEqual(Array.from({ length: last + 2 }, (_, i) => i + 1))
  expect(callbacks.requestReattach).not.toHaveBeenCalled()
})

it("keeps overflow debt across a temporary failure; only explicit ring loss may use latest + rehydrate", async () => {
  const { CommunicationGapUnrecoverableError } = await import("../api/communicationApi")
  const fetchCommunicationGap = vi.fn().mockRejectedValueOnce(new Error("offline"))
    .mockRejectedValueOnce(new CommunicationGapUnrecoverableError({ after_seq: 12, ring_first_seq: 100, ring_last_seq: 145 }))
  const { manager, callbacks, source } = harness({ fetchCommunicationGap })
  source.frame("communication.ping", { runtime_boot_id: "same" })
  manager.replayFromCheckpoint("scene", 12, 17); await Promise.resolve()
  expect(manager.attachCheckpoint("scene", 200)).toBe(12)
  expect(callbacks.requestReattach).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(2000)
  expect(fetchCommunicationGap.mock.calls.map(([, query]) => query.after_seq)).toEqual([12, 12])
  expect(callbacks.onGenerationReset).toHaveBeenCalledTimes(1)
  expect(callbacks.requestReattach).toHaveBeenCalledWith("scene", "sse_gap")
  expect(manager.getCursor("scene")).toBe(145)
})

it("teardown cancels overflow retry and prevents an old page committing into a reopened scene", async () => {
  let finish
  const { manager, seqs } = harness({ fetchCommunicationGap: () => new Promise((done) => { finish = done }) })
  manager.replayFromCheckpoint("scene", 0, 2)
  manager.closeEventClient("scene"); manager.clearAllPendingEvents(); manager.clearAllCursors()
  manager.connectEventStream("scene", "http://test.invalid/reopened"); Source.latest.message(event(1))
  finish([event(1), event(2)]); await Promise.resolve(); manager.flushPendingEvents("scene")
  expect(manager.getCursor("scene")).toBe(1); expect(seqs()).toEqual([1])
})
