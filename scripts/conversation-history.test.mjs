import assert from "node:assert/strict"
import path from "node:path"
import { after, afterEach, before, beforeEach, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const FIXTURE_SCENE_ID = "scene-history-test"
const FIXTURE_ROOT_AGENT_ID = "root-agent-1"

let viteServer
let storeModule
let conversationStoreModule
let coordinatorModule
let routerModule
let historyModelModule
let historyApiModule
let httpModule
const originalFetch = globalThis.fetch

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  storeModule = await viteServer.ssrLoadModule("/src/features/chat/model/chatStore.ts")
  conversationStoreModule = await viteServer.ssrLoadModule("/src/features/chat/model/conversationUiStore.ts")
  coordinatorModule = await viteServer.ssrLoadModule("/src/features/chat/runtime/chatEventCoordinator.ts")
  routerModule = await viteServer.ssrLoadModule("/src/features/chat/runtime/chatEventRouter.ts")
  historyModelModule = await viteServer.ssrLoadModule("/src/features/chat/model/conversationHistory.ts")
  historyApiModule = await viteServer.ssrLoadModule("/src/features/chat/api/conversationHistoryApi.ts")
  httpModule = await viteServer.ssrLoadModule("/src/shared/api/httpClient.ts")
})

beforeEach(() => {
  storeModule.useChatStore.getState().clearAllScenes()
  conversationStoreModule.useConversationUiStore.getState().clearAll()
  coordinatorModule.chatEventCoordinator.clearAll()
})

afterEach(() => { globalThis.fetch = originalFetch })

after(async () => {
  await viteServer?.close()
})

test("T01 & A2: deriveConversationHistoryView never produces a header when visibleCount is 0", () => {
  const { deriveConversationHistoryView } = historyModelModule

  // 1. 空列表，unknown
  const view1 = deriveConversationHistoryView({
    scopeReady: true,
    visibleCount: 0,
    hiddenLocalCount: 0,
    knowledge: "unknown",
    candidateCount: 0,
    queryPending: false,
    queryError: false,
    commitPending: false,
  })
  assert.equal(view1.header, "hidden", "Empty message list must NEVER produce a visible header")
  assert.equal(view1.canReveal, false)
  assert.equal(view1.emptyState, "checking")

  // 2. 空列表，exhausted
  const view2 = deriveConversationHistoryView({
    scopeReady: true,
    visibleCount: 0,
    hiddenLocalCount: 0,
    knowledge: "exhausted",
    candidateCount: 0,
    queryPending: false,
    queryError: false,
    commitPending: false,
  })
  assert.equal(view2.header, "hidden")
  assert.equal(view2.emptyState, "ready_empty")

  // 3. 空列表，queryError
  const view3 = deriveConversationHistoryView({
    scopeReady: true,
    visibleCount: 0,
    hiddenLocalCount: 0,
    knowledge: "unknown",
    candidateCount: 0,
    queryPending: false,
    queryError: true,
    commitPending: false,
  })
  assert.equal(view3.header, "hidden")
  assert.equal(view3.emptyState, "failed")
  assert.equal(view3.showProbeError, true)
})

test("T03, T04, T05: deriveConversationHistoryView shows load_more only when verified candidates or hidden items exist", () => {
  const { deriveConversationHistoryView } = historyModelModule

  // T05: 本地隐藏历史优先展开
  const viewLocalHidden = deriveConversationHistoryView({
    scopeReady: true,
    visibleCount: 100,
    hiddenLocalCount: 50,
    knowledge: "exhausted", // 即使远端已耗尽，本地仍有隐藏未展示
    candidateCount: 0,
    queryPending: false,
    queryError: false,
    commitPending: false,
  })
  assert.equal(viewLocalHidden.header, "load_more")
  assert.equal(viewLocalHidden.canReveal, true)
  assert.equal(viewLocalHidden.hiddenLocalCount, 50)

  // T03: 本地无隐藏，远端 available 且有候选
  const viewRemoteAvailable = deriveConversationHistoryView({
    scopeReady: true,
    visibleCount: 100,
    hiddenLocalCount: 0,
    knowledge: "available",
    candidateCount: 15,
    queryPending: false,
    queryError: false,
    commitPending: false,
  })
  assert.equal(viewRemoteAvailable.header, "load_more")
  assert.equal(viewRemoteAvailable.canReveal, true)

  // T04: 远端耗尽且本地无隐藏 -> 绝不展示 Header（不展示“已加载全部”）
  const viewExhausted = deriveConversationHistoryView({
    scopeReady: true,
    visibleCount: 30,
    hiddenLocalCount: 0,
    knowledge: "exhausted",
    candidateCount: 0,
    queryPending: false,
    queryError: false,
    commitPending: false,
  })
  assert.equal(viewExhausted.header, "hidden")
  assert.equal(viewExhausted.canReveal, false)
  const viewLastCommit = deriveConversationHistoryView({
    scopeReady: true, visibleCount: 30, hiddenLocalCount: 0, knowledge: "unknown",
    candidateCount: 0, queryPending: false, queryError: false, commitPending: true,
  })
  assert.equal(viewLastCommit.header, "hidden", "commit activity is not evidence of more history")
})

