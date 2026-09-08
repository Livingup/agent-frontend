import assert from "node:assert/strict"
import path from "node:path"
import { after, before, beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const FIXTURE_SCENE_ID = "scene-ui-isolation-test"
const FIXTURE_ROOT_AGENT_ID = "root-agent-1"
const FIXTURE_CHILD_AGENT_ID = "child-agent-2"

let viteServer
let storeModule
let conversationStoreModule
let timelineStoreModule
let coordinatorModule
let routerModule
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
  conversationStoreModule = await viteServer.ssrLoadModule("/src/features/chat/model/conversationUiStore.ts")
  timelineStoreModule = await viteServer.ssrLoadModule("/src/features/chat/model/timelineUiStore.ts")
  coordinatorModule = await viteServer.ssrLoadModule("/src/features/chat/runtime/chatEventCoordinator.ts")
  routerModule = await viteServer.ssrLoadModule("/src/features/chat/runtime/chatEventRouter.ts")
  scopeModule = await viteServer.ssrLoadModule("/src/features/chat/model/chatAgentScope.ts")
  projectionModule = await viteServer.ssrLoadModule("/src/features/chat/hooks/useAgentUiProjection.ts")
})

beforeEach(() => {
  storeModule.useChatStore.getState().clearAllScenes()
  conversationStoreModule.useConversationUiStore.getState().clearAll()
  timelineStoreModule.useTimelineUiStore.getState().clearAll()
  coordinatorModule.chatEventCoordinator.clearAll()
})

after(async () => {
  await viteServer?.close()
})

function setupScene(sceneId = FIXTURE_SCENE_ID, rootAgentId = FIXTURE_ROOT_AGENT_ID) {
  const store = storeModule.useChatStore.getState()
  store.openScene(sceneId, "Isolation Test Scene")
  store.setRootAgentInstanceId(sceneId, rootAgentId)
  store.setAgentInstance(sceneId, {
    instance_id: rootAgentId,
    agent_definition_id: "Software-Engineering",
    status: "running",
    released: false,
    pending_user_message_count: 0,
    pending_user_messages: [],
  })
}

function makeExecutionBubble(bubbleId, iterationId, text, status = "running", seq = 100) {
  return {
    bubble_id: bubbleId,
    scene_id: FIXTURE_SCENE_ID,
    agent_instance_id: FIXTURE_ROOT_AGENT_ID,
    task_id: "task-1",
    conversation_id: "conv-1",
    role: "agent",
    status: "completed",
    text,
    text_format: "plain_text",
    channel: "tool",
    client_message_id: null,
    backend_message_id: `msg-${seq}`,
    pending_message_id: null,
    interaction_options: [],
    interaction_state: "none",
    selected_option_id: null,
    sort_order: seq,
    created_at: new Date(1700000000000 + seq * 1000).toISOString(),
    updated_at: new Date(1700000000000 + seq * 1000).toISOString(),
    metadata: {
      bubble_kind: "execution_process",
      process_status: status,
      communication_seq: seq,
      iterations: [{
        id: iterationId,
        index: 1,
        llm: {
          status: status === "running" ? "thinking" : "completed",
          request_id: "req-1",
          duration_ms: 150,
        },
        tools: [{
          id: "tool-call-1",
          tool_call_id: "tool-call-1",
          tool_name: "search_code",
          status: status === "running" ? "running" : "completed",
          duration_ms: 100,
        }],
      }],
    },
  }
}

function makeTaskBoundaryBubble(bubbleId, seq = 200, status = "completed") {
  return {
    bubble_id: bubbleId,
    scene_id: FIXTURE_SCENE_ID,
    agent_instance_id: FIXTURE_ROOT_AGENT_ID,
    task_id: "task-1",
    conversation_id: "conv-1",
    role: "agent",
    status,
    text: status === "failed" ? "任务失败" : "任务完成",
    text_format: "plain_text",
    channel: "web",
    client_message_id: null,
    backend_message_id: `msg-${seq}`,
    pending_message_id: null,
    interaction_options: [],
    interaction_state: "none",
    selected_option_id: null,
    sort_order: seq,
    created_at: new Date(1700000000000 + seq * 1000).toISOString(),
    updated_at: new Date(1700000000000 + seq * 1000).toISOString(),
    metadata: {
      bubble_kind: "task_boundary",
      task_status: status,
      completed_at: new Date(1700000000000 + seq * 1000).toISOString(),
      label: status === "failed" ? "任务失败" : "任务完成",
      communication_seq: seq,
    },
  }
}

