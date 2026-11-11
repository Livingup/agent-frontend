import assert from "node:assert/strict"
import path from "node:path"
import { after, before, beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const FIXTURE_AGENT_INSTANCE_ID = "agent-projection-fixture"

let viteServer
let storeModule
let projectionModule
let panelUiStoreModule
let executionProcessModule
let timelineModule

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  storeModule = await viteServer.ssrLoadModule("/src/features/chat/model/chatStore.ts")
  projectionModule = await viteServer.ssrLoadModule("/src/features/chat/model/agentUiProjection.ts")
  panelUiStoreModule = await viteServer.ssrLoadModule("/src/features/chat/model/chatPanelUiStore.ts")
  executionProcessModule = await viteServer.ssrLoadModule("/src/features/chat/runtime/executionProcess.ts")
  timelineModule = await viteServer.ssrLoadModule("/src/features/chat/model/timelineUiStore.ts")
})

beforeEach(() => {
  storeModule.useChatStore.getState().clearAllScenes()
  panelUiStoreModule.useChatPanelUiStore.setState({ conversationScrollStates: {} })
  timelineModule.useTimelineUiStore.getState().clearAll()
})

after(async () => {
  await viteServer?.close()
})

test("optimistic user keeps one stable identity and visual slot through local hydrate, ACK, reconnect, and scroll state writes", () => {
  const sceneId = "scene-order"
  const agentInstanceId = FIXTURE_AGENT_INSTANCE_ID
  const clientMessageId = "client-21-19"
  const store = storeModule.useChatStore
  store.getState().openScene(sceneId, "Ordering regression")
  store.getState().setRootAgentInstanceId(sceneId, agentInstanceId)

  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId: FIXTURE_AGENT_INSTANCE_ID,
    bubbles: [chatBubble({
      id: "durable-before",
      sortOrder: 10,
      seq: 3400,
      createdAt: "2026-07-14T20:00:00.000Z",
      text: "before",
    })],
  }], { mode: "baseline" })

  store.getState().appendUserMessage(sceneId, agentInstanceId, "21:19 user", clientMessageId)
  const optimisticProjection = conversationProjection(sceneId)
  const optimisticIdentity = projectionModule.conversationProjectionMessageIdentity(
    optimisticProjection.visibleMessages.find((message) => message.clientMessageId === clientMessageId),
  )
  assert.deepEqual(optimisticProjection.visibleMessages.map((message) => message.id), [
    "durable-before",
    `user-${clientMessageId}`,
  ])

  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId: FIXTURE_AGENT_INSTANCE_ID,
    bubbles: [chatBubble({
      id: "accepted-user-event",
      role: "user",
      status: "accepted",
      sortOrder: 0,
      seq: 3500,
      createdAt: "2026-07-14T21:19:38.000Z",
      text: "21:19 user",
      clientMessageId,
      backendMessageId: "backend-user-21-19",
      bubbleKind: "user_message",
    })],
  }])

  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId: FIXTURE_AGENT_INSTANCE_ID,
    bubbles: [chatBubble({
      id: "later-result",
      sortOrder: 0,
      seq: 3600,
      createdAt: "2026-07-14T23:56:33.000Z",
      text: "later local result",
    })],
  }])
  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId: FIXTURE_AGENT_INSTANCE_ID,
    bubbles: [chatBubble({
      id: "later-result",
      sortOrder: 20,
      seq: 3600,
      createdAt: "2026-07-14T23:56:33.000Z",
      text: "later durable result",
    })],
  }])

  const afterAck = conversationProjection(sceneId)
  assert.deepEqual(afterAck.visibleMessages.map((message) => message.id), [
    "durable-before",
    "accepted-user-event",
    "later-result",
  ])
  assert.equal(afterAck.visibleMessages.filter((message) => message.clientMessageId === clientMessageId).length, 1)
  assert.equal(
    projectionModule.conversationProjectionMessageIdentity(
      afterAck.visibleMessages.find((message) => message.clientMessageId === clientMessageId),
    ),
    optimisticIdentity,
  )

  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId: FIXTURE_AGENT_INSTANCE_ID,
    bubbles: [
      chatBubble({ id: "later-result", sortOrder: 20, seq: 3600, createdAt: "2026-07-14T23:56:33.000Z", text: "later durable result" }),
      chatBubble({ id: "durable-before", sortOrder: 10, seq: 3400, createdAt: "2026-07-14T20:00:00.000Z", text: "before" }),
      chatBubble({
        id: "accepted-user-event",
        role: "user",
        status: "accepted",
        sortOrder: 15,
        seq: 3500,
        createdAt: "2026-07-14T21:19:38.000Z",
        text: "21:19 user",
        clientMessageId,
        backendMessageId: "backend-user-21-19",
        bubbleKind: "user_message",
      }),
    ],
  }], { mode: "baseline" })

  const afterReconnect = conversationProjection(sceneId)
  const beforeScrollIdentitySequence = afterReconnect.visibleMessages.map(projectionModule.conversationProjectionMessageIdentity)
  assert.deepEqual(afterReconnect.visibleMessages.map((message) => message.id), [
    "durable-before",
    "accepted-user-event",
    "later-result",
  ])

  panelUiStoreModule.useChatPanelUiStore.getState().patchConversationScrollState(afterReconnect.scopeId, {
    isAtBottom: false,
    topMessageIdentity: optimisticIdentity,
  })
  panelUiStoreModule.useChatPanelUiStore.getState().patchConversationScrollState(afterReconnect.scopeId, {
    isAtBottom: true,
  })
  assert.deepEqual(
    conversationProjection(sceneId).visibleMessages.map(projectionModule.conversationProjectionMessageIdentity),
    beforeScrollIdentitySequence,
  )
})

