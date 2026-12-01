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

test("Scenario S4: desktop bridge shared deadline aborts before action RPC and expires queued lock waiters", async () => {
  let now = 1_000
  const postedAcks = []
  let actionInvocations = 0

  const { default: http } = await import("node:http")
  const sseSockets = new Set()
  const ackServer = http.createServer((req, res) => {
    if (req.method === "GET" && req.url?.startsWith("/api/lasp-client/desktop-bridge/events")) {
      res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" })
      res.write(": ok\n\n")
      sseSockets.add(res)
      req.on("close", () => sseSockets.delete(res))
      return
    }
    let raw = ""
    req.on("data", (c) => { raw += c })
    req.on("end", () => {
      if (raw.trim()) {
        postedAcks.push({ url: req.url, body: JSON.parse(raw) })
      }
      res.writeHead(200, { "Content-Type": "application/json" })
      res.end(JSON.stringify({ ok: true }))
    })
  })
  await new Promise((resolve) => ackServer.listen(0, "127.0.0.1", resolve))
  const port = ackServer.address().port

  const primaryWin = makeFakeElectronWindow(1, { visible: true })
  const winLock = makeFakeElectronWindow(12, { visible: true })
  const bridgeMetrics = []
  let bridgeS4
  let createdCount = 0
  bridgeS4 = createLaspDesktopBridge({
    getBaseUrl: () => `http://127.0.0.1:${port}`,
    getPrimaryWindow: () => primaryWin,
    createChatWindow: (loadPath) => {
      createdCount += 1
      bridgeS4.registerWindow(winLock, loadPath)
      queueMicrotask(() => {
        bridgeS4.updateRendererAuth(12, { ready: true, accessToken: "tok-s4" })
        bridgeS4.updateRendererLaspReady(12, true)
      })
      return winLock
    },
    nowMs: () => now,
    onMetric: (m) => bridgeMetrics.push(m),
  })
  const winS4 = makeFakeElectronWindow(11, { visible: true })
  bridgeS4.registerWindow(winS4, "/")
  bridgeS4.updateRendererAuth(11, { ready: true, accessToken: "tok-s4" })
  bridgeS4.updateRendererLaspReady(11, true)

  // ensure_workspace consumes 60ms, and workspace-ready confirmation is delayed so budget hits 0 (total > 100ms)
  winS4.webContents.send = (_channel, req) => {
    if (req.requestType === "ensure_workspace") {
      setTimeout(() => {
        now += 60
        bridgeS4.resolveRendererCommand({
          rpcId: req.rpcId,
          success: true,
          result: { workspace_path: req.payload.workspacePath },
        })
        setTimeout(() => {
          now += 60
          bridgeS4.updateRendererWorkspace(11, { workspacePath: req.payload.workspacePath })
        }, 30)
      }, 20)
      return
    }
    actionInvocations += 1
  }

  try {
    await bridgeS4.executeAndAckDesktopCommand({
      command_id: "cmd-s4-1",
      action: "session.reset",
      timeout_ms: 100,
      payload: { workspace_path: "G:/repo/s4", scene_id: "sc-1" },
    })
    assert.equal(actionInvocations, 0, "invokeRendererBridge(action) MUST NOT run after shared deadline expires")
    assert.equal(postedAcks.length, 1)
    assert.equal(postedAcks[0].body.success, false)
    assert.equal(postedAcks[0].body.error_code, "FRONTEND_TIMEOUT")

    // Lock wait expiry: occupy project lock via command A while command B has tight 40ms budget
    postedAcks.length = 0
    actionInvocations = 0
    now = 5_000
    let releaseFirstEnsure
    const firstEnsureHeld = new Promise((resolve) => { releaseFirstEnsure = resolve })
    let ensureCalls = 0
    winLock.webContents.send = (_channel, req) => {
      if (req.requestType === "ensure_workspace") {
        ensureCalls += 1
        void firstEnsureHeld.then(() => {
          bridgeS4.updateRendererWorkspace(12, { workspacePath: req.payload.workspacePath })
          bridgeS4.resolveRendererCommand({ rpcId: req.rpcId, success: true, result: {} })
        })
        return
      }
      actionInvocations += 1
      bridgeS4.resolveRendererCommand({ rpcId: req.rpcId, success: true, result: { ok: true } })
    }

    const pFirst = bridgeS4.ensureProjectWindowReady("G:/repo/lock-other", now + 2_000)
    await new Promise((r) => setTimeout(r, 15))
    const pQueuedExpired = bridgeS4.executeAndAckDesktopCommand({
      command_id: "cmd-lock-expire",
      action: "session.create",
      timeout_ms: 40,
      payload: { workspace_path: "G:/repo/lock-other" },
    })
    await new Promise((r) => setTimeout(r, 90))
    releaseFirstEnsure()
    await Promise.allSettled([pFirst, pQueuedExpired])
    const expiredAck = postedAcks.find((a) => a.url?.includes("cmd-lock-expire"))
    assert.ok(expiredAck)
    assert.equal(expiredAck.body.success, false)
    assert.equal(expiredAck.body.error_code, "FRONTEND_TIMEOUT")
    assert.equal(ensureCalls, 1, "expired queued command must NOT run ensure_workspace")
    assert.equal(actionInvocations, 0, "expired queued command must NOT run action")
    assert.equal(createdCount, 1)

    // Verify Electron desktop command metrics emitted with low cardinality (zero IDs/paths/payloads)
    assert.ok(bridgeMetrics.length >= 2)
    for (const metric of bridgeMetrics) {
      assert.equal(metric.name, "lasp_desktop.command")
      assert.equal(typeof metric.total_ms, "number")
      assert.equal(typeof metric.lock_wait_ms, "number")
      assert.equal(typeof metric.prep_ms, "number")
      assert.equal(typeof metric.renderer_ms, "number")
      assert.equal("command_id" in metric, false)
      assert.equal("workspace_path" in metric, false)
      assert.equal("scene_id" in metric, false)
      assert.equal("payload" in metric, false)
    }
    assert.ok(bridgeMetrics.some((m) => m.action === "session.reset" && (m.outcome === "expired" || m.outcome === "timeout")))
    assert.ok(bridgeMetrics.some((m) => m.action === "session.create" && (m.outcome === "expired" || m.outcome === "timeout")))
  } finally {
    for (const s of sseSockets) s.destroy()
    bridgeS4.stop()
    await new Promise((resolve) => ackServer.close(resolve))
  }
})

