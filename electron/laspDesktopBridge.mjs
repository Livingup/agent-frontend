import http from "node:http"
import https from "node:https"
import path from "node:path"

const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000]
const DEFAULT_RENDERER_WAIT_MS = 15000
const DEFAULT_COMMAND_WAIT_MS = 20000
const LASP_DESKTOP_ACTIONS = new Set([
  "session.create",
  "session.send_message",
  "session.respond_interaction",
  "session.interrupt",
  "session.reset",
  "session.delete",
  "ensure_workspace",
])
const LASP_DESKTOP_OUTCOMES = new Set(["ok", "timeout", "expired", "busy", "offline", "error"])

/** 将 workspace_path 规范化为稳定的窗口单例匹配键。 */
export function normalizeWorkspacePathKey(rawPath) {
  if (typeof rawPath !== "string") return null
  const trimmed = rawPath.trim()
  if (!trimmed) return null
  let resolved = path.resolve(trimmed)
  const root = path.parse(resolved).root
  while (resolved.length > root.length && (resolved.endsWith("/") || resolved.endsWith("\\"))) {
    resolved = resolved.slice(0, -1)
  }
  return process.platform === "win32" ? resolved.toLowerCase() : resolved
}

function classifyRouteKind(loadPath) {
  if (typeof loadPath !== "string") return "chat"
  if (loadPath.startsWith("/lasp-hub")) return "lasp-hub"
  if (loadPath.startsWith("/pdf-viewer")) return "pdf"
  return "chat"
}