test("older communication snapshot cannot overwrite a newer hydrated bubble", () => {
  const sceneId = "scene-stale"
  const store = storeModule.useChatStore
  store.getState().openScene(sceneId, "Stale ACK")
  store.getState().setRootAgentInstanceId(sceneId, FIXTURE_AGENT_INSTANCE_ID)
  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId: FIXTURE_AGENT_INSTANCE_ID,
    bubbles: [chatBubble({ id: "same-bubble", sortOrder: 0, seq: 500, text: "new snapshot" })],
  }])
  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId: FIXTURE_AGENT_INSTANCE_ID,
    bubbles: [chatBubble({ id: "same-bubble", sortOrder: 99, seq: 400, text: "stale ACK" })],
  }])

  const message = conversationProjection(sceneId).visibleMessages[0]
  assert.equal(message.content.text, "new snapshot")
  assert.equal(message.content.metadata.communication_seq, 500)
  assert.equal(message.content.metadata.chat_bubble_sort_order, 0)

  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId: FIXTURE_AGENT_INSTANCE_ID,
    bubbles: [chatBubble({ id: "same-bubble", sortOrder: 50, seq: 600, text: "current durable" })],
  }])
  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId: FIXTURE_AGENT_INSTANCE_ID,
    bubbles: [chatBubble({ id: "same-bubble", sortOrder: 99, seq: 500, text: "older durable" })],
  }])
  const durableMessage = conversationProjection(sceneId).visibleMessages[0]
  assert.equal(durableMessage.content.text, "current durable")
  assert.equal(durableMessage.content.metadata.communication_seq, 600)
  assert.equal(durableMessage.content.metadata.chat_bubble_sort_order, 50)
})

