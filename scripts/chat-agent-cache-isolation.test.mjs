import assert from "node:assert/strict"
import path from "node:path"
import { after, before, beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

let viteServer
let storeModule
let projectionModule
let runtimeConfigModule

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  storeModule = await viteServer.ssrLoadModule("/src/features/chat/model/chatStore.ts")
  projectionModule = await viteServer.ssrLoadModule("/src/features/chat/model/agentUiProjection.ts")
  runtimeConfigModule = await viteServer.ssrLoadModule("/src/features/chat/runtime/runtimeConfig.ts")
})

beforeEach(() => {
  storeModule.useChatStore.getState().clearAllScenes()
})

after(async () => {
  await viteServer?.close()
})

function agentInstance(instanceId, definitionId) {
  return {
    instance_id: instanceId,
    agent_definition_id: definitionId,
    status: "running",
    released: false,
    pending_user_message_count: 0,
    pending_user_messages: [],
  }
}

function chatBubble({ id, sortOrder, seq, createdAt, text, agentInstanceId }) {
  return {
    bubble_id: id,
    scene_id: "fixture-scene",
    agent_instance_id: agentInstanceId,
    task_id: null,
    conversation_id: null,
    role: "agent",
    status: "completed",
    text,
    text_format: "markdown",
    channel: "web",
    client_message_id: null,
    backend_message_id: null,
    pending_message_id: null,
    interaction_options: [],
    interaction_state: "none",
    selected_option_id: null,
    sort_order: sortOrder,
    created_at: createdAt,
    updated_at: createdAt,
    metadata: {
      bubble_kind: "agent_result",
      communication_message_id: `event-${seq}`,
      communication_seq: seq,
    },
  }
}

function openMultiAgentScene(sceneId, rootAgentId, childAgentIds) {
  const store = storeModule.useChatStore
  store.getState().openScene(sceneId, sceneId)
  store.getState().setRootAgentInstanceId(sceneId, rootAgentId)
  store.getState().setSceneAgentInventory(
    sceneId,
    [
      agentInstance(rootAgentId, "Software-Engineering"),
      ...childAgentIds.map((id, index) => agentInstance(id, `Child-${index}`)),
    ],
    [],
    rootAgentId,
    rootAgentId,
  )
  return store
}

function hydrateAgentBubbles(store, sceneId, agentInstanceId, count, startSortOrder) {
  const bubbles = Array.from({ length: count }, (_, index) => chatBubble({
    id: `${agentInstanceId}-msg-${index + 1}`,
    sortOrder: startSortOrder + index,
    seq: startSortOrder + index,
    createdAt: new Date(Date.UTC(2026, 6, 17, 1, 0, index)).toISOString(),
    text: `${agentInstanceId} #${index + 1}`,
    agentInstanceId,
  }))
  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId,
    bubbles,
  }], { mode: "baseline" })
}

test("scene switch to warm must not wipe root agent messages while later agents remain", () => {
  const sceneA = "scene-a-root-preserve"
  const sceneB = "scene-b-background"
  const rootAgentId = "agent-se-root"
  const childAgentIds = ["agent-dev-1", "agent-ops-1", "agent-dev-2", "agent-req-1", "agent-dev-3"]
  const store = openMultiAgentScene(sceneA, rootAgentId, childAgentIds)

  // root first, then children — reproduces the old flatten order where root sits at the head.
  hydrateAgentBubbles(store, sceneA, rootAgentId, 12, 1)
  let sort = 100
  for (const childId of childAgentIds) {
    hydrateAgentBubbles(store, sceneA, childId, 30, sort)
    sort += 30
  }

  const beforeRoot = projectionModule.buildAgentConversationProjection(
    store.getState().scenes[sceneA],
    sceneA,
    rootAgentId,
  )
  assert.equal(beforeRoot.visibleMessages.length, 12)

  // Open another scene so scene A becomes warm and runs cache normalization.
  store.getState().openScene(sceneB, "Other scene")
  assert.notEqual(store.getState().activeSceneId, sceneA)

  const afterRoot = projectionModule.buildAgentConversationProjection(
    store.getState().scenes[sceneA],
    sceneA,
    rootAgentId,
  )
  assert.equal(
    afterRoot.visibleMessages.length,
    12,
    "root agent messages must survive warm scene cache normalization",
  )
  assert.equal(afterRoot.visibleIdentityKey, beforeRoot.visibleIdentityKey)

  for (const childId of childAgentIds) {
    const childProjection = projectionModule.buildAgentConversationProjection(
      store.getState().scenes[sceneA],
      sceneA,
      childId,
    )
    assert.equal(childProjection.visibleMessages.length, 30)
  }

  // Switch back: still no wipe.
  store.getState().setActiveScene(sceneA)
  const backRoot = projectionModule.buildAgentConversationProjection(
    store.getState().scenes[sceneA],
    sceneA,
    rootAgentId,
  )
  assert.equal(backRoot.visibleMessages.length, 12)
})

