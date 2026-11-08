import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

let viteServer
let agentRules
let timelineUiStore
let chatStoreModule

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  agentRules = await viteServer.ssrLoadModule("/src/features/chat/model/agentPanelRules.ts")
  timelineUiStore = await viteServer.ssrLoadModule("/src/features/chat/model/timelineUiStore.ts")
  chatStoreModule = await viteServer.ssrLoadModule("/src/features/chat/model/chatStore.ts")
})

after(async () => {
  await viteServer?.close()
})

test("effectiveAgentPanelStatus forces running status when isExecuting is true unless status is terminal", () => {
  const root = { instance_id: "root-1", status: "ready" }
  assert.equal(agentRules.effectiveAgentPanelStatus(root, "root-1", [], false), "ready")
  assert.equal(agentRules.effectiveAgentPanelStatus(root, "root-1", [], true), "running")

  const paused = { instance_id: "root-1", status: "paused" }
  assert.equal(agentRules.effectiveAgentPanelStatus(paused, "root-1", [], true), "running")

  for (const terminalStatus of ["completed", "failed", "cancelled", "released"]) {
    const term = { instance_id: "child-1", status: terminalStatus }
    assert.equal(agentRules.effectiveAgentPanelStatus(term, "root-1", [], true), terminalStatus)
  }
})

test("isBlockRunning detects active thinking, waiting, and executing iterations", () => {
  const { isBlockRunning } = timelineUiStore
  assert.equal(isBlockRunning({ kind: "task_boundary" }), false)
  assert.equal(isBlockRunning({
    kind: "iteration",
    iteration: {
      llm: { status: "thinking" },
      tools: [],
    },
  }), true)
  assert.equal(isBlockRunning({
    kind: "iteration",
    iteration: {
      llm: { status: "completed" },
      tools: [{ status: "running" }],
    },
  }), true)
  assert.equal(isBlockRunning({
    kind: "iteration",
    iteration: {
      llm: { status: "completed" },
      tools: [{ status: "completed" }],
    },
  }), false)
})

test("chatStore prevents incoming ready or paused snapshots from overwriting running status", () => {
  const { useChatStore } = chatStoreModule
  const sceneId = "test-scene-regression"

  useChatStore.getState().setAgentInstance(sceneId, {
    instance_id: "inst-1",
    status: "running",
  })
  assert.equal(useChatStore.getState().scenes[sceneId]?.agentInstances["inst-1"]?.status, "running")

  useChatStore.getState().setAgentInstance(sceneId, {
    instance_id: "inst-1",
    status: "ready",
  })
  assert.equal(useChatStore.getState().scenes[sceneId]?.agentInstances["inst-1"]?.status, "running")

  useChatStore.getState().setAgentInstance(sceneId, {
    instance_id: "inst-1",
    status: "paused",
  })
  assert.equal(useChatStore.getState().scenes[sceneId]?.agentInstances["inst-1"]?.status, "running")

  useChatStore.getState().setAgentInstance(sceneId, {
    instance_id: "inst-1",
    status: "completed",
  })
  assert.equal(useChatStore.getState().scenes[sceneId]?.agentInstances["inst-1"]?.status, "completed")
})