test("old Outbox snapshots wait for ACK and durable incremental inserts preserve canonical and Timeline order", () => {
  const latestBubble = chatBubble({
    id: "round-646", sortOrder: 950, seq: 950, text: "latest",
    createdAt: "2026-11-10T11:37:14.000Z", bubbleKind: "execution_process",
    metadata: { execution_round: 646 },
  })
  const oldLocal = chatBubble({
    id: "round-44", sortOrder: 0, seq: 146, text: "old pending",
    createdAt: "2026-11-09T13:08:42.000Z", bubbleKind: "execution_process",
    metadata: { execution_round: 44 },
  })
  const latestMessage = chatMessageFromBubble(latestBubble)
  assert.equal(storeModule.shouldHydrateLocalOutboxSnapshot([latestMessage], oldLocal), false)
  assert.equal(storeModule.shouldHydrateLocalOutboxSnapshot([latestMessage], chatBubble({
    id: "round-647", sortOrder: 0, seq: 2, text: "new pending", bubbleKind: "execution_process",
    createdAt: "2026-11-10T11:38:00.000Z",
  })), true)
  assert.equal(storeModule.shouldHydrateLocalOutboxSnapshot([latestMessage], chatBubble({
    id: "new-local-user", role: "user", sortOrder: 0, seq: 0, text: "offline local user",
  })), true)

  const oldAck = { ...oldLocal, sort_order: 146 }
  const merged = storeModule.mergeHydratedMessages([latestMessage], [chatMessageFromBubble(oldAck)], "incremental")
  assert.deepEqual(merged.map((message) => message.id), ["round-44", "round-646"])

  const store = timelineModule.useTimelineUiStore.getState()
  const iteration = (id) => ({ id, index: 1, llm: { status: "completed" }, tools: [] })
  store.upsertExecutionIterations(
    "scope-order", "scene-order", FIXTURE_AGENT_INSTANCE_ID,
    "round-646", latestBubble.created_at, [iteration("iter-646")], 646, "hot", 950,
  )
  timelineModule.useTimelineUiStore.getState().upsertExecutionIterations(
    "scope-order", "scene-order", FIXTURE_AGENT_INSTANCE_ID,
    "round-44", oldLocal.created_at, [iteration("iter-44")], 44, "hot", 146,
  )
  timelineModule.useTimelineUiStore.getState().appendTaskBoundaryBlock(
    "scope-order", "scene-order", FIXTURE_AGENT_INSTANCE_ID, "task-after-646",
    "2026-11-10T11:38:00.000Z",
    { status: "completed", completedAt: "2026-11-10T11:38:00.000Z", label: "完成" }, "hot", 951,
  )
  timelineModule.useTimelineUiStore.getState().upsertExecutionIterations(
    "scope-order", "scene-order", FIXTURE_AGENT_INSTANCE_ID,
    "round-after-boundary", "2026-11-10T11:39:00.000Z", [iteration("iter-new-round")], 1, "hot", 952,
  )
  const blocks = timelineModule.useTimelineUiStore.getState().scopes["scope-order"].allBlocks
  assert.deepEqual(blocks.map((block) => block.kind === "execution" ? block.round : 0), [44, 646, 0, 1])
  assert.deepEqual(blocks.map((block) => block.sortOrder), [146, 950, 951, 952])
})

test("ACK repositions an existing live bubble and Timeline block when durable order changes", () => {
  const before = chatMessageFromBubble(chatBubble({ id: "before-100", sortOrder: 100, seq: 100 }) )
  const misplaced = chatMessageFromBubble(chatBubble({
    id: "execution-process-live", sortOrder: 375, seq: 375, bubbleKind: "execution_process",
    metadata: { execution_round: 227 },
  }))
  const latest = chatMessageFromBubble(chatBubble({ id: "latest-950", sortOrder: 950, seq: 950 }) )
  const optimistic = chatMessageFromBubble(chatBubble({ id: "optimistic-zero", sortOrder: 0, seq: 380 }) )
  const acknowledged = chatMessageFromBubble(chatBubble({
    id: "execution-process-live", sortOrder: 2666, seq: 375, bubbleKind: "execution_process",
    metadata: { execution_round: 227 },
  }))
  const merged = storeModule.mergeHydratedMessages([before, misplaced, latest, optimistic], [acknowledged], "incremental")
  assert.deepEqual(merged.map((message) => message.id), [
    "before-100", "latest-950", "execution-process-live", "optimistic-zero",
  ])

  const scopeId = "scope-ack-reorder"
  const iteration = (id) => ({ id, index: 1, llm: { status: "completed" }, tools: [] })
  const upsert = (sourceMessageId, iterId, sortOrder, round) => {
    timelineModule.useTimelineUiStore.getState().upsertExecutionIterations(
      scopeId, "scene-ack-reorder", FIXTURE_AGENT_INSTANCE_ID, sourceMessageId,
      "2026-11-11T09:02:00.000Z", [iteration(iterId)], round, "hot", sortOrder,
    )
  }
  upsert("before-100", "iteration-before", 100, 1)
  upsert("execution-process-live", "iteration-live-long", 375, 227)
  upsert("latest-950", "iteration-latest", 950, 228)
  upsert("optimistic-zero", "iteration-optimistic", 0, 229)
  upsert("execution-process-live", "iteration-live-long", 2666, 227)

  const timeline = timelineModule.useTimelineUiStore.getState().scopes[scopeId]
  assert.deepEqual(timeline.allBlocks.map((block) => block.sourceMessageId), [
    "before-100", "latest-950", "execution-process-live", "optimistic-zero",
  ])
  assert.deepEqual(timeline.allBlocks.map((block) => block.sortOrder), [100, 950, 2666, 0])
  assert.equal(timeline.allBlocks.length, 4)
  for (let index = 0; index < timeline.allBlocks.length; index += 1) {
    assert.equal(timeline.blockIndexByMessageId.get(timeline.allBlocks[index].messageId), index)
  }
})