test("Reactivity Isolation: 100 execution deltas do NOT trigger conversation store subscription", () => {
  setupScene()
  const scopeId = scopeModule.chatAgentRuntimeScopeId(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, FIXTURE_ROOT_AGENT_ID)

  // 1. 先进行初始 baseline 水合建立会话
  const coordinator = coordinatorModule.chatEventCoordinator
  const gen = coordinator.beginHydration(scopeId)
  coordinator.dispatchBaselineHydration(FIXTURE_SCENE_ID, [{
    agentInstanceId: FIXTURE_ROOT_AGENT_ID,
    bubbles: [{
      bubble_id: "user-init-bubble",
      scene_id: FIXTURE_SCENE_ID,
      agent_instance_id: FIXTURE_ROOT_AGENT_ID,
      task_id: null,
      conversation_id: null,
      role: "user",
      status: "completed",
      text: "Initial user question",
      text_format: "plain_text",
      channel: "web",
      client_message_id: null,
      backend_message_id: "msg-1",
      pending_message_id: null,
      interaction_options: [],
      interaction_state: "none",
      selected_option_id: null,
      sort_order: 1,
      created_at: "2026-07-20T10:00:00.000Z",
      updated_at: "2026-07-20T10:00:00.000Z",
      metadata: {},
    }],
  }], gen, FIXTURE_ROOT_AGENT_ID)

  const initialConversationScope = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
  assert.ok(initialConversationScope)
  assert.equal(initialConversationScope.visibleMessages.length, 1)

  // 2. 设立订阅监听计数器（模拟 React selector / hook 侦听）
  let conversationNotifyCount = 0
  const unsubscribe = conversationStoreModule.useConversationUiStore.subscribe((state) => {
    // 监听 conversationScope 引用变动
    if (state.scopes[scopeId] !== initialConversationScope) {
      conversationNotifyCount++
    }
  })

  // 3. 高频灌入 100 次 execution_process 增量气泡
  for (let i = 1; i <= 100; i++) {
    const execBubble = makeExecutionBubble("exec-bubble-1", "iter-1", `Streaming delta ${i}`, "running", 10 + i)
    coordinator.dispatchIncrementalBubbles(FIXTURE_SCENE_ID, [{
      agentInstanceId: FIXTURE_ROOT_AGENT_ID,
      bubbles: [execBubble],
    }], FIXTURE_ROOT_AGENT_ID)
  }

  unsubscribe()

  // 4. 断言：左侧会话 Store 引用绝对未变，触发次数严格为 0
  assert.equal(conversationNotifyCount, 0, "conversation store must not be notified by execution deltas")
  assert.equal(
    conversationStoreModule.useConversationUiStore.getState().scopes[scopeId],
    initialConversationScope,
    "conversation scope reference must remain exactly identical",
  )

  // 5. 验证右侧时间线 Store 正确增量更新
  const timelineScope = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId]
  assert.ok(timelineScope)
  assert.equal(timelineScope.allBlocks.length, 1)
  assert.equal(timelineScope.allBlocks[0].kind, "execution")
})

test("Reactivity Isolation: 20 conversation messages do NOT trigger timeline store subscription", () => {
  setupScene()
  const scopeId = scopeModule.chatAgentRuntimeScopeId(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, FIXTURE_ROOT_AGENT_ID)

  const coordinator = coordinatorModule.chatEventCoordinator
  const gen = coordinator.beginHydration(scopeId)

  // 1. 初始化包含执行过程的时间线
  coordinator.dispatchBaselineHydration(FIXTURE_SCENE_ID, [{
    agentInstanceId: FIXTURE_ROOT_AGENT_ID,
    bubbles: [makeExecutionBubble("exec-init", "iter-1", "Executed tool", "completed", 5)],
  }], gen, FIXTURE_ROOT_AGENT_ID)

  const initialTimelineScope = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId]
  assert.ok(initialTimelineScope)
  assert.equal(initialTimelineScope.allBlocks.length, 1)

  // 2. 设立时间线订阅监听计数器
  let timelineNotifyCount = 0
  const unsubscribe = timelineStoreModule.useTimelineUiStore.subscribe((state) => {
    if (state.scopes[scopeId] !== initialTimelineScope) {
      timelineNotifyCount++
    }
  })

  // 3. 连续发送 20 条普通对话消息
  for (let i = 1; i <= 20; i++) {
    coordinator.dispatchOptimisticUserMessage(
      FIXTURE_SCENE_ID,
      FIXTURE_ROOT_AGENT_ID,
      `User message ${i}`,
      `client-msg-${i}`,
      FIXTURE_ROOT_AGENT_ID,
    )
  }

  unsubscribe()

  // 4. 断言：右侧时间线 Store 引用未变，触发次数严格为 0
  assert.equal(timelineNotifyCount, 0, "timeline store must not be notified by user conversation messages")
  assert.equal(
    timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId],
    initialTimelineScope,
    "timeline scope reference must remain exactly identical",
  )

  // 5. 验证左侧会话 Store 正确接收 20 条消息
  const conversationScope = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
  assert.ok(conversationScope)
  assert.equal(conversationScope.visibleMessages.length, 20)
})

