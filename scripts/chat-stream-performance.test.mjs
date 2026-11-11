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
let executionModule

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
  executionModule = await viteServer.ssrLoadModule("/src/features/chat/runtime/executionProcess.ts")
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

test("adjacent LLM phase markers share one projection while preserving final metadata and persistence boundaries", () => {
  const coordinator = coordinatorModule.chatEventCoordinator
  const originalAppendProjectedMessage = storeModule.useChatStore.getState().appendProjectedMessage
  let projectedMessageCount = 0
  const sinkCalls = []
  const events = []
  const event = (seq, type, payload = {}) => ({
    seq,
    type,
    message_id: `msg-phase-${seq}`,
    stream_id: "stream-phase",
    created_at: new Date(Date.UTC(2026, 6, 20, 12, 0, 0, seq)).toISOString(),
    payload: { agent_instance_id: rootAgentId, llm_call_id: "call-phase", llm_request_id: "req-phase", ...payload },
    metadata: { agent_instance_id: rootAgentId },
  })
  events.push(event(301, "llm.request.started"))
  for (let index = 0; index < 20; index += 1) {
    events.push(event(302 + index * 2, "llm.content.started", { part_id: index }))
    events.push(event(303 + index * 2, "llm.content.completed", { part_id: index, text: `part-${index}` }))
  }
  storeModule.useChatStore.setState({
    appendProjectedMessage: (...args) => {
      projectedMessageCount += 1
      originalAppendProjectedMessage(...args)
    },
  })
  coordinator.setBubblePersistenceSink((targetSceneId, body, createdAt, label, messageId) => {
    sinkCalls.push({ targetSceneId, body, createdAt, label, messageId })
  })
  try {
    coordinator.dispatchLiveEvents(sceneId, events, rootAgentId)
    assert.equal(projectedMessageCount, 2, "request start and the 40-marker phase group must project once each")
    assert.equal(sinkCalls.length, 2)
    assert.deepEqual(sinkCalls.map((call) => call.label), [
      "execution process bubble",
      "execution process delta",
    ])
    let expected = executionModule.normalizeExecutionProcessMetadata({})
    for (const item of events) expected = executionModule.reduceExecutionProcessMetadata(expected, item)
    assert.deepEqual(sinkCalls[1].body.metadata.iterations, expected.iterations)
    assert.equal(sinkCalls[1].body.metadata.communication_seq, 341)
    assert.equal(sinkCalls[1].body.backend_message_id, "msg-phase-341")
    const scopeId = scopeModule.chatAgentRuntimeScopeId(sceneId, rootAgentId, rootAgentId)
    assert.equal(coordinator.getScopeWatermark(scopeId).lastAppliedSceneSeq, 341)
    assert.equal(timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId].allBlocks.length, 1)

    coordinator.dispatchLiveEvents(sceneId, [event(342, "llm.response.completed")], rootAgentId)
    assert.equal(projectedMessageCount, 3)
    assert.equal(sinkCalls.length, 3)
    assert.equal(sinkCalls[2].label, "execution process bubble")
    assert.equal(sinkCalls[2].body.status, "completed")
    assert.equal(coordinator.getScopeWatermark(scopeId).lastAppliedSceneSeq, 342)
  } finally {
    coordinator.setBubblePersistenceSink(null)
    storeModule.useChatStore.setState({ appendProjectedMessage: originalAppendProjectedMessage })
  }
})

