import { createRequire } from "node:module"
import { spawn } from "node:child_process"
import fs from "node:fs/promises"
import fsSync from "node:fs"
import { createServer } from "node:net"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

// 这是开发者本地自用的 Agent 工作台，渲染端只加载我们自己仓库里的前端源码，
// 不会执行任何第三方网页脚本；CSP / eval 等限制对该使用场景没有实际收益，
// 反而会在 Vite HMR 等开发流程中制造噪音。这里显式关闭 Electron 内置的
// 安全提示开关，避免控制台被反复打印的 CSP / unsafe-eval 警告淹没。
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = "true"

function earlyElectronMainLogFilePath() {
  const appDataRoot = process.env.APPDATA || process.cwd()
  const userDataName = process.env.ELECTRON_RENDERER_URL ? "spread-ai-web-dev" : "spread-ai-web"
  return path.join(appDataRoot, userDataName, "logs", "electron-main.log")
}

function appendEarlyElectronMainLog(message, error = null) {
  try {
    const line = [
      new Date().toISOString(),
      `[pid:${process.pid}]`,
      message,
      error ? error.stack || error.message || String(error) : "",
    ].filter(Boolean).join(" ")
    const filePath = earlyElectronMainLogFilePath()
    fsSync.mkdirSync(path.dirname(filePath), { recursive: true })
    fsSync.appendFileSync(filePath, `${line}\n`, "utf8")
  } catch {
  }
}

appendEarlyElectronMainLog("main module loading")
process.on("uncaughtException", (error) => appendEarlyElectronMainLog("uncaughtException", error))
process.on("unhandledRejection", (error) => appendEarlyElectronMainLog("unhandledRejection", error))

const require = createRequire(import.meta.url)
const { app, BrowserWindow, dialog, ipcMain, Menu, net, protocol, shell, Tray } = require("electron")
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, "..")
const distRoot = path.resolve(projectRoot, "dist")
const distRootWithSeparator = `${distRoot}${path.sep}`
const devServerUrl = process.env.ELECTRON_RENDERER_URL
const isDebugMode = process.env.ELECTRON_DEBUG_MODE === "1" || Boolean(devServerUrl)
if (devServerUrl) {
  app.setPath("userData", path.join(app.getPath("appData"), "spread-ai-web-dev"))
}
const llmStreamLogFilePath = () => path.join(app.getPath("temp"), "spread-ai", "llm-stream.log")
const packagedRoot = app.isPackaged ? path.dirname(process.execPath) : projectRoot
const appIconPath = app.isPackaged
  ? path.join(process.resourcesPath, "icons", "icon.png")
  : path.join(projectRoot, "build-resources", "icons", "icon.png")
const appTrayIconPath = app.isPackaged
  ? path.join(process.resourcesPath, "icons", "icon.ico")
  : path.join(projectRoot, "build-resources", "icons", "icon.ico")

const windows = new Set()
let primaryWindow = null
let tray = null
let explicitQuitRequested = false
let packagedBackendProcess = null
let packagedBackendBaseUrl = null
let packagedBackendStartupPromise = null
let packagedBackendCleanupStarted = false
let packagedBackendClientRegistered = false
let packagedBackendClientHeartbeatTimer = null

const PACKAGED_BACKEND_POLL_INTERVAL_MS = 500
const PACKAGED_BACKEND_START_TIMEOUT_MS = 60_000
const PACKAGED_BACKEND_LOCK_STALE_MS = 90_000
const PACKAGED_BACKEND_CLIENT_STALE_MS = 30_000
const PACKAGED_BACKEND_CLIENT_HEARTBEAT_MS = 10_000

if (app.isPackaged && !devServerUrl) {
  const gotSingleInstanceLock = app.requestSingleInstanceLock()
  if (!gotSingleInstanceLock) {
    app.exit(0)
  } else {
    app.on("second-instance", () => {
      app.whenReady().then(() => showOrCreateMainWindow())
    })
  }
}

