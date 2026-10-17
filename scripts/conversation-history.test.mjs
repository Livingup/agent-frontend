import assert from "node:assert/strict"
import path from "node:path"
import { after, before, beforeEach, test } from "node:test"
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
})

beforeEach(() => {
  storeModule.useChatStore.getState().clearAllScenes()
  conversationStoreModule.useConversationUiStore.getState().clearAll()
  coordinatorModule.chatEventCoordinator.clearAll()
})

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
