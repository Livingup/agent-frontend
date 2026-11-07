import assert from "node:assert/strict"
import path from "node:path"
import { after, before, beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const sceneId = "scene-stream-performance"
const rootAgentId = "agent-stream-performance"

let viteServer
let storeModule
let coordinatorModule
let timelineStoreModule
let conversationStoreModule
let scopeModule
let projectionModule

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  storeModule = await viteServer.ssrLoadModule("/src/features/chat/model/chatStore.ts")
  coordinatorModule = await viteServer.ssrLoadModule("/src/features/chat/runtime/chatEventCoordinator.ts")
  timelineStoreModule = await viteServer.ssrLoadModule("/src/features/chat/model/timelineUiStore.ts")
  conversationStoreModule = await viteServer.ssrLoadModule("/src/features/chat/model/conversationUiStore.ts")
  scopeModule = await viteServer.ssrLoadModule("/src/features/chat/model/chatAgentScope.ts")
  projectionModule = await viteServer.ssrLoadModule("/src/features/chat/hooks/useAgentUiProjection.ts")
})

beforeEach(() => {
  storeModule.useChatStore.getState().clearAllScenes()
  conversationStoreModule.useConversationUiStore.getState().clearAll()
  timelineStoreModule.useTimelineUiStore.getState().clearAll()
  coordinatorModule.chatEventCoordinator.clearAll()
  const store = storeModule.useChatStore.getState()
  store.openScene(sceneId, "Stream performance")
  store.setRootAgentInstanceId(sceneId, rootAgentId)
  store.setAgentInstance(sceneId, {
    instance_id: rootAgentId,
    agent_definition_id: "Software-Engineering",
    status: "running",
    released: false,
    pending_user_message_count: 0,
    pending_user_messages: [],
  })
})

after(async () => {
  await viteServer?.close()
})

test("one live transport batch commits canonical events in one Store transaction", () => {
  const coordinator = coordinatorModule.chatEventCoordinator
  const originalAppendEvents = storeModule.useChatStore.getState().appendEvents
  let appendEventsCalls = 0
  storeModule.useChatStore.setState({
    appendEvents: (targetSceneId, events) => {
      appendEventsCalls += 1
      originalAppendEvents(targetSceneId, events)
    },
  })
  const event = (seq, type, payload = {}) => ({
    seq,
    type,
    message_id: `msg-batch-${seq}`,
    stream_id: "stream-batch",
    created_at: `2026-07-20T11:00:0${seq - 200}.000Z`,
    payload: { agent_instance_id: rootAgentId, llm_request_id: "req-batch", ...payload },
    metadata: { agent_instance_id: rootAgentId },
  })
  try {
    coordinator.dispatchLiveEvents(sceneId, [
      event(201, "llm.request.started"),
      event(202, "llm.content.delta", { delta: "Hello " }),
      event(203, "llm.content.delta", { delta: "batch" }),
    ], rootAgentId)
  } finally {
    storeModule.useChatStore.setState({ appendEvents: originalAppendEvents })
  }

  assert.equal(appendEventsCalls, 1)
  assert.equal(coordinator.getSceneAppliedCursor(sceneId), 203)
  assert.equal(storeModule.useChatStore.getState().scenes[sceneId].lastSeq, 203)
  const scopeId = scopeModule.chatAgentRuntimeScopeId(sceneId, rootAgentId, rootAgentId)
  assert.equal(coordinator.getScopeWatermark(scopeId).lastAppliedSceneSeq, 203)
  assert.equal(timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId].allBlocks.length, 1)
})

test("terminal selector subscribes only to the stable terminalSessions reference", () => {
  const scopeId = scopeModule.chatAgentRuntimeScopeId(sceneId, rootAgentId, rootAgentId)
  const before = projectionModule.selectAgentTerminalProjectionSnapshot(
    storeModule.useChatStore.getState(), sceneId, rootAgentId,
  )
  const scene = storeModule.useChatStore.getState().scenes[sceneId]
  const runtimeState = scene.agentRuntimeStates[scopeId]
  storeModule.useChatStore.setState((state) => ({
    scenes: {
      ...state.scenes,
      [sceneId]: {
        ...scene,
        agentRuntimeStates: {
          ...scene.agentRuntimeStates,
          [scopeId]: { ...runtimeState, retainedMessageCount: runtimeState.retainedMessageCount + 1 },
        },
      },
    },
  }))
  const after = projectionModule.selectAgentTerminalProjectionSnapshot(
    storeModule.useChatStore.getState(), sceneId, rootAgentId,
  )

  assert.equal(after.terminalSessions, before.terminalSessions)
  assert.equal("runtimeState" in after, false)
})
