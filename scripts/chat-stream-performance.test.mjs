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

test("retry or candidate switch prunes abandoned llm_generated tools and keeps subsequent rounds separate", () => {
  const coordinator = coordinatorModule.chatEventCoordinator
  const scopeId = scopeModule.chatAgentRuntimeScopeId(sceneId, rootAgentId, rootAgentId)
  const event = (seq, type, payload = {}) => ({
    seq,
    type,
    message_id: `msg-retry-${seq}`,
    stream_id: "stream-retry",
    created_at: new Date(Date.UTC(2026, 10, 24, 3, 24, 0, seq)).toISOString(),
    payload: { agent_instance_id: rootAgentId, ...payload },
    metadata: { agent_instance_id: rootAgentId },
  })

  coordinator.dispatchLiveEvents(sceneId, [
    event(401, "llm.request.started", { llm_call_id: "call-retry-1", llm_request_id: "call-retry-1:candidate-0:retry-0", candidate_index: 0 }),
    event(402, "llm.tool_call.started", { llm_call_id: "call-retry-1", llm_request_id: "call-retry-1:candidate-0:retry-0", tool_call_id: "call_abandoned", tool_name: "file_modify" }),
    event(403, "llm.request.failed", { llm_call_id: "call-retry-1", llm_request_id: "call-retry-1:candidate-0:retry-0", will_retry: true, error_message: "stream reset" }),
    event(404, "llm.request.started", { llm_call_id: "call-retry-1", llm_request_id: "call-retry-1:candidate-1:retry-0", candidate_index: 1, retry_index: 1 }),
    event(405, "llm.tool_call.started", { llm_call_id: "call-retry-1", llm_request_id: "call-retry-1:candidate-1:retry-0", tool_call_id: "call_real", tool_name: "file_modify" }),
    event(406, "llm.response.completed", { llm_call_id: "call-retry-1", llm_request_id: "call-retry-1:candidate-1:retry-0", tool_use_part_count: 1 }),
    event(407, "tool.call.started", { llm_call_id: "call-retry-1", tool_call_id: "call_real", tool_name: "file_modify" }),
    event(408, "tool.call.completed", { llm_call_id: "call-retry-1", tool_call_id: "call_real", tool_name: "file_modify", success: true }),
    event(409, "llm.request.started", { llm_call_id: "call-retry-2", llm_request_id: "call-retry-2:candidate-0:retry-0" }),
  ], rootAgentId)

  const messages = storeModule.useChatStore.getState().scenes[sceneId].agentRuntimeStates[scopeId].messages
  assert.equal(messages.length, 2)
  assert.equal(messages[0].status, "completed")
  const firstTools = messages[0].content.metadata.iterations[0].tools
  assert.deepEqual(firstTools.map((tool) => tool.tool_call_id), ["call_real"])
  assert.equal(firstTools[0].status, "completed")
  assert.equal(messages[1].content.metadata.execution_round, 2)

  const blocks = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId].allBlocks
  assert.deepEqual(blocks.map((block) => block.round), [1, 2])

  // Direct startsNewAttempt without an explicit llm.request.failed must also prune abandoned llm_generated tools.
  let directMeta = executionModule.normalizeExecutionProcessMetadata({})
  directMeta = executionModule.reduceExecutionProcessMetadata(directMeta, event(410, "llm.request.started", {
    llm_call_id: "call-direct-retry",
    llm_request_id: "req-direct-0",
  }))
  directMeta = executionModule.reduceExecutionProcessMetadata(directMeta, event(411, "llm.tool_call.started", {
    llm_call_id: "call-direct-retry",
    llm_request_id: "req-direct-0",
    tool_call_id: "call_stale_direct",
    tool_name: "file_read",
  }))
  directMeta = executionModule.reduceExecutionProcessMetadata(directMeta, event(412, "llm.request.started", {
    llm_call_id: "call-direct-retry",
    llm_request_id: "req-direct-1",
    retry_index: 1,
  }))
  assert.deepEqual(directMeta.iterations[0].tools, [])
})