test("Dual-Consumer: task_boundary correctly projects into both stores and resets execution round", () => {
  setupScene()
  const scopeId = scopeModule.chatAgentRuntimeScopeId(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, FIXTURE_ROOT_AGENT_ID)
  const coordinator = coordinatorModule.chatEventCoordinator

  // 1. 先进行一次 execution
  coordinator.dispatchIncrementalBubbles(FIXTURE_SCENE_ID, [{
    agentInstanceId: FIXTURE_ROOT_AGENT_ID,
    bubbles: [makeExecutionBubble("exec-round-1", "iter-1", "Round 1 tool", "completed", 10)],
  }], FIXTURE_ROOT_AGENT_ID)

  let timelineScope = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId]
  assert.equal(timelineScope.allBlocks.length, 1)
  assert.equal(timelineScope.allBlocks[0].round, 1)

  // 2. 派发 task_boundary 双消费气泡
  const boundaryBubble = makeTaskBoundaryBubble("task-bound-1", 20, "completed")
  coordinator.dispatchIncrementalBubbles(FIXTURE_SCENE_ID, [{
    agentInstanceId: FIXTURE_ROOT_AGENT_ID,
    bubbles: [boundaryBubble],
  }], FIXTURE_ROOT_AGENT_ID)

  // 3. 校验左侧会话 Store 包含该边界
  const conversationScope = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
  assert.ok(conversationScope)
  assert.ok(conversationScope.visibleMessages.some((m) => m.id === "task-bound-1"))

  // 4. 校验右侧时间线 Store 包含该边界 Block
  timelineScope = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId]
  assert.equal(timelineScope.allBlocks.length, 2)
  assert.equal(timelineScope.allBlocks[1].kind, "task_boundary")

  // 5. 再次写入新的 execution，执行轮次必须重置并重新从 1 开始
  coordinator.dispatchIncrementalBubbles(FIXTURE_SCENE_ID, [{
    agentInstanceId: FIXTURE_ROOT_AGENT_ID,
    bubbles: [makeExecutionBubble("exec-round-2", "iter-2", "Round after boundary", "completed", 30)],
  }], FIXTURE_ROOT_AGENT_ID)

  timelineScope = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId]
  assert.equal(timelineScope.allBlocks.length, 3)
  assert.equal(timelineScope.allBlocks[2].round, 1, "execution round must reset to 1 after task boundary")
})

