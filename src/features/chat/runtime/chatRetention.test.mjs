import assert from "node:assert/strict"
import { after, before, beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"
import { createServer } from "vite"

const id = "capacity-scene", root = "root", child = "child"
let server, store, coordinator, timeline, conversation, scope, projection, budget, health, cfg, rehydrate
before(async () => {
  server = await createServer({ root: fileURLToPath(new URL("../../../../", import.meta.url)), appType: "custom", logLevel: "silent", server: { middlewareMode: true } })
  const load = (name) => server.ssrLoadModule(`/src/features/chat/${name}.ts`)
  ;({ useChatStore: store } = await load("model/chatStore"))
  ;({ chatEventCoordinator: coordinator } = await load("runtime/chatEventCoordinator"))
  ;({ useTimelineUiStore: timeline } = await load("model/timelineUiStore"))
  ;({ useConversationUiStore: conversation } = await load("model/conversationUiStore"))
  ;({ chatAgentRuntimeScopeId: scope } = await load("model/chatAgentScope"))
  projection = await load("model/conversationProjection"); budget = await load("runtime/retainedPayloadBudget")
  health = await load("runtime/communicationHealth"); cfg = await load("runtime/runtimeConfig")
  ;({ rehydrateAgentChatBubbles: rehydrate } = await load("runtime/agentScopedChatBubbleRehydration"))
})
after(async () => { await server?.close() })

const scene = () => store.getState().scenes[id]
const ledger = (owner) => scene().agentRuntimeStates[scope(id, owner, root)]
const instance = (instance_id) => ({ instance_id, status: "running", released: false, pending_user_messages: [], pending_user_message_count: 0 })
function setup(sceneId = id) {
  store.getState().openScene(sceneId, sceneId)
  store.getState().setSceneAgentInventory(sceneId, [instance(root), instance(child)], [], root)
}
beforeEach(() => { coordinator.releaseWorkingSet(); coordinator.clearAll(); store.getState().clearAllScenes(); setup() })
function patchLedger(owner, update) {
  const target = scope(id, owner, root), s = scene()
  store.setState(({ scenes }) => ({ scenes: { ...scenes, [id]: { ...s, agentRuntimeStates: { ...s.agentRuntimeStates, [target]: update(s.agentRuntimeStates[target]) } } } }))
}
const frame = (seq, owner = root, type = "terminal.output.delta", payload = {}) => ({
  seq, stream_id: "stream", message_id: `m${seq}`, created_at: new Date(seq).toISOString(),
  type, metadata: { agent_instance_id: owner }, payload: { agent_instance_id: owner, ...payload },
})
function bubble(owner, key, extra = {}) {
  return { bubble_id: key, scene_id: id, agent_instance_id: owner, role: "agent", status: "completed", text: key, text_format: "plain_text", channel: "web",
    backend_message_id: key, interaction_options: [], interaction_state: "none", sort_order: 1, created_at: new Date(0).toISOString(), updated_at: new Date(0).toISOString(), metadata: {}, ...extra }
}

test("a live commit, projection and persistence ACK never read an untouched owner's messages", () => {
  const untouched = new Proxy(ledger(child), { get(target, key) {
    if (key === "messages" || key === "terminalSessions") assert.fail(`unrelated background ledger read: ${key}`)
    return target[key]
  } })
  patchLedger(child, () => untouched)
  store.getState().appendEvents(id, [frame(1, root, "llm.request.started"), frame(2, root, "llm.content.delta", { delta: "ok" })])
  const msg = { id: "projected", role: "agent", createdAt: new Date(0).toISOString(), status: "completed", content: { text: "ok", text_format: "plain_text", channel: "web" } }
  store.getState().appendProjectedMessage(id, root, msg)
  coordinator.dispatchIncrementalBubbles(id, [{ agentInstanceId: root, bubbles: [bubble(root, "persisted")] }], root)
  assert.equal(scene().lastSeq, 2); assert.equal(ledger(child), untouched)
})

test("alias slots merge a bridge at its earliest position and do linear work on distinct keys", () => {
  let calls = 0
  const many = Array.from({ length: 3000 }, (_, i) => ({ keys: [`a${i}`], id: i, created: i }))
  const events = [...many, { keys: ["a95", "a5", "shared"], id: "bridge", created: 9999 }]
  const slots = projection.mergeStableMessageSlots(events, (e) => { calls++; return e.keys }, (a, b) => ({ ...b, created: a.created }))
  assert.equal(slots.length, 2999); assert.equal(slots[5].id, "bridge"); assert.equal(slots[5].created, 5)
  assert.ok(calls < events.length * 2)
  const envelope = (id, client, backend, createdAt, extra = {}) => ({ id, role: "user", createdAt, clientMessageId: client, backendMessageId: backend, status: "completed", content: { text: id, metadata: { bubble_kind: "user_message", ...extra } } })
  const items = projection.uniqueConversationProjectionMessages([envelope("local", "c", undefined, "first"), envelope("other", undefined, "b", "second"), envelope("ack", "c", "b", "third", { chat_bubble_sort_order: 9 })])
  assert.equal(items.length, 1); assert.equal(items[0].createdAt, "first"); assert.equal(items[0].clientMessageId, "c"); assert.equal(items[0].backendMessageId, "b")
})

test("closing one scene releases both UI stores; workspace release rejects late results after same-ID reopen", () => {
  setup("other")
  for (const sceneId of [id, "other"]) {
    const key = scope(sceneId, root, root)
    conversation.getState().hydrateScope(key, sceneId, root, [], [], null, "hot")
    timeline.getState().hydrateBlocks(key, sceneId, root, [], "hot")
  }
  const key = scope(id, root, root), stale = coordinator.beginHydration(key)
  coordinator.releaseWorkingSet(id)
  for (const s of [timeline, conversation]) assert.deepEqual(Object.keys(s.getState().scopes), [scope("other", root, root)])
  assert.equal(coordinator.getHydrationGeneration(key), 0)
  coordinator.releaseWorkingSet(); const current = coordinator.beginHydration(key)
  assert.ok(current > stale)
  assert.equal(coordinator.dispatchBaselineHydration(id, [{ agentInstanceId: root, bubbles: [] }], stale, root), false)
  for (const s of [timeline, conversation]) assert.equal(Object.keys(s.getState().scopes).length, 0)
})

test("a late targeted load does not mark a reopened scope as failed", async () => {
  const { scopeId } = ledger(root)
  patchLedger(root, (s) => ({ ...s, hydrationState: "failed" }))
  let reject, failures = 0
  const result = rehydrate(id, root, { getScene: scene, markHydrating() {}, beginHydration: () => coordinator.beginHydration(scopeId),
    listChatBubbles: () => new Promise((_ok, fail) => { reject = fail }), hydrate: () => true,
    cancelHydration: (_id, _owner, gen) => coordinator.cancelHydration(scopeId, gen), markFailed: () => { failures++ },
  })
  coordinator.releaseWorkingSet(id); coordinator.beginHydration(scopeId); reject(new Error("obsolete"))
  assert.equal(await result, "skipped"); assert.equal(failures, 0)
})

test("actual owner tier governs live projection; cold pin is freed when its running block completes", () => {
  const target = scope(id, child, root)
  patchLedger(child, (s) => ({ ...s, uiCacheTier: "cold" }))
  patchLedger(root, (s) => ({ ...s, uiCacheTier: "hot" }))
  const done = (seq, owner) => ({ ...frame(seq, owner, "agent.task.completed", { task_id: "task" }), metadata: { agent_instance_id: owner, task_id: "task" } })
  coordinator.dispatchLiveEvents(id, [done(1, root), done(2, child)], root)
  assert.ok(timeline.getState().scopes[scope(id, root, root)].allBlocks.length > 0)
  assert.equal(timeline.getState().scopes[target].allBlocks.length, 0)
  const upsert = (status) => timeline.getState().upsertExecutionIterations(target, id, child, "exec", new Date(0).toISOString(), [{ id: "i", index: 1, llm: { status }, tools: [] }], 1, "cold")
  upsert("thinking"); assert.equal(timeline.getState().scopes[target].allBlocks.length, 1)
  upsert("completed"); assert.equal(timeline.getState().scopes[target].allBlocks.length, 0)
})

for (const tier of ["hot", "warm", "cold"]) test(`terminal ${tier}: giant newline-free UTF-8, fragmented output, shared terminal limits`, () => {
  patchLedger(root, (s) => ({ ...s, uiCacheTier: tier }))
  const sessions = ["new", "old"].map((key) => ({ id: key, terminalId: "term", agentInstanceId: root, status: "running", commandVisible: true, output: [] }))
  store.getState().hydrateTerminalSessions(id, sessions)
  const { bytes, chunks } = cfg.TERMINAL_OUTPUT_BUDGET[tier]
  const seqFrames = [], delta = (session, text) => seqFrames.push(frame(seqFrames.length + 1, root, "terminal.output.delta", { terminal_session_id: session, chunk: text }))
  delta("old", "旧".repeat(400_000)); delta("new", "🐈".repeat(200_000) + "END")
  store.getState().appendEvents(id, seqFrames)
  const outputs = () => ledger(root).terminalSessions.flatMap((s) => s.output.map((c) => c.chunk))
  assert.ok(outputs().reduce((n, text) => n + Buffer.byteLength(text), 0) <= bytes)
  if (tier !== "cold") { assert.ok(outputs().some((t) => t.endsWith("END"))); assert.ok(outputs().every((t) => !t.includes("�"))) }
  const start = seqFrames.length; for (let i = 0; i < 1500; i++) delta("new", String(i % 10))
  store.getState().appendEvents(id, seqFrames.slice(start)); assert.ok(outputs().length <= chunks)
  assert.equal(scene().lastSeq, 1502); if (tier !== "cold") assert.ok(outputs().join("").endsWith("789")); else assert.deepEqual(outputs(), [])
})

for (const queue of ["hydration", "deferred"]) for (const dimension of ["bytes", "records"]) test(`${queue} ${dimension} overflow rewinds to the committed prefix, not the received high water`, () => {
  coordinator.seedAttachedCursor(id, 40); const key = scope(id, root, root), old = coordinator.beginHydration(key)
  const requests = []; coordinator.setBufferRecoverySink((...args) => requests.push(args))
  const first = frame(41); coordinator.dispatchLiveEvents(id, [first], root)
  const owner = queue === "hydration" ? root : child
  const count = dimension === "bytes" ? 1 : budget.BUFFER_RECORD_LIMIT + (queue === "deferred" ? 1 : 0)
  const suffix = Array.from({ length: count }, (_, i) => frame(42 + i, owner, "terminal.output.delta", { chunk: dimension === "bytes" ? "界".repeat(710_000) : "" }))
  coordinator.dispatchLiveEvents(id, suffix, root)
  assert.deepEqual(requests, [[id, 40, 41 + count]])
  assert.equal(coordinator.getSceneTransportReceivedCursor(id), 40); assert.equal(coordinator.isScopeHydrating(key), false)
  assert.equal(coordinator.dispatchBaselineHydration(id, [{ agentInstanceId: root, bubbles: [] }], old, root), false)
  coordinator.dispatchReplayEvents(id, [first, ...suffix], root); assert.equal(coordinator.getSceneAppliedCursor(id), 41 + count)
  assert.equal(scene().lastSeq, 41 + count)
})

test("oversized incremental ACK is applied with the older buffered ACK instead of being discarded for stream replay", () => {
  coordinator.setBufferRecoverySink(() => {}); coordinator.beginHydration(scope(id, root, root))
  for (const b of [bubble(root, "old"), bubble(root, "large", { text: "中".repeat(720_000), sort_order: 2 })]) {
    coordinator.dispatchIncrementalBubbles(id, [{ agentInstanceId: root, bubbles: [b] }], root)
  }
  assert.deepEqual(ledger(root).messages.map((m) => m.id), ["old", "large"])
})

test("precise activity clocks advance without semantic root-state publications; failures remain observable", () => {
  let exact = { ...health.IDLE_COMMUNICATION_HEALTH_STATE, sseStatus: "connected", heartbeatStatus: "ok" }
  let publications = 0
  for (let i = 1; i <= 500; i++) {
    const incoming = { ...exact, lastSseActivityAt: new Date(i).toISOString(), lastEventAt: new Date(i).toISOString() }
    if (!health.sameCommunicationStatus(exact, incoming)) publications++; exact = incoming
  }
  assert.equal(publications, 0); assert.equal(Date.parse(exact.lastSseActivityAt), 500)
  for (const change of [{ restoreStatus: "failed" }, { heartbeatStatus: "expired" }, { sseStatus: "error" }, { backendStatus: "unhealthy" }, { errorMessage: "offline" }]) assert.equal(health.sameCommunicationStatus(exact, { ...exact, ...change }), false)
})