test("T06 & A4: advanceConversationHistoryScan advances cursor monotonically and yields after threshold", () => {
  const { advanceConversationHistoryScan } = historyModelModule

  const initialState = {
    sessionId: "sess-1",
    scopeId: "scope-1",
    originRevision: 1,
    hydrationGeneration: 1,
    cursor: 200,
    upperSortOrder: 200,
    exhausted: false,
    scannedPageCount: 0,
    yielded: false,
  }

  // 1. 扫描到一个纯 timeline 页面（rawCount > 0 但 unseenCount === 0）
  const emptyRenderablePage = {
    requestedBeforeSortOrder: 200,
    rawCount: 30,
    nextBeforeSortOrder: 170,
    maxSortOrder: 199,
    messages: [],
  }

  const res1 = advanceConversationHistoryScan(initialState, emptyRenderablePage, 0)
  assert.equal(res1.decision, "advance")
  assert.equal(res1.nextState.cursor, 170)
  assert.equal(res1.nextState.scannedPageCount, 1)

  // 2. 连续扫描到第 5 页，达到让出阈值
  const state4 = { ...res1.nextState, scannedPageCount: 4, cursor: 80 }
  const page5 = {
    requestedBeforeSortOrder: 80,
    rawCount: 30,
    nextBeforeSortOrder: 50,
    maxSortOrder: 79,
    messages: [],
  }
  const res5 = advanceConversationHistoryScan(state4, page5, 0)
  assert.equal(res5.decision, "advance")
  assert.equal(res5.nextState.cursor, 50)
  assert.equal(res5.nextState.scannedPageCount, 5)

  // 3. 扫描到真正空页（rawCount === 0）-> 判定 exhausted
  const emptyRawPage = {
    requestedBeforeSortOrder: 50,
    rawCount: 0,
    nextBeforeSortOrder: null,
    maxSortOrder: null,
    messages: [],
  }
  const resExhausted = advanceConversationHistoryScan(res5.nextState, emptyRawPage, 0)
  assert.equal(resExhausted.decision, "exhausted")
  assert.equal(resExhausted.nextState.exhausted, true)
  assert.equal(resExhausted.nextState.cursor, null)
})

test("T13, T17 & A1: selectUnseenConversationHistoryMessages deduplicates by identity alias and filters upperSortOrder", () => {
  const { selectUnseenConversationHistoryMessages } = historyModelModule

  const existingMessage = {
    id: "msg-100",
    clientMessageId: "client-uuid-1",
    role: "user",
    createdAt: new Date().toISOString(),
    status: "completed",
    content: {
      text: "hello",
      text_format: "plain_text",
      channel: "web",
      metadata: { chat_bubble_sort_order: 100 },
    },
  }

  const incomingCandidateSameClient = {
    id: "server-bubble-999",
    clientMessageId: "client-uuid-1", // 同一消息的真实 ACK
    role: "user",
    createdAt: new Date().toISOString(),
    status: "completed",
    content: {
      text: "hello",
      text_format: "plain_text",
      channel: "web",
      metadata: { chat_bubble_sort_order: 100 },
    },
  }

  const incomingCandidateNew = {
    id: "server-bubble-90",
    clientMessageId: null,
    role: "agent",
    createdAt: new Date().toISOString(),
    status: "completed",
    content: {
      text: "older history",
      text_format: "plain_text",
      channel: "web",
      metadata: { chat_bubble_sort_order: 90 },
    },
  }

  const incomingCandidateAboveUpper = {
    id: "server-bubble-150",
    clientMessageId: null,
    role: "agent",
    createdAt: new Date().toISOString(),
    status: "completed",
    content: {
      text: "newer appended",
      text_format: "plain_text",
      channel: "web",
      metadata: { chat_bubble_sort_order: 150 },
    },
  }

  const result = selectUnseenConversationHistoryMessages(
    [existingMessage],
    [incomingCandidateSameClient, incomingCandidateNew, incomingCandidateAboveUpper],
    100, // upperSortOrder 锁定为 100
  )

  assert.equal(result.length, 1)
  assert.equal(result[0].id, "server-bubble-90")
})