test("continued history keeps new live execution at the tail through ACK and advances rounds", () => {
  const coordinator = coordinatorModule.chatEventCoordinator
  const scopeId = scopeModule.chatAgentRuntimeScopeId(sceneId, rootAgentId, rootAgentId)
  coordinator.setSceneTransportGeneration(sceneId, { streamId: "stream-continued" })
  const historicalExecution = (sortOrder, round, communicationSeq) => ({
    bubble_id: `execution-history-${round}`,
    scene_id: sceneId,
    agent_instance_id: rootAgentId,
    task_id: "task-history",
    conversation_id: "conversation-history",
    role: "agent",
    status: "completed",
    text: `history ${round}`,
    text_format: "plain_text",
    channel: "tool",
    client_message_id: null,
    backend_message_id: `history-message-${round}`,
    pending_message_id: null,
    interaction_options: [],
    interaction_state: "none",
    selected_option_id: null,
    sort_order: sortOrder,
    created_at: `2026-11-11T07:2${round - 221}:00.000Z`,
    updated_at: `2026-11-11T07:2${round - 221}:00.000Z`,
    metadata: {
      bubble_kind: "execution_process",
      process_status: "completed",
      execution_round: round,
      execution_round_end: round,
      communication_seq: communicationSeq,
      iterations: [{
        id: `iteration-history-${round}`,
        index: 1,
        llm: {
          id: `llm-history-${round}`,
          status: "completed",
          communication_message_id: `history-message-${round}`,
          communication_seq: communicationSeq,
        },
        tools: [],
      }],
    },
  })
  const generation = coordinator.beginHydration(scopeId)
  coordinator.dispatchBaselineHydration(sceneId, [{
    agentInstanceId: rootAgentId,
    bubbles: [historicalExecution(2623, 221, 2025), historicalExecution(2628, 226, 2090)],
  }], generation, rootAgentId, "hot", { maxSeq: 0 })

  const liveEvent = (seq, type, payload = {}) => ({
    seq,
    type,
    message_id: `msg-live-${seq}`,
    stream_id: "stream-continued",
    created_at: `2026-11-11T09:02:${String(seq % 60).padStart(2, "0")}.000Z`,
    payload: { agent_instance_id: rootAgentId, ...payload },
    metadata: { agent_instance_id: rootAgentId },
  })
  coordinator.dispatchLiveEvents(sceneId, [
    liveEvent(373, "agent.assistant.message.received", {
      text: "new left-side answer",
      frontend_message: { text: "new left-side answer", text_format: "markdown" },
    }),
    liveEvent(375, "llm.request.started", { llm_call_id: "call-new-1", llm_request_id: "req-new-1" }),
  ], rootAgentId)

  const runtimeMessages = () => storeModule.useChatStore.getState().scenes[sceneId].agentRuntimeStates[scopeId].messages
  assert.equal(runtimeMessages().at(-1).id, "execution-process-msg-live-375")
  assert.equal(runtimeMessages().at(-1).content.metadata.chat_bubble_sort_order, 0)
  assert.equal(runtimeMessages().at(-1).content.metadata.communication_seq, 375)
  assert.equal(coordinator.getScopeWatermark(scopeId).lastSortOrder, 2628)
  const conversation = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
  assert.equal(conversation.messages.at(-1).id, "msg-live-373")
  let blocks = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId].allBlocks
  assert.equal(blocks.at(-1).sourceMessageId, "execution-process-msg-live-375")
  assert.equal(blocks.at(-1).round, 227)
  assert.equal(blocks.at(-1).sortOrder, 0)

  const firstExecution = runtimeMessages().find((message) => message.id === "execution-process-msg-live-375")
  coordinator.dispatchIncrementalBubbles(sceneId, [{
    agentInstanceId: rootAgentId,
    bubbles: [{
      bubble_id: firstExecution.id,
      scene_id: sceneId,
      agent_instance_id: rootAgentId,
      task_id: null,
      conversation_id: null,
      role: "agent",
      status: firstExecution.status,
      text: firstExecution.content.text,
      text_format: "plain_text",
      channel: "tool",
      client_message_id: null,
      backend_message_id: "msg-live-375",
      pending_message_id: null,
      interaction_options: [],
      interaction_state: "none",
      selected_option_id: null,
      sort_order: 2666,
      created_at: firstExecution.createdAt,
      updated_at: firstExecution.createdAt,
      metadata: firstExecution.content.metadata,
    }],
  }], rootAgentId)
  const acknowledged = runtimeMessages().find((message) => message.id === firstExecution.id)
  assert.equal(acknowledged.content.metadata.chat_bubble_sort_order, 2666)
  blocks = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId].allBlocks
  assert.equal(blocks.at(-1).sourceMessageId, firstExecution.id)
  assert.equal(blocks.at(-1).sortOrder, 2666)

  coordinator.dispatchLiveEvents(sceneId, [
    liveEvent(377, "llm.content.started", { llm_call_id: "call-new-1", llm_request_id: "req-new-1", part_id: 1 }),
  ], rootAgentId)
  assert.equal(runtimeMessages().find((message) => message.id === firstExecution.id).content.metadata.chat_bubble_sort_order, 2666)
  blocks = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId].allBlocks
  assert.equal(blocks.at(-1).sortOrder, 2666)
  coordinator.dispatchLiveEvents(sceneId, [
    liveEvent(378, "llm.response.completed", { llm_call_id: "call-new-1", llm_request_id: "req-new-1" }),
  ], rootAgentId)

  coordinator.dispatchLiveEvents(sceneId, [
    liveEvent(383, "llm.request.started", { llm_call_id: "call-new-2", llm_request_id: "req-new-2" }),
  ], rootAgentId)
  assert.equal(runtimeMessages().at(-1).id, "execution-process-msg-live-383")
  assert.equal(runtimeMessages().at(-1).content.metadata.execution_round, 228)
  assert.equal(runtimeMessages().at(-1).content.metadata.chat_bubble_sort_order, 0)
  blocks = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId].allBlocks
  assert.equal(blocks.at(-1).sourceMessageId, "execution-process-msg-live-383")
  assert.equal(blocks.at(-1).round, 228)

  coordinator.dispatchLiveEvents(sceneId, [
    liveEvent(390, "agent.task.completed", { task_id: "task-new", conversation_id: "conversation-new" }),
  ], rootAgentId)
  assert.equal(runtimeMessages().at(-1).content.metadata.chat_bubble_sort_order, 0)
  blocks = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId].allBlocks
  assert.equal(blocks.at(-1).kind, "task_boundary")
  assert.equal(blocks.at(-1).sortOrder, 0)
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