const packagedBackendRuntimeDir = () => path.join(app.getPath("userData"), "backend-runtime")
const packagedBackendStateFilePath = () => path.join(packagedBackendRuntimeDir(), "backend-state.json")
const packagedBackendLockFilePath = () => path.join(packagedBackendRuntimeDir(), "backend.lock")
const packagedBackendClientsDir = () => path.join(packagedBackendRuntimeDir(), "clients")
const packagedBackendClientFilePath = () => path.join(packagedBackendClientsDir(), `${process.pid}.json`)

function electronMainLogFilePath() {
  let userDataPath
  try {
    userDataPath = app.getPath("userData")
  } catch {
    userDataPath = path.join(process.env.APPDATA || process.cwd(), "spread-ai-web")
  }
  return path.join(userDataPath, "logs", "electron-main.log")
}

function appendElectronMainLog(message, error = null) {
  try {
    const line = [
      new Date().toISOString(),
      `[pid:${process.pid}]`,
      message,
      error ? error.stack || error.message || String(error) : "",
    ].filter(Boolean).join(" ")
    const filePath = electronMainLogFilePath()
    fsSync.mkdirSync(path.dirname(filePath), { recursive: true })
    fsSync.appendFileSync(filePath, `${line}\n`, "utf8")
  } catch {
  }
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: "app",
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
])

function registerRendererProtocol() {
  protocol.handle("app", async (request) => {
    const url = new URL(request.url)
    const pathname = decodeURIComponent(url.pathname)
    if (pathname === "/api" || pathname.startsWith("/api/")) {
      return proxyApiRequest(request, pathname, url.search)
    }
    const relativePath = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "")
    let filePath = path.normalize(path.join(distRoot, relativePath))

    if (filePath !== distRoot && !filePath.startsWith(distRootWithSeparator)) {
      return new Response("Forbidden", { status: 403 })
    }

    try {
      await fs.access(filePath)
    } catch {
      filePath = path.join(distRoot, "index.html")
    }

    return net.fetch(pathToFileURL(filePath).toString())
  })
}

function loadDesktopEnvFiles() {
  const explicitEnvFile = process.env.SPREAD_AI_DESKTOP_ENV_FILE
  const candidatePaths = [
    explicitEnvFile,
    path.join(packagedRoot, ".env.production"),
    path.join(packagedRoot, ".env"),
    path.join(projectRoot, ".env.production"),
    path.join(projectRoot, ".env"),
  ].filter(Boolean)

  for (const candidatePath of candidatePaths) {
    loadDesktopEnvFile(candidatePath)
  }
}

function loadDesktopEnvFile(envFilePath) {
  if (!fsSync.existsSync(envFilePath)) return
  const content = fsSync.readFileSync(envFilePath, "utf8")
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line || line.startsWith("#") || !line.includes("=")) continue
    const [rawKey, ...rawValueParts] = line.split("=")
    const key = rawKey.trim()
    if (!key || process.env[key] !== undefined) continue
    let value = rawValueParts.join("=").trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    process.env[key] = value
  }
}

function desktopApiBaseUrl() {
  return (
    packagedBackendBaseUrl ||
    process.env.SPREAD_AI_DESKTOP_API_BASE_URL ||
    process.env.VITE_API_BASE_URL ||
    "http://127.0.0.1:8000"
  ).replace(/\/+$/, "")
}

async function proxyApiRequest(request, pathname, search) {
  try {
    await ensurePackagedBackendStarted()
  } catch (error) {
    return new Response(`Spread AI backend failed to start: ${error?.message ?? String(error)}`, {
      status: 503,
      headers: { "content-type": "text/plain; charset=utf-8" },
    })
  }
  const targetUrl = `${desktopApiBaseUrl()}${pathname}${search}`
  // 关键：把 renderer 端 fetch / EventSource 的 abort 信号转发给上游 net.fetch。
  // 不转发会导致 SSE 等长连接在 renderer 关闭后仍维持上游 TCP 连接，僵尸连接占满
  // Chromium per-origin 连接池 (HTTP/1.1 上限 6)，进而阻塞所有后续 API 请求 (attach /
  // diagnose / heartbeat) 永远拿不到连接槽位，前端 mutation 永远 pending，必须重启程序。
  const init = {
    method: request.method,
    headers: request.headers,
    signal: request.signal,
  }
  if (!["GET", "HEAD"].includes(request.method.toUpperCase())) {
    init.body = request.body
    init.duplex = "half"
  }
  return net.fetch(targetUrl, init)
}