test("execution-only incremental merge performs one tail lookup plus one immutable array copy", () => {
  const existingMessages = Array.from({ length: 80 }, (_, index) => chatMessageFromBubble(chatBubble({
    id: `canonical-${index}`,
    seq: index + 1,
    sortOrder: index + 1,
    text: `canonical ${index}`,
  })))
  const tail = chatMessageFromBubble(chatBubble({
    id: "execution-tail",
    seq: 200,
    sortOrder: 200,
    text: "before delta",
    bubbleKind: "execution_process",
  }))
  existingMessages.push(tail)
  let numericReads = 0
  const observedMessages = new Proxy(existingMessages, {
    get(target, property, receiver) {
      if (typeof property === "string" && /^\d+$/.test(property)) numericReads += 1
      return Reflect.get(target, property, receiver)
    },
  })
  const incoming = {
    ...tail,
    status: "streaming",
    content: {
      ...tail.content,
      text: "after delta",
      metadata: { ...tail.content.metadata, communication_seq: 201 },
    },
  }

  const merged = storeModule.mergeHydratedMessages(observedMessages, [incoming], "incremental")

  assert.equal(
    numericReads,
    existingMessages.length + 1,
    "a tail update reads the tail once and copies the array once; it must not run alias reconciliation over history",
  )
  assert.equal(merged.length, existingMessages.length)
  assert.equal(merged[0], existingMessages[0])
  assert.equal(merged.at(-1).content.text, "after delta")
  assert.equal(merged.at(-1).content.metadata.communication_seq, 201)
})

test("context compression locator ignores unrelated tail bubbles and resolves the exact job", () => {
  const target = chatMessageFromBubble(chatBubble({
    id: "context-compression-job-a",
    seq: 100,
    text: "compression",
    bubbleKind: "context_compression",
    metadata: {
      compression: {
        id: "context-compression-job-a",
        job_id: "job-a",
        status: "running",
        stage: "workers",
        label: "上下文压缩中...",
        workers: [],
        communication_message_id: "event-100",
        communication_seq: 100,
      },
    },
  }))
  const unrelatedTail = chatMessageFromBubble(chatBubble({ id: "later-bubble", seq: 101, text: "later" }))
  const found = executionProcessModule.findContextCompressionMessageByJob(
    [target, unrelatedTail],
    "job-a",
    null,
  )
  assert.equal(found?.id, target.id)
})

test("six queued workers remain six through activity, terminal events, and stale replay", () => {
  const jobId = "job-workers"
  let metadata = executionProcessModule.buildInitialContextCompressionBubbleMetadata(
    compressionEvent("context_compression.started", 100, jobId),
  )
  const workers = [
    ["RequirementConstraintWorker", "requirements_constraints"],
    ["ProgressPlanWorker", "progress_plan"],
    ["CodeArchitectureWorker", "code_architecture"],
    ["ObservationEvidenceWorker", "observations_evidence"],
    ["DecisionRationaleWorker", "decisions_rationale"],
    ["TodoRiskWorker", "todos_risks"],
  ]
  let oneWorkerMetadata = null
  workers.forEach(([name, outputSection], index) => {
    metadata = executionProcessModule.reduceContextCompressionBubbleMetadata(
      metadata,
      compressionEvent("context_compression.worker.queued", 101 + index, jobId, {
        worker_id: name,
        id: name,
        name,
        title: outputSection,
        role: "section_worker",
        output_section: outputSection,
        reason: "waiting_for_concurrent_start",
      }),
    )
    if (index === 0) oneWorkerMetadata = metadata
  })
  assert.equal(metadata.compression.workers.length, 6)
  const beforeActivity = new Map(metadata.compression.workers.map((worker) => [worker.id, worker]))

  metadata = executionProcessModule.reduceContextCompressionBubbleMetadata(
    metadata,
    compressionEvent("context_compression.worker.activity", 120, jobId, {
      worker_id: "CodeArchitectureWorker",
      id: "CodeArchitectureWorker",
      name: "CodeArchitectureWorker",
      role: "section_worker",
      output_section: "code_architecture",
      activity: { kind: "thinking", text: "模型已响应，正在分析" },
    }),
  )
  assert.equal(metadata.compression.workers.length, 6)
  assert.equal(
    metadata.compression.workers.find((worker) => worker.id === "RequirementConstraintWorker").communication_seq,
    beforeActivity.get("RequirementConstraintWorker").communication_seq,
  )

  metadata = executionProcessModule.reduceContextCompressionBubbleMetadata(
    metadata,
    compressionEvent("context_compression.completed", 130, jobId),
  )
  assert.equal(metadata.compression.status, "completed")
  assert.equal(metadata.compression.workers.length, 6)

  metadata = executionProcessModule.reduceContextCompressionBubbleMetadata(
    metadata,
    compressionEvent("context_compression.worker.activity", 110, jobId, {
      worker_id: "CodeArchitectureWorker",
      id: "CodeArchitectureWorker",
      name: "CodeArchitectureWorker",
      role: "section_worker",
      output_section: "code_architecture",
      activity: { kind: "stale", text: "stale activity" },
    }),
  )
  const codeWorker = metadata.compression.workers.find((worker) => worker.id === "CodeArchitectureWorker")
  assert.equal(metadata.compression.workers.length, 6)
  assert.equal(codeWorker.communication_seq, 120)
  assert.equal(codeWorker.activity?.text, "模型已响应，正在分析")

  const sceneId = "scene-context-workers"
  const store = storeModule.useChatStore
  store.getState().openScene(sceneId, "Context worker ACK")
  store.getState().setRootAgentInstanceId(sceneId, FIXTURE_AGENT_INSTANCE_ID)
  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId: FIXTURE_AGENT_INSTANCE_ID,
    bubbles: [chatBubble({
      id: `context-compression-${jobId}`,
      status: "completed",
      sortOrder: 40,
      seq: 130,
      text: "terminal six-worker snapshot",
      bubbleKind: "context_compression",
      metadata,
    })],
  }])
  store.getState().hydrateSceneFromAgentBubbles(sceneId, [{
    agentInstanceId: FIXTURE_AGENT_INSTANCE_ID,
    bubbles: [chatBubble({
      id: `context-compression-${jobId}`,
      status: "streaming",
      sortOrder: 40,
      seq: 101,
      text: "stale one-worker ACK",
      bubbleKind: "context_compression",
      metadata: oneWorkerMetadata,
    })],
  }])
  const storedCompression = executionProcessModule.parseContextCompressionBubble(
    conversationProjection(sceneId).visibleMessages[0].content.metadata,
  )
  assert.equal(storedCompression.workers.length, 6)
  assert.equal(storedCompression.status, "completed")
  assert.equal(storedCompression.jobId, jobId)
  assert.notEqual(storedCompression.jobId, storedCompression.archiveJobId ?? "")
})