test("laspSessionController enforces shared timeout_ms before side effects and across force-abort retry loop", async () => {
  let virtualNow = 10_000
  const h = makeMockControllerHarness()
  // Rebuild a clock-controlled controller sharing harness concepts
  let createCalls = 0
  let completeCalls = 0
  const ctrl = sessionMod.createLaspSessionController({
    getCurrentWorkspacePath: () => "G:/repo/demo",
    getCurrentProject: () => ({ project_id: "proj-1", name: "demo" }),
    openWorkspaceProgrammatic: async (wsPath) => ({ workspacePath: wsPath, project: { project_id: "proj-1", name: "demo" } }),
    getSceneSlice: (sceneId) => h.slices.get(sceneId),
    getPendingInteraction: () => null,
    hasSceneCommunicationReady: (sceneId) => h.commsReady.has(sceneId),
    claimScene: () => {},
    openSceneInStore: () => {},
    activateScene: () => {},
    navigateToChat: () => {},
    closeSceneTab: () => {},
    attachSceneAsync: async () => ({}),
    getScene: async (_ws, sceneId) => ({
      scene_id: sceneId,
      project_id: "proj-1",
      name: sceneId,
      status: "active",
      bound_agent_definition_id: "coder",
      created_at: "2026-11-28T00:00:00Z",
      last_active_at: "2026-11-28T00:00:00Z",
      metadata: {},
    }),
    createScene: async () => {
      createCalls += 1
      throw new Error("should not create scene once expired")
    },
    deleteScene: async () => {},
    upsertSceneListCache: () => {},
    removeSceneListCache: () => {},
    sendUserMessage: async () => {
      throw new Error("should not send message")
    },
    completeCurrentSceneTask: async () => {
      completeCalls += 1
      const err = Object.assign(new Error("busy"), { status: 409 })
      throw err
    },
    stopScene: async () => ({ cancelled_task_count: 1, cancelled_instance_count: 1 }),
    interruptAgentInstance: async () => ({ status: "ok", task_id: "t-1", agent_instance_id: "rt-1", interrupt_requested: true, reason: "lasp_interrupt" }),
    sleep: async (ms) => {
      virtualNow += ms
    },
    nowMs: () => virtualNow,
  })

  // 1. Pre-expired budget (timeout_ms: 0) refuses to create scene
  await assert.rejects(
    () => ctrl.executeRequest("session.create", {
      workspace_path: "G:/repo/demo",
      agent_definition_id: "coder",
      timeout_ms: 0,
    }),
    (err) => err?.errorCode === "FRONTEND_TIMEOUT",
  )
  assert.equal(createCalls, 0)

  // 2. Budget expires inside force_abort retry loop (200ms < sum(150+300...)) -> throws FRONTEND_TIMEOUT cleanly
  await assert.rejects(
    () => ctrl.executeRequest("session.reset", {
      workspace_path: "G:/repo/demo",
      scene_id: "scene-retry",
      force_abort: true,
      timeout_ms: 200,
    }),
    (err) => err?.errorCode === "FRONTEND_TIMEOUT",
  )
  assert.ok(completeCalls >= 1 && completeCalls <= 3)
})