test("hot/warm limits apply per agent, not as a shared scene-wide quota", () => {
  const sceneId = "scene-per-agent-quota"
  const rootAgentId = "agent-root-quota"
  const heavyChildId = "agent-heavy-child"
  const store = openMultiAgentScene(sceneId, rootAgentId, [heavyChildId])

  const warmLimit = runtimeConfigModule.MAX_WARM_MESSAGES
  const hotLimit = runtimeConfigModule.MAX_HOT_MESSAGES

  hydrateAgentBubbles(store, sceneId, rootAgentId, 20, 1)
  // Child alone exceeds warm, and together with root exceeds old scene-global warm=100.
  hydrateAgentBubbles(store, sceneId, heavyChildId, warmLimit + 40, 1000)

  // Force warm normalization via another active scene.
  store.getState().openScene("scene-other-quota", "other")

  const rootProjection = projectionModule.buildAgentConversationProjection(
    store.getState().scenes[sceneId],
    sceneId,
    rootAgentId,
  )
  const childProjection = projectionModule.buildAgentConversationProjection(
    store.getState().scenes[sceneId],
    sceneId,
    heavyChildId,
  )

  assert.equal(rootProjection.visibleMessages.length, 20, "root must not be trimmed by child traffic")
  assert.equal(
    childProjection.visibleMessages.length,
    warmLimit,
    "only the overflowing agent is trimmed to its own warm limit",
  )

  // Active/hot path also trims only the overflowing agent.
  store.getState().setActiveScene(sceneId)
  hydrateAgentBubbles(store, sceneId, heavyChildId, hotLimit + 10, 5000)
  store.getState().applySceneCachePolicy()

  const rootHot = projectionModule.buildAgentConversationProjection(
    store.getState().scenes[sceneId],
    sceneId,
    rootAgentId,
  )
  const childHot = projectionModule.buildAgentConversationProjection(
    store.getState().scenes[sceneId],
    sceneId,
    heavyChildId,
  )
  assert.equal(rootHot.visibleMessages.length, 20)
  assert.ok(childHot.visibleMessages.length <= hotLimit)
})

test("cold eviction marks agent needs_hydration without affecting other agents", () => {
  const sceneId = "scene-cold-evict"
  const rootAgentId = "agent-root-cold"
  const childAgentId = "agent-child-cold"
  const store = openMultiAgentScene(sceneId, rootAgentId, [childAgentId])

  hydrateAgentBubbles(store, sceneId, rootAgentId, 5, 1)
  hydrateAgentBubbles(store, sceneId, childAgentId, 5, 100)

  // Manually force cold tier + normalization to exercise limit<=0 path.
  store.setState((state) => {
    const existing = state.scenes[sceneId]
    return {
      scenes: {
        ...state.scenes,
        [sceneId]: {
          ...existing,
          cacheTier: "cold",
          lastActivatedAt: Date.now() - runtimeConfigModule.COLD_AFTER_INACTIVE_MS - 1,
        },
      },
      activeSceneId: null,
    }
  })
  store.getState().applySceneCachePolicy()

  const scene = store.getState().scenes[sceneId]
  const rootState = scene.agentRuntimeStates[`${sceneId}:${rootAgentId}`]
  const childState = scene.agentRuntimeStates[`${sceneId}:${childAgentId}`]
  assert.equal(rootState.retainedMessageCount, 0)
  assert.equal(childState.retainedMessageCount, 0)
  assert.equal(rootState.hydrationState, "needs_hydration")
  assert.equal(childState.hydrationState, "needs_hydration")
  assert.ok(rootState.messageCount >= 5)
  assert.ok(childState.messageCount >= 5)

  const needing = storeModule.listAgentScopesNeedingHydration(scene)
  assert.equal(needing.length, 2)
})