test("Three-tier Watermark & Hydration Race: Stale hydration response is rejected and live events are drained", () => {
  setupScene()
  const scopeId = scopeModule.chatAgentRuntimeScopeId(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, FIXTURE_ROOT_AGENT_ID)
  const coordinator = coordinatorModule.chatEventCoordinator

  // 1. 发起第 1 代水合
  const gen1 = coordinator.beginHydration(scopeId)
  assert.equal(coordinator.isScopeHydrating(scopeId), true)

  // 2. 水合期间到来 live 事件 (seq 15)，此时由于屏障，进入该 scope 的缓冲区
  coordinator.dispatchLiveEvents(FIXTURE_SCENE_ID, [{
    seq: 15,
    type: "agent.task.started",
    message_id: "evt-15",
    stream_id: "stream-1",
    created_at: "2026-07-20T12:00:00.000Z",
    payload: { agent_instance_id: FIXTURE_ROOT_AGENT_ID },
    metadata: { agent_instance_id: FIXTURE_ROOT_AGENT_ID },
  }], FIXTURE_ROOT_AGENT_ID)

  // 3. 用户切换或重发，发起第 2 代水合（作废第 1 代）
  const gen2 = coordinator.beginHydration(scopeId)
  assert.notEqual(gen1, gen2)

  // 4. 迟到的第 1 代 REST 响应返回，必须被 Coordinator 拒绝
  const staleAccepted = coordinator.dispatchBaselineHydration(FIXTURE_SCENE_ID, [{
    agentInstanceId: FIXTURE_ROOT_AGENT_ID,
    bubbles: [{
      bubble_id: "stale-bubble",
      scene_id: FIXTURE_SCENE_ID,
      agent_instance_id: FIXTURE_ROOT_AGENT_ID,
      task_id: null,
      conversation_id: null,
      role: "agent",
      status: "completed",
      text: "Stale data",
      text_format: "plain_text",
      channel: "web",
      client_message_id: null,
      backend_message_id: "stale-msg",
      pending_message_id: null,
      interaction_options: [],
      interaction_state: "none",
      selected_option_id: null,
      sort_order: 1,
      created_at: "2026-07-20T09:00:00.000Z",
      updated_at: "2026-07-20T09:00:00.000Z",
      metadata: {},
    }],
  }], gen1, FIXTURE_ROOT_AGENT_ID)

  assert.equal(staleAccepted, false, "stale generation hydration must be rejected")
  assert.equal(conversationStoreModule.useConversationUiStore.getState().scopes[scopeId], undefined)

  // 5. 第 2 代正确响应到达并提交
  const freshAccepted = coordinator.dispatchBaselineHydration(FIXTURE_SCENE_ID, [{
    agentInstanceId: FIXTURE_ROOT_AGENT_ID,
    bubbles: [{
      bubble_id: "fresh-bubble",
      scene_id: FIXTURE_SCENE_ID,
      agent_instance_id: FIXTURE_ROOT_AGENT_ID,
      task_id: null,
      conversation_id: null,
      role: "agent",
      status: "completed",
      text: "Fresh data",
      text_format: "plain_text",
      channel: "web",
      client_message_id: null,
      backend_message_id: "fresh-msg",
      pending_message_id: null,
      interaction_options: [],
      interaction_state: "none",
      selected_option_id: null,
      sort_order: 10,
      created_at: "2026-07-20T10:00:00.000Z",
      updated_at: "2026-07-20T10:00:00.000Z",
      metadata: {},
    }],
  }], gen2, FIXTURE_ROOT_AGENT_ID)

  assert.equal(freshAccepted, true, "fresh generation hydration must be accepted")
  assert.equal(coordinator.isScopeHydrating(scopeId), false)
  const conversationScope = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
  assert.ok(conversationScope)
  assert.equal(conversationScope.visibleMessages[0].id, "fresh-bubble")
})

test("Per-Scope Quota & Pinning: Pending interaction and running executions are pinned and never evicted", () => {
  setupScene()
  const scopeId = scopeModule.chatAgentRuntimeScopeId(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, FIXTURE_ROOT_AGENT_ID)

  // 1. 会话测试：测试 Pending Interaction Pinning
  const convStore = conversationStoreModule.useConversationUiStore.getState()
  const messages = []
  // 放入一个带有 pending 交互的消息在头部
  messages.push({
    id: "pinned-interaction-msg",
    role: "agent",
    createdAt: "2026-07-20T00:00:00.000Z",
    status: "completed",
    content: { text: "Please select an option", text_format: "plain_text", channel: "web" },
    interactionOptions: [{ id: "opt-1", label: "Option 1" }],
    interactionState: "pending",
  })
  // 放入 250 条普通消息（超出 Hot 200 配额）
  for (let i = 1; i <= 250; i++) {
    messages.push({
      id: `normal-msg-${i}`,
      role: "agent",
      createdAt: new Date(1700000000000 + i * 1000).toISOString(),
      status: "completed",
      content: { text: `Message content ${i}`, text_format: "plain_text", channel: "web" },
    })
  }

  convStore.hydrateScope(scopeId, FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, messages, [], null, "hot")
  const convScope = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
  assert.ok(convScope)
  // 必须保留 pinned 消息
  assert.ok(
    convScope.messages.some((m) => m.id === "pinned-interaction-msg"),
    "pending interaction message must be pinned even when quota is exceeded",
  )

  // 2. 时间线测试：测试 Running Execution Pinning
  const timelineStore = timelineStoreModule.useTimelineUiStore.getState()
  const blocks = []
  // 放入一个正在运行中的 block 在头部
  blocks.push({
    kind: "execution",
    messageId: "running-block",
    sourceMessageId: "source-1",
    createdAt: "2026-07-20T00:00:00.000Z",
    round: 1,
    iteration: {
      id: "iter-running",
      index: 1,
      llm: { status: "thinking", request_id: "req-1" },
      tools: [],
    },
  })
  // 放入 60 个已完成的 blocks（超出 Hot 50 配额）
  for (let i = 1; i <= 60; i++) {
    blocks.push({
      kind: "execution",
      messageId: `completed-block-${i}`,
      sourceMessageId: `source-${i}`,
      createdAt: new Date(1700000000000 + i * 1000).toISOString(),
      round: i + 1,
      iteration: {
        id: `iter-${i}`,
        index: 1,
        llm: { status: "completed", request_id: `req-${i}` },
        tools: [],
      },
    })
  }

  timelineStore.hydrateBlocks(scopeId, FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, blocks, "hot")
  const timeScope = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId]
  assert.ok(timeScope)
  assert.ok(
    timeScope.allBlocks.some((b) => b.messageId === "running-block"),
    "running execution block must be pinned even when quota is exceeded",
  )
})