function findAvailablePort(host = "127.0.0.1") {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.on("error", reject)
    server.listen(0, host, () => {
      const address = server.address()
      const port = typeof address === "object" && address ? address.port : undefined
      server.close(() => {
        if (typeof port === "number") resolve(port)
        else reject(new Error("Unable to allocate backend port"))
      })
    })
  })
}

async function ensurePackagedRuntimeConfig() {
  const runtimeConfigDir = path.join(app.getPath("userData"), "runtime-config")
  await fs.mkdir(runtimeConfigDir, { recursive: true })

  const targetConfigPath = path.join(runtimeConfigDir, "agent_runtime.yaml")
  const templateConfigPath = path.join(process.resourcesPath, "runtime-config", "agent_runtime.yaml")
  if (!fsSync.existsSync(targetConfigPath)) {
    await fs.copyFile(templateConfigPath, targetConfigPath)
  }

  return { configFilePath: targetConfigPath }
}

function packagedBackendExecutablePath() {
  if (process.env.SPREAD_AI_BACKEND_EXECUTABLE) {
    return process.env.SPREAD_AI_BACKEND_EXECUTABLE
  }
  const executableName = process.platform === "win32" ? "spread-ai-runtime.exe" : "spread-ai-runtime"
  const onedirExecutablePath = path.join(process.resourcesPath, "backend", "spread-ai-runtime", executableName)
  if (fsSync.existsSync(onedirExecutablePath)) {
    return onedirExecutablePath
  }
  return path.join(process.resourcesPath, "backend", executableName)
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function readJsonFile(filePath) {
  try {
    return JSON.parse(await fs.readFile(filePath, "utf8"))
  } catch {
    return null
  }
}

async function writeJsonFile(filePath, value) {
  await fs.mkdir(path.dirname(filePath), { recursive: true })
  const tempFilePath = `${filePath}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2)}.tmp`
  await fs.writeFile(tempFilePath, JSON.stringify(value, null, 2), "utf8")
  await fs.rename(tempFilePath, filePath)
}

async function removeFileIfExists(filePath) {
  try {
    await fs.unlink(filePath)
  } catch (error) {
    if (error?.code !== "ENOENT") throw error
  }
}

function isProcessAlive(pid) {
  if (!Number.isFinite(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function readPackagedBackendState() {
  return readJsonFile(packagedBackendStateFilePath())
}

async function writePackagedBackendState(state) {
  await writeJsonFile(packagedBackendStateFilePath(), state)
}

async function checkPackagedBackendHealth(baseUrl) {
  try {
    const response = await net.fetch(`${baseUrl}/api/health`)
    return response.ok
  } catch {
    return false
  }
}

async function resolveHealthyPackagedBackend(state) {
  const pid = Number(state?.pid)
  const baseUrl = typeof state?.baseUrl === "string" ? state.baseUrl.replace(/\/+$/, "") : ""
  if (!baseUrl || !isProcessAlive(pid)) return null
  if (await checkPackagedBackendHealth(baseUrl)) return { ...state, baseUrl, pid }
  return null
}

async function acquirePackagedBackendStartupLock() {
  await fs.mkdir(packagedBackendRuntimeDir(), { recursive: true })
  const lockFilePath = packagedBackendLockFilePath()
  try {
    const handle = await fs.open(lockFilePath, "wx")
    try {
      await handle.writeFile(JSON.stringify({ pid: process.pid, createdAt: Date.now() }, null, 2), "utf8")
    } finally {
      await handle.close()
    }
    return true
  } catch (error) {
    if (error?.code !== "EEXIST") throw error
    const lock = await readJsonFile(lockFilePath)
    const createdAt = Number(lock?.createdAt)
    if (!Number.isFinite(createdAt) || Date.now() - createdAt > PACKAGED_BACKEND_LOCK_STALE_MS) {
      await removeFileIfExists(lockFilePath)
      return acquirePackagedBackendStartupLock()
    }
    return false
  }
}

async function releasePackagedBackendStartupLock() {
  const lock = await readJsonFile(packagedBackendLockFilePath())
  if (Number(lock?.pid) === process.pid) {
    await removeFileIfExists(packagedBackendLockFilePath())
  }
}

async function waitForPackagedBackend(baseUrl) {
  const deadline = Date.now() + PACKAGED_BACKEND_START_TIMEOUT_MS
  let lastError = null
  while (Date.now() < deadline) {
    try {
      const response = await net.fetch(`${baseUrl}/api/health`)
      if (response.ok) return
    } catch (error) {
      lastError = error
    }
    await sleep(PACKAGED_BACKEND_POLL_INTERVAL_MS)
  }
  throw new Error(`Timed out waiting for packaged backend: ${lastError?.message ?? "unknown error"}`)
}

function packagedBackendLogFilePath(streamName) {
  const logDir = path.join(app.getPath("userData"), "logs")
  fsSync.mkdirSync(logDir, { recursive: true })
  return path.join(logDir, `backend-${streamName}.log`)
}

function openPackagedBackendLogFiles() {
  const stdoutPath = packagedBackendLogFilePath("stdout")
  const stderrPath = packagedBackendLogFilePath("stderr")
  return {
    stdoutPath,
    stderrPath,
    stdout: fsSync.openSync(stdoutPath, "a"),
    stderr: fsSync.openSync(stderrPath, "a"),
  }
}

async function writePackagedBackendClientHeartbeat() {
  if (!packagedBackendClientRegistered) return
  try {
    await writeJsonFile(packagedBackendClientFilePath(), {
      pid: process.pid,
      updatedAt: Date.now(),
    })
  } catch (error) {
    console.warn("Failed to write packaged backend client heartbeat", error)
  }
}

async function registerPackagedBackendClient() {
  if (packagedBackendClientRegistered) return
  packagedBackendClientRegistered = true
  await fs.mkdir(packagedBackendClientsDir(), { recursive: true })
  await writePackagedBackendClientHeartbeat()
  packagedBackendClientHeartbeatTimer = setInterval(
    () => {
      writePackagedBackendClientHeartbeat()
    },
    PACKAGED_BACKEND_CLIENT_HEARTBEAT_MS,
  )
  packagedBackendClientHeartbeatTimer.unref?.()
}

async function unregisterPackagedBackendClient() {
  if (packagedBackendClientHeartbeatTimer) {
    clearInterval(packagedBackendClientHeartbeatTimer)
    packagedBackendClientHeartbeatTimer = null
  }
  packagedBackendClientRegistered = false
  await removeFileIfExists(packagedBackendClientFilePath())
}

async function listActivePackagedBackendClientPids() {
  let entries = []
  try {
    entries = await fs.readdir(packagedBackendClientsDir())
  } catch {
    return []
  }
  const now = Date.now()
  const activePids = []
  for (const entry of entries) {
    const filePath = path.join(packagedBackendClientsDir(), entry)
    const client = await readJsonFile(filePath)
    const pid = Number(client?.pid ?? path.basename(entry, ".json"))
    const updatedAt = Number(client?.updatedAt)
    if (
      Number.isFinite(pid) &&
      pid > 0 &&
      isProcessAlive(pid) &&
      Number.isFinite(updatedAt) &&
      now - updatedAt <= PACKAGED_BACKEND_CLIENT_STALE_MS
    ) {
      activePids.push(pid)
    } else {
      await removeFileIfExists(filePath)
    }
  }
  return activePids
}

async function launchPackagedBackend(backendExecutable) {
  const host = "127.0.0.1"
  const configuredPort = Number.parseInt(process.env.SPREAD_AI_DESKTOP_BACKEND_PORT || "", 10)
  const port = Number.isFinite(configuredPort) && configuredPort > 0
    ? configuredPort
    : await findAvailablePort(host)
  const { configFilePath } = await ensurePackagedRuntimeConfig()
  const baseUrl = `http://${host}:${port}`
  const logFiles = openPackagedBackendLogFiles()

  try {
    packagedBackendProcess = spawn(
      backendExecutable,
      [
        "--config-file",
        configFilePath,
        "--host",
        host,
        "--port",
        String(port),
      ],
      {
        cwd: path.dirname(backendExecutable),
        windowsHide: true,
        detached: true,
        stdio: ["ignore", logFiles.stdout, logFiles.stderr],
        env: {
          ...process.env,
          ELECTRON_RUN_AS_NODE: undefined,
          SPREAD_AI_SERVICE_HOST: host,
          SPREAD_AI_SERVICE_PORT: String(port),
          SPREAD_AI_SERVICE_ENVIRONMENT: "prod",
          SPREAD_AI_SERVICE_INSTANCE_NAME: "spread-ai-desktop",
          SPREAD_AI_DESKTOP_BACKEND_STDOUT_LOG: logFiles.stdoutPath,
          SPREAD_AI_DESKTOP_BACKEND_STDERR_LOG: logFiles.stderrPath,
        },
      },
    )
  } finally {
    fsSync.closeSync(logFiles.stdout)
    fsSync.closeSync(logFiles.stderr)
  }

  const backendPid = packagedBackendProcess.pid
  packagedBackendProcess.unref()
  packagedBackendBaseUrl = baseUrl
  process.env.SPREAD_AI_DESKTOP_API_BASE_URL = packagedBackendBaseUrl
  await writePackagedBackendState({
    pid: backendPid,
    ownerPid: process.pid,
    host,
    port,
    baseUrl,
    configFilePath,
    startedAt: Date.now(),
  })

  packagedBackendProcess.on("exit", async () => {
    const state = await readPackagedBackendState()
    if (Number(state?.pid) === backendPid) {
      await removeFileIfExists(packagedBackendStateFilePath())
    }
    if (Number(packagedBackendProcess?.pid) === backendPid) {
      packagedBackendProcess = null
      packagedBackendBaseUrl = null
    }
  })

  try {
    await waitForPackagedBackend(baseUrl)
  } catch (error) {
    try {
      if (Number.isFinite(backendPid)) process.kill(backendPid)
    } catch {
    }
    await removeFileIfExists(packagedBackendStateFilePath())
    throw error
  }

  return baseUrl
}

async function startPackagedBackend() {
  appendElectronMainLog(`startPackagedBackend enter app.isPackaged=${app.isPackaged} devServerUrl=${devServerUrl || ""}`)
  if (!app.isPackaged || devServerUrl) return
  if (packagedBackendBaseUrl) return
  if (packagedBackendCleanupStarted) return

  const backendExecutable = packagedBackendExecutablePath()
  appendElectronMainLog(`packaged backend executable=${backendExecutable}`)
  if (!fsSync.existsSync(backendExecutable)) {
    throw new Error(`Packaged backend executable not found: ${backendExecutable}`)
  }

  await registerPackagedBackendClient()
  const deadline = Date.now() + PACKAGED_BACKEND_START_TIMEOUT_MS

  while (Date.now() < deadline) {
    if (packagedBackendCleanupStarted) return
    const healthyState = await resolveHealthyPackagedBackend(await readPackagedBackendState())
    if (healthyState) {
      packagedBackendBaseUrl = healthyState.baseUrl
      process.env.SPREAD_AI_DESKTOP_API_BASE_URL = packagedBackendBaseUrl
      appendElectronMainLog(`reuse packaged backend pid=${healthyState.pid} baseUrl=${packagedBackendBaseUrl}`)
      return
    }

    const acquired = await acquirePackagedBackendStartupLock()
    appendElectronMainLog(`packaged backend startup lock acquired=${acquired}`)
    if (acquired) {
      try {
        const latestHealthyState = await resolveHealthyPackagedBackend(await readPackagedBackendState())
        if (latestHealthyState) {
          packagedBackendBaseUrl = latestHealthyState.baseUrl
          process.env.SPREAD_AI_DESKTOP_API_BASE_URL = packagedBackendBaseUrl
          appendElectronMainLog(`reuse packaged backend after lock pid=${latestHealthyState.pid} baseUrl=${packagedBackendBaseUrl}`)
          return
        }
        if (packagedBackendCleanupStarted) return
        await launchPackagedBackend(backendExecutable)
        appendElectronMainLog(`launched packaged backend baseUrl=${packagedBackendBaseUrl}`)
        return
      } finally {
        await releasePackagedBackendStartupLock()
      }
    }

    await sleep(PACKAGED_BACKEND_POLL_INTERVAL_MS)
  }

  throw new Error("Timed out waiting for shared packaged backend.")
}

function ensurePackagedBackendStarted() {
  if (!app.isPackaged || devServerUrl || packagedBackendBaseUrl) return Promise.resolve()
  if (!packagedBackendStartupPromise) {
    packagedBackendStartupPromise = startPackagedBackend()
      .then(() => {
        appendElectronMainLog("packaged backend ready")
      })
      .catch((error) => {
        packagedBackendStartupPromise = null
        appendElectronMainLog("packaged backend startup failed", error)
        throw error
      })
  }
  return packagedBackendStartupPromise
}

async function stopPackagedBackend() {
  if (!app.isPackaged || devServerUrl) return
  await unregisterPackagedBackendClient()
  const activeClientPids = await listActivePackagedBackendClientPids()
  if (activeClientPids.length > 0) return

  const state = await readPackagedBackendState()
  const backendPid = Number(state?.pid ?? packagedBackendProcess?.pid)
  if (Number.isFinite(backendPid) && backendPid > 0 && isProcessAlive(backendPid)) {
    try {
      process.kill(backendPid)
    } catch {
    }
  }
  await removeFileIfExists(packagedBackendStateFilePath())
  await removeFileIfExists(packagedBackendLockFilePath())
  packagedBackendProcess = null
  packagedBackendBaseUrl = null
}

function createMainWindow(loadPath = "/", options = {}) {
  const isPrimaryWindow = Boolean(options.primary)
  appendElectronMainLog(`createMainWindow begin loadPath=${loadPath} primary=${isPrimaryWindow}`)
  const window = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 1180,
    minHeight: 720,
    show: false,
    title: "Spread AI Agent Workspace",
    titleBarStyle: "hidden",
    titleBarOverlay: {
      color: "#1a1c1e",
      symbolColor: "#cbd5e1",
      height: 36,
    },
    icon: appIconPath,
    autoHideMenuBar: true,
    backgroundColor: "#f5efe5",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  })

  // 多窗口模式下每个 BrowserWindow 必须独立在打开位置上偏移，避免完全重叠导致用户以为没开新窗口。
  if (windows.size > 0) {
    const baseWindow = [...windows][windows.size - 1]
    if (baseWindow && !baseWindow.isDestroyed()) {
      const [x, y] = baseWindow.getPosition()
      window.setPosition(x + 36, y + 36)
    }
  }

  windows.add(window)
  if (isPrimaryWindow) primaryWindow = window

  window.on("close", (event) => {
    if (isPrimaryWindow && isRuntimeTrayEnabled() && !explicitQuitRequested) {
      event.preventDefault()
      window.hide()
      appendElectronMainLog("primary window hidden to tray")
    }
  })

  window.once("ready-to-show", () => {
    appendElectronMainLog("main window ready-to-show")
    window.setMenuBarVisibility(false)
    window.show()
    appendElectronMainLog("main window shown")
  })

  window.webContents.setWindowOpenHandler(({ url }) => {
    // renderer 通过 window.open(同源 url) 或 <a target="_blank"> 触发新窗口时也会落到这里。
    // 把"同源链接"解释为"打开新的工作台窗口"，统一走 createMainWindow() 复用完整安全配置，
    // 让浏览器代码 `window.open(...)` 在 Electron 桌面壳下等价于 IPC openNewWindow。
    // 外部链接（http/https 跨域）仍交给系统浏览器，避免 Electron 退化成通用浏览器。
    try {
      const currentBase = devServerUrl ?? "app://renderer/"
      const targetUrl = new URL(url)
      const currentUrl = new URL(currentBase)
      if (targetUrl.origin === currentUrl.origin) {
        createMainWindow()
        return { action: "deny" }
      }
    } catch {
      // URL 解析失败时落入下方系统浏览器分支。
    }
    shell.openExternal(url)
    return { action: "deny" }
  })

  const normalizedLoadPath = loadPath.startsWith("/") ? loadPath : `/${loadPath}`
  if (devServerUrl) {
    appendElectronMainLog(`main window loadURL dev ${normalizedLoadPath}`)
    window.loadURL(new URL(normalizedLoadPath, devServerUrl).toString())
  } else {
    appendElectronMainLog(`main window loadURL packaged ${normalizedLoadPath}`)
    window.loadURL(`app://renderer${normalizedLoadPath}`)
  }

  if (isDebugMode) {
    window.webContents.openDevTools({ mode: "detach" })
  }

  window.on("closed", () => {
    windows.delete(window)
    if (primaryWindow === window) primaryWindow = null
  })

  return window
}

function isRuntimeTrayEnabled() {
  return app.isPackaged && !devServerUrl
}

function showOrCreateMainWindow(loadPath = "/") {
  const existingWindow = primaryWindow && !primaryWindow.isDestroyed() ? primaryWindow : null
  if (!existingWindow) return createMainWindow(loadPath, { primary: true })
  if (existingWindow.isMinimized()) existingWindow.restore()
  existingWindow.show()
  existingWindow.focus()
  return existingWindow
}

function createRuntimeTray() {
  if (!isRuntimeTrayEnabled() || tray) return
  const iconPath = fsSync.existsSync(appTrayIconPath) ? appTrayIconPath : appIconPath
  try {
    tray = new Tray(iconPath)
    tray.setToolTip("Spread AI")
    tray.setContextMenu(Menu.buildFromTemplate([
      {
        label: "打开 Spread AI",
        click: () => showOrCreateMainWindow(),
      },
      { type: "separator" },
      {
        label: "退出 Spread AI",
        click: () => {
          explicitQuitRequested = true
          app.quit()
        },
      },
    ]))
    tray.on("click", () => showOrCreateMainWindow())
    tray.on("double-click", () => showOrCreateMainWindow())
    appendElectronMainLog(`runtime tray created icon=${iconPath}`)
  } catch (error) {
    tray = null
    appendElectronMainLog("runtime tray creation failed", error)
  }
}

app.whenReady().then(async () => {
  appendElectronMainLog("app.whenReady begin")
  loadDesktopEnvFiles()
  registerRendererProtocol()
  // IPC：renderer 通过 preload 暴露的 spreadDesktop.openNewWindow() 触发多窗口创建。
  // 用 invoke/handle 而不是 send/on，便于 renderer 拿到回执并在失败时给用户提示。
  ipcMain.handle("spread:open-new-window", () => {
    createMainWindow()
    return { ok: true }
  })
  ipcMain.handle("spread:open-pdf-window", (_event, targetUrl) => {
    if (typeof targetUrl !== "string" || !targetUrl.startsWith("/pdf-viewer")) {
      return { ok: false, error: "invalid targetUrl" }
    }
    createMainWindow(targetUrl)
    return { ok: true }
  })
  ipcMain.handle("spread:append-llm-stream-log", async (_event, line) => {
    if (typeof line !== "string") return { ok: false, error: "line must be string" }
    const filePath = llmStreamLogFilePath()
    await fs.mkdir(path.dirname(filePath), { recursive: true })
    await fs.appendFile(filePath, `${line}\n`, "utf8")
    return { ok: true, filePath }
  })
  createRuntimeTray()
  createMainWindow("/", { primary: true })
  ensurePackagedBackendStarted().catch((error) => {
    dialog.showErrorBox("Spread AI 后端启动失败", error?.message ?? String(error))
  })

  app.on("activate", () => {
    if (isRuntimeTrayEnabled()) {
      showOrCreateMainWindow()
      return
    }
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow("/", { primary: true })
  })
}).catch((error) => {
  appendElectronMainLog("app startup failed", error)
  console.error(error)
  dialog.showErrorBox("Spread AI 启动失败", error?.message ?? String(error))
  explicitQuitRequested = true
  app.quit()
})

app.on("before-quit", (event) => {
  explicitQuitRequested = true
  if (packagedBackendCleanupStarted) return
  packagedBackendCleanupStarted = true
  event.preventDefault()
  stopPackagedBackend()
    .catch((error) => {
      console.warn("Failed to stop packaged backend cleanly", error)
    })
    .finally(() => {
      app.quit()
    })
})

app.on("window-all-closed", () => {
  if (isRuntimeTrayEnabled() && !explicitQuitRequested) {
    appendElectronMainLog("all windows closed; app remains in tray")
    return
  }
  if (process.platform !== "darwin") app.quit()
})