test("new llm.request.started with distinct llm_call_id force-finalizes a stuck previous active execution bubble", () => {
  const coordinator = coordinatorModule.chatEventCoordinator
  const scopeId = scopeModule.chatAgentRuntimeScopeId(sceneId, rootAgentId, rootAgentId)
  const sinkCalls = []
  const event = (seq, type, payload = {}) => ({
    seq,
    type,
    message_id: `msg-stuck-${seq}`,
    stream_id: "stream-stuck",
    created_at: new Date(Date.UTC(2026, 10, 24, 4, 0, 0, seq)).toISOString(),
    payload: { agent_instance_id: rootAgentId, ...payload },
    metadata: { agent_instance_id: rootAgentId },
  })

  coordinator.setBubblePersistenceSink((targetSceneId, body, createdAt, label, messageId) => {
    sinkCalls.push({ targetSceneId, body, createdAt, label, messageId })
  })
  try {
    coordinator.dispatchLiveEvents(sceneId, [
      event(501, "llm.request.started", { llm_call_id: "call-stuck-1", llm_request_id: "req-stuck-1" }),
      event(502, "llm.response.completed", { llm_call_id: "call-stuck-1", llm_request_id: "req-stuck-1", tool_use_part_count: 1 }),
      event(503, "tool.call.started", { llm_call_id: "call-stuck-1", tool_call_id: "tool_never_finished", tool_name: "file_modify" }),
    ], rootAgentId)

    let blocks = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId].allBlocks
    assert.equal(blocks.length, 1)
    assert.equal(timelineStoreModule.isBlockRunning(blocks[0]), true)

    coordinator.dispatchLiveEvents(sceneId, [
      event(504, "llm.request.started", { llm_call_id: "call-next-2", llm_request_id: "req-next-2" }),
    ], rootAgentId)

    const messages = storeModule.useChatStore.getState().scenes[sceneId].agentRuntimeStates[scopeId].messages
    assert.equal(messages.length, 2)
    assert.equal(messages[0].status, "completed")
    assert.equal(messages[0].content.metadata.process_status, "completed")
    assert.equal(messages[0].content.metadata.iterations[0].tools[0].status, "completed")
    assert.equal(messages[1].content.metadata.execution_round, 2)

    const finalizedPersisted = sinkCalls.filter((call) => call.body.bubble_id === messages[0].id && call.label === "execution process bubble")
    assert.equal(finalizedPersisted.at(-1)?.body.status, "completed")

    const timelineScope = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId]
    assert.equal(timelineScope.allBlocks.length, 2)
    assert.equal(timelineStoreModule.isBlockRunning(timelineScope.allBlocks[0]), false)
    assert.deepEqual(timelineScope.blocks.map((block) => block.round), [1, 2])
    assert.equal(timelineScope.blocks.at(-1).iteration.llm.id, "llm-call-next-2")
  } finally {
    coordinator.setBubblePersistenceSink(null)
  }
})

test("multi-iteration legacy bubble exceeding timeline quota with pinned running blocks keeps latest tail and exact rounds", () => {
  const scopeId = scopeModule.chatAgentRuntimeScopeId(sceneId, rootAgentId, rootAgentId)
  const store = timelineStoreModule.useTimelineUiStore.getState()

  // 11 historical pinned running blocks occupying slots at the front.
  const pinnedHistory = Array.from({ length: 11 }, (_, idx) => ({
    kind: "execution",
    messageId: `execution-process-hist-${idx}:iter-hist-${idx}`,
    sourceMessageId: `execution-process-hist-${idx}`,
    createdAt: "2026-11-24T01:00:00.000Z",
    round: 1000 + idx,
    sortOrder: 100 + idx,
    iteration: {
      id: `iter-hist-${idx}`,
      index: 1,
      llm: { id: `llm-hist-${idx}`, status: "completed", label: "响应结束", responseStarted: true, thinkingStarted: false, thinkingCompleted: false, contentStarted: false, contentCompleted: false },
      tools: [{ toolCallId: `stuck-tool-${idx}`, toolName: "file_modify", title: "file_modify", status: "running", source: "llm_generated" }],
    },
  }))
  store.hydrateBlocks(scopeId, sceneId, rootAgentId, pinnedHistory, "hot")

  const makeLegacyIterations = (tailStatus, tailToolCount) =>
    Array.from({ length: 47 }, (_, idx) => ({
      id: `iteration-llm-llm-call-legacy-${idx}`,
      index: idx + 1,
      llm: {
        id: `llm-llm-call-legacy-${idx}`,
        status: idx === 46 ? tailStatus : "completed",
        label: idx === 46 ? "思考中..." : "响应结束",
        responseStarted: true,
        thinkingStarted: true,
        thinkingCompleted: idx !== 46,
        contentStarted: false,
        contentCompleted: false,
      },
      tools: idx === 0
        ? [{ toolCallId: "legacy-stuck-0", toolName: "file_modify", title: "file_modify", status: "running", source: "llm_generated" }]
        : idx === 46
          ? Array.from({ length: tailToolCount }, (__, tIdx) => ({
              toolCallId: `tail-tool-${tIdx}`,
              toolName: "file_read",
              title: "file_read",
              status: "running",
              source: "llm_generated",
            }))
          : [{ toolCallId: `done-tool-${idx}`, toolName: "file_read", title: "file_read", status: "completed" }],
    }))

  for (let delta = 0; delta < 30; delta += 1) {
    const tailStatus = delta === 0 ? "waiting" : "thinking"
    const tailToolCount = delta >= 15 ? 1 : 0
    store.upsertExecutionIterations(
      scopeId,
      sceneId,
      rootAgentId,
      "execution-process-message-legacy3438",
      "2026-11-24T03:24:20.000Z",
      makeLegacyIterations(tailStatus, tailToolCount),
      2745,
      "hot",
      3438,
    )

    const scope = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId]
    assert.equal(scope.allBlocks.length, 50)
    assert.equal(scope.allBlocks.at(-1).iteration.id, "iteration-llm-llm-call-legacy-46")
    assert.equal(scope.blocks.at(-1).iteration.id, "iteration-llm-llm-call-legacy-46")
    assert.equal(scope.blocks.at(-1).round, 2791)
    assert.equal(scope.blocks.at(-2).iteration.id, "iteration-llm-llm-call-legacy-45")
    assert.equal(scope.blocks.at(-2).round, 2790)
    assert.equal(scope.blockIndexByMessageId.size, 50)
    for (let idx = 0; idx < scope.allBlocks.length; idx += 1) {
      assert.equal(scope.blockIndexByMessageId.get(scope.allBlocks[idx].messageId), idx)
    }
  }
})