test("P0-1: Empty projection objects are frozen, stable, and completely decouple timeline from messages", () => {
  const { EMPTY_CONVERSATION_PROJECTION, EMPTY_TIMELINE_PROJECTION } = projectionModule
  assert.ok(Object.isFrozen(EMPTY_CONVERSATION_PROJECTION))
  assert.ok(Object.isFrozen(EMPTY_TIMELINE_PROJECTION))
  assert.equal(EMPTY_CONVERSATION_PROJECTION.messages.length, 0)
  assert.equal(EMPTY_TIMELINE_PROJECTION.blocks.length, 0)
  assert.equal(EMPTY_TIMELINE_PROJECTION.allBlocks.length, 0)
  // 确保时间线 projection 不再具有 messages 字段（消除泄漏与订阅回退）
  assert.equal("messages" in EMPTY_TIMELINE_PROJECTION, false, "timeline projection must not contain messages")
})

test("P1-1: TimelineStore amortized O(1) in-place incremental updates and fast blockIndex lookup", () => {
  setupScene()
  const scopeId = scopeModule.chatAgentRuntimeScopeId(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, FIXTURE_ROOT_AGENT_ID)
  const store = timelineStoreModule.useTimelineUiStore.getState()

  // 初始写入一个包含 1 个 tool 的 iteration
  store.upsertExecutionIterations(
    scopeId,
    FIXTURE_SCENE_ID,
    FIXTURE_ROOT_AGENT_ID,
    "exec-fast-1",
    "2026-07-20T10:00:00.000Z",
    [{
      id: "iter-1",
      index: 1,
      llm: { status: "thinking", request_id: "req-1" },
      tools: [{
        id: "tool-1",
        tool_call_id: "tool-1",
        tool_name: "test_tool",
        status: "running",
      }],
    }],
    1,
    "hot",
  )

  let scope = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId]
  assert.ok(scope)
  assert.equal(scope.blockIndexByMessageId.get("exec-fast-1:iter-1"), 0)
  assert.equal(scope.totalToolCallCount, 1)

  // 连续进行 300 次原位高频流式增量更新，验证 O(1) 性能与工具计数差量维护
  const start = performance.now()
  for (let i = 1; i <= 300; i++) {
    timelineStoreModule.useTimelineUiStore.getState().upsertExecutionIterations(
      scopeId,
      FIXTURE_SCENE_ID,
      FIXTURE_ROOT_AGENT_ID,
      "exec-fast-1",
      "2026-07-20T10:00:00.000Z",
      [{
        id: "iter-1",
        index: 1,
        llm: { status: "completed", request_id: "req-1", content: `Delta text ${i}` },
        tools: [{
          id: "tool-1",
          tool_call_id: "tool-1",
          tool_name: "test_tool",
          status: i === 300 ? "completed" : "running",
        }],
      }],
      1,
      "hot",
    )
  }
  const duration = performance.now() - start
  assert.ok(duration < 250, `300 incremental updates should be fast (took ${duration.toFixed(2)}ms)`)

  scope = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId]
  assert.equal(scope.allBlocks.length, 1)
  assert.equal(scope.blockIndexByMessageId.get("exec-fast-1:iter-1"), 0)
  assert.equal(scope.totalToolCallCount, 1)
  assert.equal(scope.allBlocks[0].iteration.llm.content, "Delta text 300")
})