function conversationProjection(sceneId) {
  const scene = storeModule.useChatStore.getState().scenes[sceneId]
  return projectionModule.buildAgentConversationProjection(scene, sceneId, null)
}

function chatBubble({
  id,
  role = "agent",
  status = "completed",
  sortOrder = 0,
  seq = 1,
  createdAt = "2026-07-14T00:00:00.000Z",
  text,
  clientMessageId = null,
  backendMessageId = null,
  bubbleKind = "agent_result",
  agentInstanceId = FIXTURE_AGENT_INSTANCE_ID,
  metadata = {},
}) {
  return {
    bubble_id: id,
    scene_id: "fixture-scene",
    agent_instance_id: agentInstanceId,
    task_id: null,
    conversation_id: null,
    role,
    status,
    text,
    text_format: role === "user" ? "plain_text" : "markdown",
    channel: "web",
    client_message_id: clientMessageId,
    backend_message_id: backendMessageId,
    pending_message_id: null,
    interaction_options: [],
    interaction_state: "none",
    selected_option_id: null,
    sort_order: sortOrder,
    created_at: createdAt,
    updated_at: createdAt,
    metadata: {
      bubble_kind: bubbleKind,
      communication_message_id: `event-${seq}`,
      communication_seq: seq,
      ...metadata,
    },
  }
}

function chatMessageFromBubble(bubble) {
  return {
    id: bubble.bubble_id,
    role: bubble.role,
    createdAt: bubble.created_at,
    status: bubble.status,
    content: {
      text: bubble.text,
      text_format: bubble.text_format,
      channel: bubble.channel,
      metadata: { ...bubble.metadata, chat_bubble_sort_order: bubble.sort_order },
    },
    clientMessageId: bubble.client_message_id ?? undefined,
    backendMessageId: bubble.backend_message_id ?? null,
    agentInstanceId: bubble.agent_instance_id ?? undefined,
  }
}

function compressionEvent(type, seq, jobId, worker) {
  return {
    stream_id: "stream-context",
    seq,
    message_id: `compression-event-${seq}`,
    correlation_id: jobId,
    type,
    created_at: `2026-07-14T00:00:${String(seq % 60).padStart(2, "0")}.000Z`,
    metadata: { job_id: jobId },
    payload: {
      payload_version: "1.0",
      job_id: jobId,
      compression_index: 2,
      ...(worker ? { worker } : {}),
    },
  }
}