export function createLaspDesktopBridge({
  getBaseUrl,
  getPrimaryWindow,
  createChatWindow,
  log = () => {},
  nowMs = () => Date.now(),
  onMetric = null,
} = {}) {
  const windowStates = new Map()
  const projectLocks = new Map()
  const pendingRendererCalls = new Map()

  let authAccessToken = null
  let sseReq = null
  let sseRes = null
  let reconnectTimer = null
  let reconnectAttempt = 0
  let stopped = false

  function nextFrameDelayMs(attempt) {
    const idx = Math.min(attempt, RECONNECT_DELAYS_MS.length - 1)
    return RECONNECT_DELAYS_MS[idx]
  }

  function hasAnyAuthenticatedRenderer() {
    for (const meta of windowStates.values()) {
      if (meta.window && !meta.window.isDestroyed() && meta.authReady) {
        return true
      }
    }
    return false
  }

  function shouldMaintainBridgeConnection() {
    return !stopped && hasAnyAuthenticatedRenderer()
  }

  function syncConnectionLifecycle() {
    if (shouldMaintainBridgeConnection()) {
      if (!sseReq && !reconnectTimer) {
        connectSseBridge()
      }
      return
    }
    disconnectSseBridge()
  }

  function disconnectSseBridge() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    if (sseRes) {
      try {
        sseRes.destroy()
      } catch {
      }
      sseRes = null
    }
    if (sseReq) {
      try {
        sseReq.destroy()
      } catch {
      }
      sseReq = null
    }
  }

  function scheduleReconnect() {
    if (reconnectTimer || !shouldMaintainBridgeConnection()) return
    const delayMs = nextFrameDelayMs(reconnectAttempt)
    reconnectAttempt += 1
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null
      if (shouldMaintainBridgeConnection()) {
        connectSseBridge()
      }
    }, delayMs)
    if (typeof reconnectTimer.unref === "function") reconnectTimer.unref()
  }

  function connectSseBridge() {
    if (sseReq || !shouldMaintainBridgeConnection()) return
    const baseUrl = typeof getBaseUrl === "function" ? getBaseUrl() : null
    if (!baseUrl) {
      scheduleReconnect()
      return
    }

    let parsed
    try {
      parsed = new URL("/api/lasp-client/desktop-bridge/events", baseUrl)
    } catch {
      scheduleReconnect()
      return
    }

    const transport = parsed.protocol === "https:" ? https : http
    const headers = {
      Accept: "text/event-stream",
      "Cache-Control": "no-cache",
    }
    if (authAccessToken) {
      headers.Authorization = `Bearer ${authAccessToken}`
    }

    const req = transport.request(
      parsed,
      { method: "GET", headers },
      (res) => {
        if (sseReq !== req) {
          res.destroy()
          return
        }
        if (res.statusCode === 401) {
          log(`lasp desktop bridge SSE unauthorized (401); waiting for renderer re-auth`)
          res.resume()
          sseReq = null
          authAccessToken = null
          for (const meta of windowStates.values()) {
            meta.authReady = false
          }
          return
        }
        if (res.statusCode !== 200) {
          log(`lasp desktop bridge SSE unexpected status=${res.statusCode}`)
          res.resume()
          sseReq = null
          scheduleReconnect()
          return
        }

        sseRes = res
        reconnectAttempt = 0
        res.setEncoding("utf8")
        let buffer = ""

        res.on("data", (chunk) => {
          buffer += String(chunk).replace(/\r\n/g, "\n")
          let boundaryIdx = buffer.indexOf("\n\n")
          while (boundaryIdx !== -1) {
            const rawBlock = buffer.slice(0, boundaryIdx)
            buffer = buffer.slice(boundaryIdx + 2)
            handleSseBlock(rawBlock)
            boundaryIdx = buffer.indexOf("\n\n")
          }
        })

        res.on("end", () => {
          if (sseRes === res) sseRes = null
          if (sseReq === req) sseReq = null
          scheduleReconnect()
        })

        res.on("error", (err) => {
          log("lasp desktop bridge SSE stream error", err)
          if (sseRes === res) sseRes = null
          if (sseReq === req) sseReq = null
          scheduleReconnect()
        })
      },
    )

    req.on("error", (err) => {
      if (sseReq !== req) return
      log("lasp desktop bridge SSE connect error", err)
      sseReq = null
      sseRes = null
      scheduleReconnect()
    })

    sseReq = req
    req.setTimeout(0)
    req.end()
  }

  function handleSseBlock(rawBlock) {
    if (!rawBlock || !rawBlock.trim()) return
    let eventName = "message"
    const dataLines = []
    for (const line of rawBlock.split("\n")) {
      if (line.startsWith(":")) continue
      if (line.startsWith("event:")) {
        eventName = line.slice("event:".length).trim()
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice("data:".length).trimStart())
      }
    }
    if (!dataLines.length) return
    let parsed
    try {
      parsed = JSON.parse(dataLines.join("\n"))
    } catch {
      return
    }
    if (eventName === "desktop.command" && parsed && typeof parsed === "object") {
      void executeAndAckDesktopCommand(parsed)
    }
  }

  async function postCommandAck(commandId, ackPayload) {
    const baseUrl = typeof getBaseUrl === "function" ? getBaseUrl() : null
    if (!baseUrl || !commandId) return
    const parsed = new URL(
      `/api/lasp-client/desktop-bridge/commands/${encodeURIComponent(commandId)}/ack`,
      baseUrl,
    )
    const transport = parsed.protocol === "https:" ? https : http
    const bodyText = JSON.stringify(ackPayload)
    const headers = {
      "Content-Type": "application/json",
      "Content-Length": Buffer.byteLength(bodyText, "utf8"),
    }
    if (authAccessToken) {
      headers.Authorization = `Bearer ${authAccessToken}`
    }

    await new Promise((resolve) => {
      const req = transport.request(
        parsed,
        { method: "POST", headers, timeout: 10000 },
        (res) => {
          res.resume()
          res.on("end", resolve)
        },
      )
      req.on("error", (err) => {
        log(`lasp desktop bridge ACK failed commandId=${commandId}`, err)
        resolve()
      })
      req.on("timeout", () => {
        req.destroy()
        resolve()
      })
      req.write(bodyText)
      req.end()
    })
  }

  function computeRemainingMs(deadlineMs, capMs = null) {
    if (deadlineMs == null) return capMs ?? DEFAULT_COMMAND_WAIT_MS
    const rem = Math.floor(deadlineMs - nowMs())
    if (rem <= 0) {
      throw Object.assign(new Error("桌面端指令已超过共享截止时间，已拒绝继续执行。"), {
        errorCode: "FRONTEND_TIMEOUT",
        expired: true,
      })
    }
    return capMs == null ? rem : Math.min(capMs, rem)
  }

  async function withProjectLock(workspaceKey, fn, deadlineMs = null, timingSink = null) {
    const lockAcquireStartMs = nowMs()
    const prev = projectLocks.get(workspaceKey) || Promise.resolve()
    let release
    const current = new Promise((resolve) => {
      release = resolve
    })
    const chained = prev.catch(() => {}).then(() => current)
    projectLocks.set(workspaceKey, chained)
    let lockTimedOut = false
    try {
      if (deadlineMs == null) {
        await prev.catch(() => {})
      } else {
        const waitBudget = computeRemainingMs(deadlineMs)
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => {
            lockTimedOut = true
            reject(Object.assign(new Error("等待项目锁已超过共享截止时间。"), {
              errorCode: "FRONTEND_TIMEOUT",
              expired: true,
            }))
          }, waitBudget)
          prev.catch(() => {}).then(() => {
            clearTimeout(timer)
            resolve()
          })
        })
      }
      if (timingSink) {
        timingSink.lockWaitMs = Math.max(0, nowMs() - lockAcquireStartMs)
      }
      computeRemainingMs(deadlineMs)
      return await fn()
    } finally {
      if (timingSink && !timingSink.lockWaitMs && lockTimedOut) {
        timingSink.lockWaitMs = Math.max(0, nowMs() - lockAcquireStartMs)
      }
      if (lockTimedOut) {
        prev.catch(() => {}).then(() => {
          release()
          if (projectLocks.get(workspaceKey) === chained) {
            projectLocks.delete(workspaceKey)
          }
        })
      } else {
        release()
        if (projectLocks.get(workspaceKey) === chained) {
          projectLocks.delete(workspaceKey)
        }
      }
    }
  }

  function findLiveWindowByWorkspaceKey(workspaceKey, excludeWebContentsId = null) {
    for (const meta of windowStates.values()) {
      if (meta.routeKind !== "chat") continue
      if (excludeWebContentsId !== null && meta.webContentsId === excludeWebContentsId) continue
      if (!meta.window || meta.window.isDestroyed()) continue
      if (meta.workspaceKey === workspaceKey) return meta
    }
    return null
  }

  function findIdleWelcomeChatWindow() {
    const primary = typeof getPrimaryWindow === "function" ? getPrimaryWindow() : null
    const candidates = [...windowStates.values()].filter(
      (meta) =>
        meta.routeKind === "chat"
        && meta.window
        && !meta.window.isDestroyed()
        && !meta.workspaceKey
        && meta.authReady,
    )
    if (primary) {
      const primaryMeta = candidates.find((m) => m.window === primary)
      if (primaryMeta) return primaryMeta
    }
    return candidates[0] || null
  }

  function showWindowWithoutFocus(win) {
    if (!win || win.isDestroyed()) return
    if (!win.isVisible()) {
      if (typeof win.showInactive === "function") {
        win.showInactive()
      } else {
        win.show()
      }
    }
  }

  function focusExistingWindow(win) {
    if (!win || win.isDestroyed()) return
    if (win.isMinimized()) win.restore()
    win.show()
    win.focus()
  }

  function notifyWaitersForWebContents(webContentsId) {
    const meta = windowStates.get(webContentsId)
    if (!meta) return
    const waiters = [...meta.waiters]
    for (const waiter of waiters) {
      if (waiter.predicate(meta)) {
        meta.waiters.delete(waiter)
        clearTimeout(waiter.timer)
        waiter.resolve(meta)
      }
    }
  }

  function waitForWindowPredicate(webContentsId, predicate, timeoutMs, errorMessage) {
    const meta = windowStates.get(webContentsId)
    if (!meta || !meta.window || meta.window.isDestroyed()) {
      return Promise.reject(new Error("目标 Electron 窗口已关闭。"))
    }
    if (predicate(meta)) return Promise.resolve(meta)

    return new Promise((resolve, reject) => {
      const waiter = {
        predicate,
        resolve,
        reject,
        timer: setTimeout(() => {
          meta.waiters.delete(waiter)
          reject(Object.assign(new Error(errorMessage), { errorCode: "FRONTEND_TIMEOUT" }))
        }, timeoutMs),
      }
      meta.waiters.add(waiter)
    })
  }

  function invokeRendererBridge(meta, requestType, payload, timeoutMs = DEFAULT_COMMAND_WAIT_MS) {
    if (!meta.window || meta.window.isDestroyed()) {
      return Promise.reject(new Error("目标项目窗口已关闭。"))
    }
    const rpcId = `renderer-rpc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pendingRendererCalls.delete(rpcId)
        reject(Object.assign(new Error(`前端窗口执行 ${requestType} 超时。`), { errorCode: "FRONTEND_TIMEOUT" }))
      }, timeoutMs)
      pendingRendererCalls.set(rpcId, {
        webContentsId: meta.webContentsId,
        resolve: (res) => {
          clearTimeout(timer)
          resolve(res)
        },
        reject: (err) => {
          clearTimeout(timer)
          reject(err)
        },
      })
      meta.window.webContents.send("spread:lasp-bridge-request", {
        rpcId,
        requestType,
        payload,
      })
    })
  }

  async function ensureProjectWindowReady(workspacePath, deadlineMs = null, timingSink = null) {
    const targetKey = normalizeWorkspacePathKey(workspacePath)
    if (!targetKey) {
      throw Object.assign(new Error("workspace_path 不能为空。"), { errorCode: "WORKSPACE_NOT_FOUND" })
    }
    if (!hasAnyAuthenticatedRenderer()) {
      throw Object.assign(
        new Error("Spread AI 桌面端未运行或尚未完成登录，无法打开项目窗口。"),
        { errorCode: "FRONTEND_NOT_AVAILABLE" },
      )
    }

    return withProjectLock(targetKey, async () => {
      const prepStartMs = nowMs()
      try {
        computeRemainingMs(deadlineMs)
        let meta = findLiveWindowByWorkspaceKey(targetKey)
        let reusedExistingProjectWindow = Boolean(meta)
        if (!meta) {
          meta = findIdleWelcomeChatWindow()
          if (!meta) {
            const win = createChatWindow("/", { primary: false, showInactive: true })
            const wcId = win?.webContents?.id
            meta = wcId ? windowStates.get(wcId) : null
            if (!meta) {
              throw Object.assign(
                new Error("无法创建项目 Electron 窗口。"),
                { errorCode: "FRONTEND_NOT_AVAILABLE" },
              )
            }
          }
        }

        showWindowWithoutFocus(meta.window)
        await waitForWindowPredicate(
          meta.webContentsId,
          (current) => current.authReady && current.sessionBridgeReady,
          computeRemainingMs(deadlineMs, DEFAULT_RENDERER_WAIT_MS),
          "等待项目窗口登录态与前端会话模块就绪超时。",
        )

        if (meta.workspaceKey !== targetKey) {
          const ensureWsMs = computeRemainingMs(deadlineMs, DEFAULT_RENDERER_WAIT_MS)
          const opened = await invokeRendererBridge(
            meta,
            "ensure_workspace",
            { workspacePath, timeout_ms: ensureWsMs },
            ensureWsMs,
          )
          if (!opened?.success) {
            throw Object.assign(
              new Error(opened?.message || "前端打开项目工作区失败。"),
              { errorCode: opened?.error_code || "FRONTEND_COMMAND_FAILED" },
            )
          }
          await waitForWindowPredicate(
            meta.webContentsId,
            (current) => current.workspaceKey === targetKey && current.sessionBridgeReady,
            computeRemainingMs(deadlineMs, DEFAULT_RENDERER_WAIT_MS),
            "前端工作区状态确认同步超时。",
          )
        } else if (!reusedExistingProjectWindow) {
          showWindowWithoutFocus(meta.window)
        }

        return meta
      } finally {
        if (timingSink) {
          timingSink.prepMs = Math.max(0, nowMs() - prepStartMs)
        }
      }
    }, deadlineMs, timingSink)
  }

  async function executeAndAckDesktopCommand(command) {
    const commandId = typeof command.command_id === "string" ? command.command_id : ""
    const action = typeof command.action === "string" ? command.action : ""
    const payload = command.payload && typeof command.payload === "object" ? command.payload : {}
    if (!commandId || !action) return

    const cmdStartMs = nowMs()
    const timingSink = { lockWaitMs: 0, prepMs: 0 }
    let rendererMs = 0
    let metricOutcome = "error"

    const hasBudget = command.timeout_ms != null && typeof command.timeout_ms !== "boolean"
      && Number.isFinite(Number(command.timeout_ms))
    const deadlineMs = hasBudget ? nowMs() + Math.max(0, Number(command.timeout_ms)) : null

    try {
      computeRemainingMs(deadlineMs)
      const workspacePath = typeof payload.workspace_path === "string" ? payload.workspace_path : ""
      const meta = await ensureProjectWindowReady(workspacePath, deadlineMs, timingSink)
      const cmdBudgetMs = computeRemainingMs(deadlineMs, DEFAULT_COMMAND_WAIT_MS)
      const rendererPayload = hasBudget ? { ...payload, timeout_ms: cmdBudgetMs } : payload
      const rendererStartMs = nowMs()
      let outcome
      try {
        outcome = await invokeRendererBridge(meta, action, rendererPayload, cmdBudgetMs)
      } finally {
        rendererMs = Math.max(0, nowMs() - rendererStartMs)
      }
      if (outcome && outcome.success) {
        metricOutcome = "ok"
        await postCommandAck(commandId, {
          success: true,
          result: outcome.result || {},
        })
      } else {
        const errCode = outcome?.error_code || "FRONTEND_COMMAND_FAILED"
        metricOutcome = errCode === "FRONTEND_TIMEOUT" ? "timeout" : errCode === "FRONTEND_BUSY" ? "busy" : errCode === "FRONTEND_NOT_AVAILABLE" ? "offline" : "error"
        await postCommandAck(commandId, {
          success: false,
          error_code: errCode,
          message: outcome?.message || `前端执行 ${action} 失败。`,
        })
      }
    } catch (error) {
      const errCode = error?.errorCode || "FRONTEND_COMMAND_FAILED"
      if (errCode === "FRONTEND_TIMEOUT") {
        metricOutcome = error?.expired ? "expired" : "timeout"
      } else if (errCode === "FRONTEND_BUSY") {
        metricOutcome = "busy"
      } else if (errCode === "FRONTEND_NOT_AVAILABLE") {
        metricOutcome = "offline"
      } else {
        metricOutcome = "error"
      }
      await postCommandAck(commandId, {
        success: false,
        error_code: errCode,
        message: error?.message || String(error),
      })
    } finally {
      if (typeof onMetric === "function") {
        const safeAction = LASP_DESKTOP_ACTIONS.has(action) ? action : "other"
        const safeOutcome = LASP_DESKTOP_OUTCOMES.has(metricOutcome) ? metricOutcome : "error"
        const roundMs = (v) => (Number.isFinite(v) && v >= 0 ? Math.round(v * 1000) / 1000 : 0)
        try {
          onMetric({
            name: "lasp_desktop.command",
            action: safeAction,
            outcome: safeOutcome,
            total_ms: roundMs(Math.max(0, nowMs() - cmdStartMs)),
            lock_wait_ms: roundMs(timingSink.lockWaitMs),
            prep_ms: roundMs(timingSink.prepMs),
            renderer_ms: roundMs(rendererMs),
          })
        } catch {
        }
      }
    }
  }

  function registerWindow(win, loadPath = "/") {
    if (!win || !win.webContents) return
    const wcId = win.webContents.id
    const meta = {
      webContentsId: wcId,
      window: win,
      routeKind: classifyRouteKind(loadPath),
      authReady: false,
      workspacePath: null,
      workspaceKey: null,
      sessionBridgeReady: false,
      waiters: new Set(),
    }
    windowStates.set(wcId, meta)
    win.webContents.on("did-start-navigation", (_event, _url, _isInPlace, isMainFrame) => {
      if (!isMainFrame || _isInPlace) return
      meta.sessionBridgeReady = false
      meta.workspacePath = null
      meta.workspaceKey = null
    })
    win.on("closed", () => {
      windowStates.delete(wcId)
      for (const waiter of meta.waiters) {
        clearTimeout(waiter.timer)
        waiter.reject(new Error("目标项目窗口已关闭。"))
      }
      meta.waiters.clear()
      for (const [rpcId, entry] of pendingRendererCalls.entries()) {
        if (entry.webContentsId === wcId) {
          pendingRendererCalls.delete(rpcId)
          entry.reject(Object.assign(new Error("目标项目窗口已关闭。"), { errorCode: "FRONTEND_NOT_AVAILABLE" }))
        }
      }
      syncConnectionLifecycle()
    })
  }

  function updateRendererAuth(webContentsId, state) {
    const meta = windowStates.get(webContentsId)
    if (!meta) return
    const ready = Boolean(state?.ready)
    const token = typeof state?.accessToken === "string" && state.accessToken.trim()
      ? state.accessToken.trim()
      : null
    meta.authReady = ready
    if (ready && token) {
      authAccessToken = token
    } else if (!ready && !hasAnyAuthenticatedRenderer()) {
      authAccessToken = null
    }
    notifyWaitersForWebContents(webContentsId)
    syncConnectionLifecycle()
  }

  function updateRendererWorkspace(webContentsId, state) {
    const meta = windowStates.get(webContentsId)
    if (!meta) return
    const wsPath = typeof state?.workspacePath === "string" && state.workspacePath.trim()
      ? state.workspacePath.trim()
      : null
    meta.workspacePath = wsPath
    meta.workspaceKey = normalizeWorkspacePathKey(wsPath)
    notifyWaitersForWebContents(webContentsId)
  }

  function updateRendererLaspReady(webContentsId, ready) {
    const meta = windowStates.get(webContentsId)
    if (!meta) return
    meta.sessionBridgeReady = Boolean(ready)
    notifyWaitersForWebContents(webContentsId)
  }

  function claimProjectWorkspace(webContentsId, workspacePath) {
    const key = normalizeWorkspacePathKey(workspacePath)
    if (!key) return { ok: true, focusedExisting: false }
    const existing = findLiveWindowByWorkspaceKey(key, webContentsId)
    if (!existing) return { ok: true, focusedExisting: false }
    focusExistingWindow(existing.window)
    return {
      ok: true,
      focusedExisting: true,
      existingWebContentsId: existing.webContentsId,
    }
  }

  function resolveRendererCommand(message) {
    const rpcId = typeof message?.rpcId === "string" ? message.rpcId : ""
    const pending = rpcId ? pendingRendererCalls.get(rpcId) : null
    if (!pending) return
    pendingRendererCalls.delete(rpcId)
    pending.resolve({
      success: Boolean(message?.success),
      result: message?.result && typeof message.result === "object" ? message.result : {},
      error_code: message?.error_code || null,
      message: message?.message || null,
    })
  }

  function stop() {
    stopped = true
    disconnectSseBridge()
    for (const entry of pendingRendererCalls.values()) {
      entry.reject(Object.assign(new Error("Electron 正在退出。"), { errorCode: "FRONTEND_NOT_AVAILABLE" }))
    }
    pendingRendererCalls.clear()
  }

  function getSnapshot() {
    return {
      bridgeConnected: Boolean(sseRes),
      windows: [...windowStates.values()].map((m) => ({
        webContentsId: m.webContentsId,
        routeKind: m.routeKind,
        authReady: m.authReady,
        workspacePath: m.workspacePath,
        workspaceKey: m.workspaceKey,
        sessionBridgeReady: m.sessionBridgeReady,
      })),
    }
  }

  return {
    registerWindow,
    updateRendererAuth,
    updateRendererWorkspace,
    updateRendererLaspReady,
    claimProjectWorkspace,
    resolveRendererCommand,
    ensureProjectWindowReady,
    executeAndAckDesktopCommand,
    stop,
    getSnapshot,
  }
}
