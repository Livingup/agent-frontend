import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"
import {
  createLaspDesktopBridge,
  normalizeWorkspacePathKey,
} from "../electron/laspDesktopBridge.mjs"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

let viteServer
let sessionMod

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  sessionMod = await viteServer.ssrLoadModule("/src/features/chat/lasp/laspSessionController.ts")
})

after(async () => {
  await viteServer?.close()
})

function makeFakeElectronWindow(id, { visible = false } = {}) {
  let destroyed = false
  let windowVisible = visible
  let minimized = false
  const listeners = new Map()
  const sent = []
  let showCalls = 0
  let showInactiveCalls = 0
  let focusCalls = 0
  let restoreCalls = 0

  return {
    id,
    webContents: {
      id,
      on(event, fn) {
        if (!listeners.has(`wc:${event}`)) listeners.set(`wc:${event}`, new Set())
        listeners.get(`wc:${event}`).add(fn)
      },
      send(channel, payload) {
        sent.push({ channel, payload })
      },
      emit(event, ...args) {
        for (const fn of listeners.get(`wc:${event}`) ?? []) fn(...args)
      },
    },
    isDestroyed: () => destroyed,
    isVisible: () => windowVisible,
    isMinimized: () => minimized,
    show: () => {
      windowVisible = true
      showCalls += 1
    },
    showInactive: () => {
      windowVisible = true
      showInactiveCalls += 1
    },
    focus: () => {
      focusCalls += 1
    },
    restore: () => {
      minimized = false
      restoreCalls += 1
    },
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event).add(fn)
    },
    close() {
      destroyed = true
      for (const fn of listeners.get("closed") ?? []) fn()
    },
    sent,
    get metrics() {
      return { showCalls, showInactiveCalls, focusCalls, restoreCalls, minimized }
    },
    setMinimized(val) {
      minimized = val
    },
  }
}

test("normalizeWorkspacePathKey normalizes slashes and Windows drive casing", () => {
  const winPathA = "G:\\project\\agent\\"
  const winPathB = "g:/project/agent"
  assert.equal(
    normalizeWorkspacePathKey(winPathA),
    normalizeWorkspacePathKey(winPathB),
  )
  assert.equal(
    sessionMod.normalizeWorkspaceComparisonKey("G:\\project\\agent\\"),
    sessionMod.normalizeWorkspaceComparisonKey("g:/project/agent/"),
  )
  assert.equal(normalizeWorkspacePathKey("   "), null)
})

