import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

let viteServer
let queueModule
let outboxModule

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  queueModule = await viteServer.ssrLoadModule("/src/features/chat/runtime/chatBubblePersistenceQueue.ts")
  outboxModule = await viteServer.ssrLoadModule("/src/features/chat/runtime/chatBubblePersistenceOutbox.ts")
})

after(async () => {
  await viteServer?.close()
})

test("latest-wins keeps one in-flight request and only the newest pending snapshot", async (t) => {
  const queue = queueModule.createChatBubblePersistenceQueue({
    timeoutMs: 1_000,
    retryLimit: 0,
    retryDelayMs: 1,
  })
  t.after(() => queue.clearAll())

  const calls = []
  let activeRequests = 0
  let maxActiveRequests = 0
  let releaseFirst
  const firstGate = new Promise((resolve) => { releaseFirst = resolve })

  queue.enqueueLatest({
    id: "snapshot-1",
    key: "bubble-1",
    sceneId: "scene-1",
    label: "first snapshot",
    delayMs: 0,
    force: true,
    run: async () => {
      activeRequests += 1
      maxActiveRequests = Math.max(maxActiveRequests, activeRequests)
      calls.push("first:start")
      await firstGate
      calls.push("first:end")
      activeRequests -= 1
    },
  })

  await waitFor(() => calls.includes("first:start"))

  queue.enqueueLatest({
    id: "snapshot-2",
    key: "bubble-1",
    sceneId: "scene-1",
    label: "superseded snapshot",
    delayMs: 1,
    run: async () => {
      activeRequests += 1
      maxActiveRequests = Math.max(maxActiveRequests, activeRequests)
      calls.push("second")
      activeRequests -= 1
    },
  })
  queue.enqueueLatest({
    id: "snapshot-3",
    key: "bubble-1",
    sceneId: "scene-1",
    label: "latest snapshot",
    delayMs: 1,
    run: async () => {
      activeRequests += 1
      maxActiveRequests = Math.max(maxActiveRequests, activeRequests)
      calls.push("third")
      activeRequests -= 1
    },
  })

  releaseFirst()
  await waitFor(() => calls.includes("third"))

  assert.deepEqual(calls, ["first:start", "first:end", "third"])
  assert.equal(maxActiveRequests, 1)
})

test("latest-wins retries the same active snapshot instead of turning retry into a no-op", async (t) => {
  const queue = queueModule.createChatBubblePersistenceQueue({
    timeoutMs: 1_000,
    retryLimit: 1,
    retryDelayMs: 1,
  })
  t.after(() => queue.clearAll())

  let attempts = 0
  queue.enqueueLatest({
    id: "retry-snapshot",
    key: "bubble-retry",
    sceneId: "scene-retry",
    label: "retry snapshot",
    delayMs: 0,
    force: true,
    run: async () => {
      attempts += 1
      if (attempts === 1) throw new Error("transient failure")
    },
  })

  await waitFor(() => attempts === 2)
  assert.equal(attempts, 2)
})

test("force flush replaces a delayed content snapshot with the terminal snapshot", async (t) => {
  const queue = queueModule.createChatBubblePersistenceQueue({
    timeoutMs: 1_000,
    retryLimit: 0,
    retryDelayMs: 1,
  })
  t.after(() => queue.clearAll())

  const calls = []
  queue.enqueueLatest({
    id: "delta-snapshot",
    key: "bubble-2",
    sceneId: "scene-2",
    label: "content delta",
    delayMs: 1_000,
    run: async () => { calls.push("delta") },
  })
  queue.enqueueLatest({
    id: "terminal-snapshot",
    key: "bubble-2",
    sceneId: "scene-2",
    label: "terminal state",
    delayMs: 0,
    force: true,
    run: async () => { calls.push("terminal") },
  })

  await waitFor(() => calls.includes("terminal"))
  await sleep(20)
  assert.deepEqual(calls, ["terminal"])
})

test("outbox keeps only the latest bubble snapshot and an old ACK cannot remove it", (t) => {
  const storage = installLocalStorage(t)
  const first = outboxModule.saveChatBubblePersistenceSnapshot(
    "scene-3",
    "first",
    executionBubble("bubble-3", 10, "partial"),
    "2026-01-01T00:00:00.000Z",
  )
  const latest = outboxModule.saveChatBubblePersistenceSnapshot(
    "scene-3",
    "latest",
    executionBubble("bubble-3", 11, "complete"),
    "2026-01-01T00:00:01.000Z",
  )

  assert.equal(storage.size, 1)
  assert.deepEqual(outboxModule.listChatBubblePersistenceSnapshots("scene-3").map((entry) => entry.snapshotId), [latest.snapshotId])

  outboxModule.acknowledgeChatBubblePersistenceSnapshot(first.snapshotId)
  assert.deepEqual(outboxModule.listChatBubblePersistenceSnapshots("scene-3").map((entry) => entry.snapshotId), [latest.snapshotId])

  outboxModule.acknowledgeChatBubblePersistenceSnapshot(latest.snapshotId)
  assert.deepEqual(outboxModule.listChatBubblePersistenceSnapshots("scene-3"), [])
})

test("repeated attach replay reuses the same bubble ID and does not duplicate an in-flight snapshot", async (t) => {
  installLocalStorage(t)
  const queue = queueModule.createChatBubblePersistenceQueue({
    timeoutMs: 1_000,
    retryLimit: 0,
    retryDelayMs: 1,
  })
  t.after(() => queue.clearAll())

  const saved = outboxModule.saveChatBubblePersistenceSnapshot(
    "scene-4",
    "pending execution bubble",
    executionBubble("bubble-4", 20, "complete"),
    "2026-01-01T00:00:02.000Z",
  )
  const persistedBubbleIds = []
  const replay = () => outboxModule.replayChatBubblePersistenceSnapshots("scene-4", (entry) => {
    queue.enqueueLatest({
      id: `outbox:${entry.snapshotId}`,
      key: entry.bubbleId,
      sceneId: entry.sceneId,
      label: entry.label,
      delayMs: 0,
      force: true,
      run: async () => {
        persistedBubbleIds.push(entry.body.bubble_id)
        await sleep(10)
        outboxModule.acknowledgeChatBubblePersistenceSnapshot(entry.snapshotId)
      },
    })
  })

  replay()
  replay()
  await waitFor(() => outboxModule.listChatBubblePersistenceSnapshots("scene-4").length === 0)
  replay()
  await sleep(20)

  assert.equal(saved.bubbleId, "bubble-4")
  assert.deepEqual(persistedBubbleIds, ["bubble-4"])
})

function executionBubble(bubbleId, communicationSeq, text) {
  return {
    bubble_id: bubbleId,
    role: "agent",
    status: text === "complete" ? "completed" : "streaming",
    text,
    text_format: "plain_text",
    channel: "tool",
    metadata: {
      bubble_kind: "execution_process",
      communication_seq: communicationSeq,
    },
  }
}

function installLocalStorage(t) {
  const values = new Map()
  const localStorage = {
    get length() { return values.size },
    clear() { values.clear() },
    getItem(key) { return values.has(key) ? values.get(key) : null },
    key(index) { return Array.from(values.keys())[index] ?? null },
    removeItem(key) { values.delete(key) },
    setItem(key, value) { values.set(key, String(value)) },
  }
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { localStorage },
  })
  t.after(() => { delete globalThis.window })
  return values
}

async function waitFor(predicate, timeoutMs = 1_000) {
  const deadline = Date.now() + timeoutMs
  while (!predicate()) {
    if (Date.now() >= deadline) throw new Error("Timed out waiting for persistence queue state")
    await sleep(5)
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
