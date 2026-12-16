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
const instance = (instance_id, status_version, status = "idle") => ({
  instance_id, task_id: "task", agent_definition_id: "fixture", status_version, status,
  waiting_reason: null, interaction_id: null, pending_user_messages: [], pending_user_message_count: 0,
})
function setup(sceneId = id) {
  store.getState().openScene(sceneId, sceneId)
  store.getState().setSceneAgentInventory(sceneId, {
    scene_id: sceneId, task_id: "task", root_agent_instance_id: root, inventory_version: "2",
    agent_instances: [instance(root, "1"), instance(child, "2")],
    parent_child_relations: [{ parent_instance_id: root, child_instance_id: child, released: false, task_id: "task" }],
    active_interactions: [], interaction_resolutions: [],
  })
  store.getState().setStreamId(sceneId, "stream")
  coordinator.setSceneTransportGeneration(sceneId, { streamId: "stream", bootId: "boot" })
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
  const done = (seq, owner) => committed(seq, bubble(owner, `boundary-${owner}`, {
    task_id: "task", sort_order: seq, metadata: { bubble_kind: "task_boundary", bubble_revision: 1,
      task_status: "completed", completed_at: new Date(seq).toISOString() },
  }))
  timeline.getState().hydrateBlocks(target, id, child, [], "cold")
  coordinator.dispatchLiveEvents(id, [frame(1, root, "agent.task.completed", { task_id: "task" })], root)
  assert.equal(timeline.getState().scopes[scope(id, root, root)]?.allBlocks.length ?? 0, 0)
  coordinator.dispatchLiveEvents(id, [done(2, root), done(3, child)], root)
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

function committed(seq, row) {
  const owner = row.agent_instance_id
  return { ...frame(seq, owner, "chat.bubble.upserted", { bubble: row }), source: "chat_bubble_projection",
    actor_id: owner, metadata: { scene_id: id, agent_instance_id: owner, bubble_id: row.bubble_id, task_id: row.task_id } }
}
const page = (cursor, extra = {}) => ({ scene_id: id, storage_id: "a".repeat(32), runtimeBootId: "boot",
  cursor, has_more: false, reset: false, messages: [], deleted: [], ...extra })
const pin = (read, reset = () => assert.fail("unexpected storage reset")) =>
  coordinator.pinBubbleChanges(id, read, (boot) => boot === "boot", reset)
const left = () => conversation.getState().scopes[scope(id, root, root)]
const row = (revision) => bubble(root, "answer", { text: `revision ${revision}`, task_id: "task",
  metadata: { bubble_revision: revision, bubble_kind: "assistant_message" } })

test("missed final SSE: independent decimal cursor pages converge without an inventory or transport change", async () => {
  const calls = [], floor = scene().inventory.floor
  const pages = [page("9007199254740992"), page("9007199254740993", { has_more: true, messages: [row(1)] }),
    page("9007199254740994", { messages: [row(3)] })]
  await pin(async (_, after) => { calls.push(after?.cursor); return pages.shift() })
  await coordinator.reconcileBubbles(id)
  assert.deepEqual(calls, [undefined])
  patchLedger(root, (s) => ({ ...s, hydrationState: "failed" }))
  await coordinator.reconcileBubbles(id, true)
  assert.deepEqual(calls, [undefined, "9007199254740992", "9007199254740993"])
  assert.equal(scene().inventory.floor, floor); assert.equal(scene().lastSeq, 0)
  assert.equal(ledger(root).hydrationState, "failed")
  coordinator.dispatchLiveEvents(id, [committed(1, row(2))], root)
  const generation = coordinator.beginHydration(scope(id, root, root))
  assert.equal(coordinator.dispatchBaselineHydration(id, [{ agentInstanceId: root, bubbles: [row(1)] }], generation, root), true)
  assert.equal(ledger(root).hydrationState, "ready")
  for (const state of [ledger(root), left()]) assert.deepEqual(state.messages.map((m) => m.content.text), ["revision 3"])
})

test("reconciliation updates expanded history without repopulating the mixed ledger or revealing unseen rows", async () => {
  const key = scope(id, root, root)
  patchLedger(root, (s) => ({ ...s, uiCacheTier: "hot" }))
  coordinator.dispatchIncrementalBubbles(id, [{ agentInstanceId: root, bubbles: [row(1)] }], root)
  const old = left().messages
  const tail = Array.from({ length: cfg.MAX_HOT_MESSAGES }, (_, n) => bubble(root, `tail-${n}`, { sort_order: n + 10 }))
  const gen = coordinator.beginHydration(key)
  assert.equal(coordinator.dispatchBaselineHydration(id, [{ agentInstanceId: root, bubbles: tail }], gen, root), true)
  assert.equal(conversation.getState().prependMessages(key, id, root, old, left().historyOrigin.revision), true)
  assert.equal(left().messages.length, tail.length + 1)
  assert.equal(left().messages[0].content.text, "revision 1")
  const revision = left().historyOrigin.revision
  const unseen = bubble(root, "outside", { sort_order: 2, metadata: { bubble_revision: 2, bubble_kind: "assistant_message" } })
  await pin(async (_, after) => after ? page("5", { messages: [row(4), unseen] }) : page("3"))
  await coordinator.reconcileBubbles(id, true)
  coordinator.dispatchLiveEvents(id, [committed(1, row(2))], root)
  assert.equal(left().messages[0].content.text, "revision 4")
  assert.equal(left().messages.length, tail.length + 1)
  assert.equal(left().loadedHistoryCount, 1)
  assert.deepEqual(ledger(root).messages.map((m) => m.id), tail.map((b) => b.bubble_id))
  assert.equal(conversation.getState().prependMessages(key, id, root, old, revision), false)
})

for (const phase of ["attach", "heartbeat"]) test(`storage replacement on ${phase} fences old baselines, lookups, buffered SSE and deferred owners`, async () => {
  const key = scope(id, root, root), resets = []
  const replaced = { storage_id: "b".repeat(32) }
  const reset = (reattach) => resets.push(reattach)
  const first = await pin(async (_, after) => after ? page("0", { ...replaced, reset: true }) : page("21"), reset)
  const old = [{ agentInstanceId: root, bubbles: [row(8)] }]
  coordinator.dispatchIncrementalBubbles(id, old, root)
  const origin = left().historyOrigin.revision, previous = left().messages
  const canWrite = coordinator.captureInstanceRequest(id, root)
  assert.equal(canWrite(), true)
  const stale = coordinator.beginHydration(key)
  coordinator.dispatchIncrementalBubbles(id, [{ agentInstanceId: root, bubbles: [row(9)] }], root)
  coordinator.dispatchLiveEvents(id, [committed(22, row(10)), committed(23, bubble(child, "deferred"))], root)
  assert.equal(coordinator.getSceneTransportReceivedCursor(id), 23)
  assert.equal(coordinator.getSceneAppliedCursor(id), 0)
  if (phase === "heartbeat") {
    await coordinator.reconcileBubbles(id, true)
    coordinator.dispatchLiveEvents(id, [committed(24, row(11))], root)
    assert.deepEqual(ledger(root).messages, [])
    coordinator.setSceneTransportGeneration(id, { streamId: "stream", bootId: "boot" })
  }
  const second = await pin(async (_, after) => after ? page("1", { ...replaced, messages: [row(1)] }) : page("0", replaced), reset)
  assert.deepEqual(resets, [phase === "heartbeat"])
  assert.equal(first.aborted, true); assert.equal(second.aborted, false)
  assert.equal(canWrite(), false); assert.equal(coordinator.isScopeHydrating(key), false)
  assert.equal(coordinator.getSceneTransportReceivedCursor(id), 0)
  assert.equal(coordinator.getScopeWatermark(key).lastSortOrder, 0)
  const fresh = coordinator.beginHydration(key)
  assert.equal(coordinator.dispatchBaselineHydration(id, old, stale, root), false)
  assert.equal(coordinator.dispatchBaselineHydration(id, [{ agentInstanceId: root, bubbles: [] }], fresh, root), true)
  assert.equal(conversation.getState().prependMessages(key, id, root, previous, origin), false)
  await coordinator.reconcileBubbles(id, true)
  for (const state of [ledger(root), left()]) assert.deepEqual(state.messages.map((m) => m.content.text), ["revision 1"])
  assert.deepEqual(ledger(child).messages, [])
  assert.equal(coordinator.getSceneAppliedCursor(id), 0)
})

test("a tombstone fences inflight history, buffered SSE, incremental and baseline snapshots", async () => {
  const key = scope(id, root, root), batch = [{ agentInstanceId: root, bubbles: [row(1)] }]
  await pin(async (_, after) => after ? page("2", { deleted: [{ agent_instance_id: root, bubble_id: "answer" }] }) : page("1"))
  coordinator.dispatchIncrementalBubbles(id, batch, root)
  const old = left().messages, generation = coordinator.beginHydration(key), revision = left().historyOrigin.revision
  assert.equal(old.length, 1)
  coordinator.dispatchLiveEvents(id, [committed(1, row(1))], root)
  coordinator.dispatchIncrementalBubbles(id, batch, root)
  await coordinator.reconcileBubbles(id, true)
  assert.equal(left().messages.length, 0)
  assert.equal(conversation.getState().prependMessages(key, id, root, old, revision), false)
  assert.equal(coordinator.dispatchBaselineHydration(id, batch, generation, root), true)
  coordinator.dispatchLiveEvents(id, [committed(2, row(1))], root)
  assert.deepEqual(ledger(root).messages, []); assert.deepEqual(left().messages, [])
})

for (const owner of [id, undefined]) test(`late changes cannot write after ${owner ? "scene" : "workspace"} release`, async () => {
  let finish
  const signal = await pin(async (_, after) => after ? new Promise((resolve) => { finish = resolve }) : page("1"))
  const pending = coordinator.reconcileBubbles(id, true)
  coordinator.releaseWorkingSet(owner); store.getState().clearAllScenes(); setup()
  assert.equal(signal.aborted, true)
  finish(page("2", { messages: [row(1)] })); await pending
  assert.deepEqual(ledger(root).messages, []); assert.equal(left(), undefined)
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