test("electron desktop bridge enforces per-project singleton windows, reuses idle primary, and deduplicates concurrent opens", async () => {
  let primaryWin = makeFakeElectronWindow(1, { visible: true })
  const createdWindows = []
  const desktopBridge = createLaspDesktopBridge({
    getBaseUrl: () => "http://127.0.0.1:8000",
    getPrimaryWindow: () => primaryWin,
    createChatWindow: (loadPath, opts) => {
      const win = makeFakeElectronWindow(10 + createdWindows.length, { visible: false })
      win.loadPath = loadPath
      win.opts = opts
      createdWindows.push(win)
      desktopBridge.registerWindow(win, loadPath)
      queueMicrotask(() => {
        desktopBridge.updateRendererAuth(win.webContents.id, { ready: true, accessToken: "tok-1" })
        desktopBridge.updateRendererLaspReady(win.webContents.id, true)
      })
      return win
    },
  })

  // 未登录/未注册任何窗口时报错 FRONTEND_NOT_AVAILABLE
  await assert.rejects(
    () => desktopBridge.ensureProjectWindowReady("G:/project/alpha"),
    (err) => err?.errorCode === "FRONTEND_NOT_AVAILABLE",
  )

  // 注册空闲主窗口 -> 应复用主窗口而不是新开窗口
  desktopBridge.registerWindow(primaryWin, "/")
  desktopBridge.updateRendererAuth(1, { ready: true, accessToken: "tok-1" })
  desktopBridge.updateRendererLaspReady(1, true)

  // 自动响应 renderer ensure_workspace RPC
  const originalSend1 = primaryWin.webContents.send.bind(primaryWin.webContents)
  primaryWin.webContents.send = (channel, req) => {
    originalSend1(channel, req)
    if (req.requestType === "ensure_workspace") {
      queueMicrotask(() => {
        desktopBridge.updateRendererWorkspace(1, { workspacePath: req.payload.workspacePath })
        desktopBridge.resolveRendererCommand({
          rpcId: req.rpcId,
          success: true,
          result: { workspace_path: req.payload.workspacePath },
        })
      })
    }
  }

  const reusedMeta = await desktopBridge.ensureProjectWindowReady("G:/project/alpha")
  assert.equal(reusedMeta.webContentsId, 1)
  assert.equal(createdWindows.length, 0)

  // 人工在另一个窗口打开已存在于 Window 1 的项目 -> 聚焦原窗口而非重复打开
  const secondaryWin = makeFakeElectronWindow(2, { visible: true })
  desktopBridge.registerWindow(secondaryWin, "/")
  primaryWin.setMinimized(true)
  const claimHit = desktopBridge.claimProjectWorkspace(2, "g:\\project\\alpha\\")
  assert.equal(claimHit.focusedExisting, true)
  assert.equal(claimHit.existingWebContentsId, 1)
  assert.equal(primaryWin.metrics.focusCalls, 1)
  assert.equal(primaryWin.metrics.restoreCalls, 1)

  // 并发为未打开的 Project Beta 请求开窗 -> 只创建 1 个 showInactive 新窗口
  const ensureProjectBetaSent = []
  const origRegister = desktopBridge.registerWindow
  desktopBridge.registerWindow = origRegister
  const p1 = desktopBridge.ensureProjectWindowReady("G:/project/beta")
  const p2 = desktopBridge.ensureProjectWindowReady("g:\\project\\beta\\")
  await new Promise((r) => setTimeout(r, 20))
  assert.equal(createdWindows.length, 1)
  const betaWin = createdWindows[0]
  assert.equal(betaWin.opts.showInactive, true)
  for (const frame of betaWin.sent) {
    if (frame.payload.requestType === "ensure_workspace") {
      ensureProjectBetaSent.push(frame.payload.rpcId)
      desktopBridge.updateRendererWorkspace(betaWin.webContents.id, {
        workspacePath: frame.payload.payload.workspacePath,
      })
      desktopBridge.resolveRendererCommand({
        rpcId: frame.payload.rpcId,
        success: true,
        result: { workspace_path: frame.payload.payload.workspacePath },
      })
    }
  }
  const [m1, m2] = await Promise.all([p1, p2])
  assert.equal(m1.webContentsId, betaWin.webContents.id)
  assert.equal(m2.webContentsId, betaWin.webContents.id)
  assert.equal(ensureProjectBetaSent.length, 1)

  desktopBridge.stop()
})