function setupScene(sceneId = FIXTURE_SCENE_ID, rootAgentId = FIXTURE_ROOT_AGENT_ID) {
  const store = storeModule.useChatStore.getState()
  store.openScene(sceneId, "History Test Scene")
  store.setRootAgentInstanceId(sceneId, rootAgentId)
  store.setAgentInstance(sceneId, {
    instance_id: rootAgentId,
    agent_definition_id: "Software-Engineering",
    status: "running",
  })
}

test("T01, T11 & A5: Coordinator baseline records knownEmpty for empty batches and invalidates on clearScene", () => {
  const scopeId = `${FIXTURE_SCENE_ID}:${FIXTURE_ROOT_AGENT_ID}`
  setupScene(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID)

  // 1. 空 baseline 水合 -> knownEmpty = true
  const gen = coordinatorModule.chatEventCoordinator.beginHydration(scopeId)
  coordinatorModule.chatEventCoordinator.dispatchBaselineHydration(
    FIXTURE_SCENE_ID,
    [{ agentInstanceId: FIXTURE_ROOT_AGENT_ID, bubbles: [] }],
    gen,
    FIXTURE_ROOT_AGENT_ID,
    "hot",
  )

  let convState = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
  assert.ok(convState, "scope should exist")
  assert.equal(convState.historyOrigin.knownEmpty, true, "Empty baseline must record knownEmpty=true")
  assert.equal(convState.historyOrigin.beforeSortOrder, null)

  // 2. clearScene 使来源失效
  const oldRev = convState.historyOrigin.revision
  coordinatorModule.chatEventCoordinator.clearScene(FIXTURE_SCENE_ID)
  convState = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
  assert.ok(convState.historyOrigin.revision > oldRev, "Revision must increment on clearScene invalidation")
  assert.equal(convState.historyOrigin.knownEmpty, false, "Invalidated origin must not be knownEmpty")
})

function historyBubble(order, overrides = {}) {
  return {
    bubble_id: `bubble-${order}`, scene_id: FIXTURE_SCENE_ID, agent_instance_id: FIXTURE_ROOT_AGENT_ID,
    sort_order: order, role: "user", status: "completed", interaction_options: [], interaction_state: "none",
    text: `history ${order}`, text_format: "plain_text", channel: "web",
    created_at: "2026-10-17T00:00:00Z", updated_at: "2026-10-17T00:00:00Z", metadata: {}, ...overrides,
  }
}

test("D3: transport reset invalidates ensure-only scope; clearAll uses actual generation zero", () => {
  setupScene()
  const scopeId = `${FIXTURE_SCENE_ID}:${FIXTURE_ROOT_AGENT_ID}`
  const ui = conversationStoreModule.useConversationUiStore.getState()
  ui.ensureHistoryScope(scopeId, FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, 0)
  const initial = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId].historyOrigin
  coordinatorModule.chatEventCoordinator.resetSceneTransportGeneration(FIXTURE_SCENE_ID)
  const reset = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId].historyOrigin
  assert.ok(reset.revision > initial.revision)
  assert.equal(reset.hydrationGeneration, coordinatorModule.chatEventCoordinator.getHydrationGeneration(scopeId))
  assert.equal(reset.hydrationGeneration, 1)
  coordinatorModule.chatEventCoordinator.clearAll()
  const cleared = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId].historyOrigin
  assert.equal(cleared.hydrationGeneration, 0)
  assert.ok(cleared.revision > reset.revision)
  assert.equal(cleared.knownEmpty, false)
  assert.equal(ui.expandHistoryWindow(scopeId, 30, initial.revision), false)
})