test("P0-3 & P1-5: Coordinator single authoritative production path & bubble persistence sink", () => {
  setupScene()
  const scopeId = scopeModule.chatAgentRuntimeScopeId(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, FIXTURE_ROOT_AGENT_ID)
  const coordinator = coordinatorModule.chatEventCoordinator

  const sinkCalls = []
  coordinator.setBubblePersistenceSink((sceneId, body, createdAt, label, messageId) => {
    sinkCalls.push({ sceneId, body, createdAt, label, messageId })
  })

  try {
    // 1. 发送 llm.request.started 启动执行过程
    coordinator.dispatchLiveEvents(FIXTURE_SCENE_ID, [{
      seq: 101,
      type: "llm.request.started",
      message_id: "msg-llm-1",
      stream_id: "stream-1",
      created_at: "2026-07-20T11:00:00.000Z",
      payload: { agent_instance_id: FIXTURE_ROOT_AGENT_ID, llm_request_id: "req-1" },
      metadata: { agent_instance_id: FIXTURE_ROOT_AGENT_ID },
    }], FIXTURE_ROOT_AGENT_ID)

    // 2. 发送 llm.content.delta 流式事件
    coordinator.dispatchLiveEvents(FIXTURE_SCENE_ID, [{
      seq: 102,
      type: "llm.content.delta",
      message_id: "msg-delta-1",
      stream_id: "stream-1",
      created_at: "2026-07-20T11:00:01.000Z",
      payload: { agent_instance_id: FIXTURE_ROOT_AGENT_ID, llm_request_id: "req-1", delta: "Hello world" },
      metadata: { agent_instance_id: FIXTURE_ROOT_AGENT_ID },
    }], FIXTURE_ROOT_AGENT_ID)

    // 校验：TimelineStore 收到 execution block
    const timelineScope = timelineStoreModule.useTimelineUiStore.getState().scopes[scopeId]
    assert.ok(timelineScope)
    assert.equal(timelineScope.allBlocks.length, 1)
    assert.equal(timelineScope.allBlocks[0].kind, "execution")

    // 校验：ConversationStore 没收到任何执行过程消息（完全隔离）
    const convScope = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
    assert.equal(convScope?.visibleMessages?.length ?? 0, 0)

    // 校验：bubblePersistenceSink 被触发，且 delta 事件标签正确
    assert.ok(sinkCalls.length >= 2)
    const deltaCall = sinkCalls.find((c) => c.label === "execution process delta")
    assert.ok(deltaCall, "must have dispatched execution process delta to persistence sink")
    assert.equal(deltaCall.sceneId, FIXTURE_SCENE_ID)
    assert.equal(deltaCall.body.role, "agent")

    // 3. 发送 agent.task.completed 任务终态边界事件
    coordinator.dispatchLiveEvents(FIXTURE_SCENE_ID, [{
      seq: 103,
      type: "agent.task.completed",
      message_id: "msg-task-end",
      stream_id: "stream-1",
      created_at: "2026-07-20T11:00:05.000Z",
      payload: { agent_instance_id: FIXTURE_ROOT_AGENT_ID },
      metadata: { agent_instance_id: FIXTURE_ROOT_AGENT_ID },
    }], FIXTURE_ROOT_AGENT_ID)

    // 校验：Task boundary 触发 sink 标签为 "task boundary bubble"
    const boundaryCall = sinkCalls.find((c) => c.label === "task boundary bubble")
    assert.ok(boundaryCall, "must have dispatched task boundary bubble to persistence sink")

    // 校验：ConversationStore 现在接收到了任务终态消息，而此前并未接收任何纯执行事件
    const convScopeAfter = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
    assert.ok(convScopeAfter)
    assert.equal(convScopeAfter.visibleMessages.length, 1)
    assert.equal(convScopeAfter.visibleMessages[0].role, "agent")
  } finally {
    coordinator.setBubblePersistenceSink(null)
  }
})