function makeMockControllerHarness({ initialWorkspacePath = "G:/repo/demo", initialProjectId = "proj-1" } = {}) {
  let currentWorkspacePath = initialWorkspacePath
  let currentProject = initialWorkspacePath ? { project_id: initialProjectId, name: "demo" } : null
  let activeSceneId = null
  const slices = new Map()
  const commsReady = new Set()
  const scenesDb = new Map()
  const sceneLists = new Map()
  const sentMessages = []
  const stops = []
  const completes = []
  const deletes = []
  const interrupts = []
  const activeHistory = []
  let completeAttempts = 0
  let forceBusyUntilStop = false
  let failAttachNext = false

  const deps = {
    getCurrentWorkspacePath: () => currentWorkspacePath,
    getCurrentProject: () => currentProject,
    openWorkspaceProgrammatic: async (wsPath) => {
      currentWorkspacePath = wsPath
      currentProject = { project_id: initialProjectId, name: "demo" }
      return { workspacePath: wsPath, project: currentProject }
    },
    getSceneSlice: (sceneId) => slices.get(sceneId),
    getPendingInteraction: (sceneId) => slices.get(sceneId)?.pendingInteraction ?? null,
    hasSceneCommunicationReady: (sceneId) => commsReady.has(sceneId),
    claimScene: () => {},
    openSceneInStore: (sceneId, sceneName, options) => {
      const existing = slices.get(sceneId)
      slices.set(sceneId, {
        sceneId,
        sceneName,
        streamId: existing?.streamId ?? null,
        agentInstance: existing?.agentInstance ?? null,
        pendingInteraction: existing?.pendingInteraction ?? null,
      })
      const shouldActivate = (options?.activate ?? true) || !activeSceneId
      if (shouldActivate) {
        activeSceneId = sceneId
        activeHistory.push(sceneId)
      }
    },
    activateScene: (sceneId) => {
      activeSceneId = sceneId
      if (sceneId) activeHistory.push(sceneId)
    },
    navigateToChat: () => {
      activeHistory.push("nav:/chat")
    },
    closeSceneTab: (sceneId) => {
      slices.delete(sceneId)
      commsReady.delete(sceneId)
      if (activeSceneId === sceneId) {
        activeSceneId = [...slices.keys()][0] ?? null
      }
    },
    attachSceneAsync: async ({ sceneId }) => {
      if (failAttachNext) {
        failAttachNext = false
        throw new Error("attach failed: missing fallback llm")
      }
      const prev = slices.get(sceneId)
      const rtId = `rt-${sceneId}`
      slices.set(sceneId, {
        ...(prev ?? { sceneId, sceneName: sceneId, pendingInteraction: null }),
        streamId: `stream-${sceneId}`,
        agentInstance: { instance_id: rtId, status: "ready", task_id: `task-${sceneId}` },
      })
      commsReady.add(sceneId)
      return { sceneId }
    },
    getScene: async (_ws, sceneId) => {
      const s = scenesDb.get(sceneId)
      if (!s) throw Object.assign(new Error("not found"), { status: 404 })
      return s
    },
    createScene: async (body) => {
      const id = `scene-${scenesDb.size + 1}`
      const rec = {
        scene_id: id,
        project_id: body.project_id,
        name: body.name,
        description: body.description ?? "",
        status: "active",
        bound_agent_definition_id: body.bound_agent_definition_id,
        created_at: "2026-11-28T00:00:00Z",
        last_active_at: "2026-11-28T00:00:00Z",
        bound_root_conversation_id: null,
        metadata: body.metadata ?? {},
      }
      scenesDb.set(id, rec)
      return rec
    },
    deleteScene: async (_ws, sceneId) => {
      deletes.push(sceneId)
      const s = scenesDb.get(sceneId)
      if (!s) throw Object.assign(new Error("not found"), { status: 404 })
      scenesDb.set(sceneId, { ...s, status: "archived" })
    },
    upsertSceneListCache: (pid, scene) => {
      sceneLists.set(pid, [scene, ...(sceneLists.get(pid) ?? [])])
    },
    removeSceneListCache: (pid, sceneId) => {
      sceneLists.set(pid, (sceneLists.get(pid) ?? []).filter((s) => s.scene_id !== sceneId))
    },
    sendUserMessage: async (args) => {
      sentMessages.push(args)
      return {
        status: "accepted",
        task_id: `task-${args.sceneId}`,
        agent_instance_id: args.instanceId,
        conversation_id: `conv-${args.sceneId}`,
        communication_stream_id: args.streamId ?? `stream-${args.sceneId}`,
        event_stream_url: `/streams/${args.sceneId}`,
        pending_message_id: `pmsg-${sentMessages.length}`,
        client_message_id: args.clientMessageId,
        queued_for_later: false,
      }
    },
    completeCurrentSceneTask: async (sceneId) => {
      completeAttempts += 1
      completes.push(sceneId)
      if (forceBusyUntilStop) {
        const err = Object.assign(new Error("running"), { status: 409 })
        throw err
      }
      return {
        outcome: "completed",
        message: "已完成当前任务",
        scene_id: sceneId,
        task_id: `task-${sceneId}`,
        root_agent_instance_id: `rt-${sceneId}`,
      }
    },
    stopScene: async (sceneId) => {
      stops.push(sceneId)
      forceBusyUntilStop = false
      return { cancelled_task_count: 1, cancelled_instance_count: 1 }
    },
    interruptAgentInstance: async (instanceId) => {
      interrupts.push(instanceId)
      return { status: "ok", task_id: "t-1", agent_instance_id: instanceId, interrupt_requested: true, reason: "lasp_interrupt" }
    },
    sleep: async () => {},
  }

  const controller = sessionMod.createLaspSessionController(deps)
  return {
    controller,
    slices,
    commsReady,
    scenesDb,
    sceneLists,
    sentMessages,
    stops,
    completes,
    deletes,
    interrupts,
    activeHistory,
    setForceBusyUntilStop: (v) => { forceBusyUntilStop = v },
    setFailAttachNext: (v) => { failAttachNext = v },
    setActiveSceneId: (id) => { activeSceneId = id },
    getActiveSceneId: () => activeSceneId,
    getCompleteAttempts: () => completeAttempts,
  }
}