test("D3: setScopeState replacement with a durable gap invalidates coverage; alias upgrade does not", () => {
  setupScene()
  const scopeId = `${FIXTURE_SCENE_ID}:${FIXTURE_ROOT_AGENT_ID}`
  const ui = conversationStoreModule.useConversationUiStore.getState()
  const messages = [historyBubble(10, {client_message_id:"alias-10"}), historyBubble(20)].map(storeModule.chatBubbleToMessage)
  ui.hydrateScope(scopeId, FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, messages, [], null)
  ui.recordHistoryOrigin(scopeId, {generation:0, rawCount:2, minRawSortOrder:10, maxRawSortOrder:20, baselineConversationMessages:messages})
  const original = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
  ui.setScopeState(scopeId, {...original, messages: [{...messages[0], id:"durable-renamed"}, messages[1]]})
  let replaced = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
  assert.equal(replaced.historyOrigin.beforeSortOrder, 10)
  assert.ok(replaced.historyOrigin.revision > original.historyOrigin.revision)
  ui.setScopeState(scopeId, {...replaced, messages:[messages[1]]})
  replaced = conversationStoreModule.useConversationUiStore.getState().scopes[scopeId]
  assert.equal(replaced.historyOrigin.beforeSortOrder, null)
  assert.equal(replaced.historyOrigin.knownEmpty, false)
  assert.equal(replaced.historyOrigin.upperSortOrder, 20)
  ui.clearScope(scopeId)
  assert.equal(ui.prependMessages(scopeId, FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, messages, replaced.historyOrigin.revision), false)
  assert.equal(conversationStoreModule.useConversationUiStore.getState().scopes[scopeId], undefined)
})

test("D6: a local expansion entry and a remote failure are independently visible", () => {
  const view = historyModelModule.deriveConversationHistoryView({scopeReady:true, visibleCount:100, hiddenLocalCount:20, knowledge:"unknown", candidateCount:0, queryPending:false, queryError:true, commitPending:false})
  assert.equal(view.header, "load_more")
  assert.equal(view.canReveal, true)
  assert.equal(view.showProbeError, true)
})

test("D4: API rejects malformed pages, wrong Scene/Agent and non-decreasing cursor", async () => {
  const invalid = [
    {messages:null},
    {messages:[historyBubble(9, {scene_id:"other-scene"})]},
    {messages:[historyBubble(9, {scene_id:undefined})]},
    {messages:[historyBubble(9, {agent_instance_id:"other-agent"})]},
    {messages:[historyBubble(10)]},
    {messages:[historyBubble(0)]},
  ]
  for (const body of invalid) {
    globalThis.fetch = async () => new Response(JSON.stringify(body), {status:200})
    await assert.rejects(historyApiModule.fetchConversationHistoryPage(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, 10, new AbortController().signal), historyApiModule.ConversationHistoryProtocolError)
  }
})

test("API retains raw cursor for timeline-only pages and validates request parameters", async () => {
  globalThis.fetch = async (url, options) => {
    const parsed = new URL(url, "http://localhost")
    assert.equal(parsed.searchParams.get("before_sort_order"), "100")
    assert.equal(parsed.searchParams.get("agent_instance_id"), FIXTURE_ROOT_AGENT_ID)
    assert.equal(parsed.searchParams.get("limit"), "30")
    assert.ok(options.signal instanceof AbortSignal)
    return new Response(JSON.stringify({messages:[historyBubble(90, {role:"agent", metadata:{bubble_kind:"execution_process"}})]}), {status:200})
  }
  const page = await historyApiModule.fetchConversationHistoryPage(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, 100, new AbortController().signal)
  assert.equal(page.rawCount, 1)
  assert.equal(page.nextBeforeSortOrder, 90)
  assert.equal(page.messages.length, 0)
  globalThis.fetch = async () => new Response(JSON.stringify({messages:[]}), {status:200})
  const empty = await historyApiModule.fetchConversationHistoryPage(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, 90, new AbortController().signal)
  assert.equal(empty.rawCount, 0)
  assert.equal(empty.nextBeforeSortOrder, null)
})

test("API forwards Abort; only transient failures retry once", async () => {
  let signal
  globalThis.fetch = (_url, options) => new Promise((_resolve, reject) => {
    signal = options.signal
    signal.addEventListener("abort", () => reject(signal.reason), {once:true})
  })
  const controller = new AbortController()
  const request = historyApiModule.fetchConversationHistoryPage(FIXTURE_SCENE_ID, FIXTURE_ROOT_AGENT_ID, 100, controller.signal)
  controller.abort(new DOMException("cancel", "AbortError"))
  await assert.rejects(request, {name:"AbortError"})
  assert.equal(signal.aborted, true)
  const retry = historyApiModule.shouldRetryConversationHistoryQuery
  assert.equal(retry(0, new httpModule.HttpError("expired",401,{})), false)
  assert.equal(retry(0, new httpModule.HttpError("temporary",503,{})), true)
  assert.equal(retry(1, new httpModule.HttpError("temporary",503,{})), false)
  assert.equal(retry(0, new DOMException("cancel","AbortError")), false)
  assert.equal(retry(0, new historyApiModule.ConversationHistoryProtocolError("invalid")), false)
  assert.equal(retry(0, new TypeError("network")), true)
})