test("laspSessionController enforces closed-loop create, rollback, silent reopen/send, interaction respond, endTask reset, and archive delete", async () => {
  const h = makeMockControllerHarness()

  // 1. workspace mismatch is strictly rejected
  await assert.rejects(
    () => h.controller.executeRequest("session.create", {
      workspace_path: "G:/repo/other",
      agent_definition_id: "coder",
    }),
    (err) => err?.errorCode === "WORKSPACE_MISMATCH",
  )

  // 2. attach failure rolls back orphan scene cleanly
  h.setFailAttachNext(true)
  await assert.rejects(
    () => h.controller.executeRequest("session.create", {
      workspace_path: "G:/repo/demo",
      agent_definition_id: "coder",
    }),
    (err) => err?.errorCode === "FRONTEND_COMMAND_FAILED",
  )
  assert.equal(h.scenesDb.get("scene-1").status, "archived")
  assert.equal(h.slices.size, 0)

  // 3. normal create switches active tab + returns exact scene_id & runtime instance
  const created = await h.controller.executeRequest("session.create", {
    workspace_path: "G:\\repo\\demo\\",
    agent_definition_id: "coder",
    agent_name: "Coder",
    scene_name: "测试LASP会话",
    llm_policy_group_id: "policy-default",
  })
  assert.equal(created.scene_id, "scene-2")
  assert.equal(created.root_agent_instance_id, "rt-scene-2")
  assert.ok(h.activeHistory.includes("scene-2"))
  assert.ok(h.activeHistory.includes("nav:/chat"))

  // 4. 关闭 tab 且用户正在看其他 tab 时发消息，会静默重开 tab (activate=false) 不抢焦点，并携带 clientMessageId + metadata
  h.activeHistory.length = 0
  h.slices.delete("scene-2")
  h.commsReady.delete("scene-2")
  h.slices.set("scene-other", { sceneId: "scene-other", sceneName: "Other", streamId: "stream-other", agentInstance: { instance_id: "rt-other", status: "ready" }, pendingInteraction: null })
  h.setActiveSceneId("scene-other")
  const sent = await h.controller.executeRequest("session.send_message", {
    workspace_path: "G:/repo/demo",
    scene_id: "scene-2",
    user_message: "帮我检查状态",
    client_message_id: "lasp-msg-1",
    message_metadata: { lasp_origin: { instance_id: "scene-2", epoch: 1, client_msg_id: "lasp-msg-1" } },
  })
  assert.equal(sent.scene_id, "scene-2")
  assert.equal(h.sentMessages.at(-1).clientMessageId, "lasp-msg-1")
  assert.equal(h.getActiveSceneId(), "scene-other")
  assert.equal(h.activeHistory.includes("scene-2"), false)

  // 5. interaction.respond attaches local pendingInteraction selection and marks answered
  h.slices.get("scene-2").pendingInteraction = { eventId: "bubble-q-1" }
  await h.controller.executeRequest("session.respond_interaction", {
    workspace_path: "G:/repo/demo",
    scene_id: "scene-2",
    user_message: "选项 A",
    client_message_id: "lasp-ir-1",
    selected_option_id: "opt-a",
    message_metadata: { lasp_resolved_interaction_id: "int-1" },
  })
  assert.deepEqual(h.sentMessages.at(-1).interactionSelection, {
    interactionMessageId: "bubble-q-1",
    optionId: "opt-a",
  })

  // 6. endSessionTask (reset): busy without force_abort -> INSTANCE_BUSY; with force_abort -> stopScene + completeTask, keeping Scene/tab alive!
  h.setForceBusyUntilStop(true)
  await assert.rejects(
    () => h.controller.executeRequest("session.reset", {
      workspace_path: "G:/repo/demo",
      scene_id: "scene-2",
      force_abort: false,
    }),
    (err) => err?.errorCode === "INSTANCE_BUSY",
  )
  const ended = await h.controller.executeRequest("session.reset", {
    workspace_path: "G:/repo/demo",
    scene_id: "scene-2",
    force_abort: true,
  })
  assert.equal(ended.outcome, "completed")
  assert.deepEqual(h.stops, ["scene-2"])
  assert.ok(h.slices.has("scene-2"))
  assert.equal(h.scenesDb.get("scene-2").status, "active")

  // 7. deleteSession (archive): stopScene -> close tab -> deleteScene (archived)
  const deleted = await h.controller.executeRequest("session.delete", {
    workspace_path: "G:/repo/demo",
    scene_id: "scene-2",
  })
  assert.equal(deleted.archived, true)
  assert.equal(h.slices.has("scene-2"), false)
  assert.equal(h.scenesDb.get("scene-2").status, "archived")
  assert.equal((h.sceneLists.get("proj-1") ?? []).some((s) => s.scene_id === "scene-2"), false)
})
