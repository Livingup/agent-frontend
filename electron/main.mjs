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

const require = createRequire(import.meta.url)
const { app, BrowserWindow, dialog, ipcMain, net, protocol, shell } = require("electron")
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, "..")
const distRoot = path.resolve(projectRoot, "dist")
const distRootWithSeparator = `${distRoot}${path.sep}`
const devServerUrl = process.env.ELECTRON_RENDERER_URL
const isDebugMode = process.env.ELECTRON_DEBUG_MODE === "1" || Boolean(devServerUrl)
const llmStreamLogFilePath = () => path.join(app.getPath("temp"), "spread-ai", "llm-stream.log")
const packagedRoot = app.isPackaged ? path.dirname(process.execPath) : projectRoot

const windows = new Set()
let packagedBackendProcess = null
let packagedBackendBaseUrl = null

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

function proxyApiRequest(request, pathname, search) {
  const targetUrl = `${desktopApiBaseUrl()}${pathname}${search}`
  const init = {
    method: request.method,
    headers: request.headers,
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
  const runtimeDataRoot = path.join(app.getPath("userData"), "runtime-data")
  await fs.mkdir(runtimeConfigDir, { recursive: true })
  await fs.mkdir(runtimeDataRoot, { recursive: true })

  const targetConfigPath = path.join(runtimeConfigDir, "agent_runtime.yaml")
  const templateConfigPath = path.join(process.resourcesPath, "runtime-config", "agent_runtime.yaml")
  if (!fsSync.existsSync(targetConfigPath)) {
    await fs.copyFile(templateConfigPath, targetConfigPath)
  }

  const envFilePath = path.join(runtimeConfigDir, ".env")
  if (!fsSync.existsSync(envFilePath)) {
    await fs.writeFile(
      envFilePath,
      [
        "SPREAD_AI_SERVICE_INSTANCE_NAME=spread-ai-desktop",
        "SPREAD_AI_SERVICE_ENVIRONMENT=prod",
        "SPREAD_AI_SERVICE_HOST=127.0.0.1",
        "OSS_ACCESS_KEY_ID=",
        "OSS_ACCESS_KEY_SECRET=",
        "",
      ].join("\n"),
      "utf8",
    )
  }

  return { configFilePath: targetConfigPath, envFilePath, runtimeDataRoot }
}

function packagedBackendExecutablePath() {
  if (process.env.SPREAD_AI_BACKEND_EXECUTABLE) {
    return process.env.SPREAD_AI_BACKEND_EXECUTABLE
  }
  const executableName = process.platform === "win32" ? "spread-ai-runtime.exe" : "spread-ai-runtime"
  return path.join(process.resourcesPath, "backend", executableName)
}

async function waitForPackagedBackend(baseUrl) {
  const deadline = Date.now() + 60_000
  let lastError = null
  while (Date.now() < deadline) {
    try {
      const response = await net.fetch(`${baseUrl}/api/health`)
      if (response.ok) return
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error(`Timed out waiting for packaged backend: ${lastError?.message ?? "unknown error"}`)
}

function appendPackagedBackendLog(streamName, chunk) {
  const logDir = path.join(app.getPath("userData"), "logs")
  fsSync.mkdirSync(logDir, { recursive: true })
  fsSync.appendFileSync(
    path.join(logDir, `backend-${streamName}.log`),
    chunk.toString(),
    "utf8",
  )
}

async function startPackagedBackend() {
  if (!app.isPackaged || devServerUrl) return
  if (packagedBackendProcess) return

  const backendExecutable = packagedBackendExecutablePath()
  if (!fsSync.existsSync(backendExecutable)) {
    throw new Error(`Packaged backend executable not found: ${backendExecutable}`)
  }

  const host = "127.0.0.1"
  const configuredPort = Number.parseInt(process.env.SPREAD_AI_DESKTOP_BACKEND_PORT || "", 10)
  const port = Number.isFinite(configuredPort) && configuredPort > 0
    ? configuredPort
    : await findAvailablePort(host)
  const { configFilePath, envFilePath, runtimeDataRoot } = await ensurePackagedRuntimeConfig()
  packagedBackendBaseUrl = `http://${host}:${port}`
  process.env.SPREAD_AI_DESKTOP_API_BASE_URL = packagedBackendBaseUrl

  packagedBackendProcess = spawn(
    backendExecutable,
    [
      "--config-file",
      configFilePath,
      "--env-file",
      envFilePath,
      "--host",
      host,
      "--port",
      String(port),
    ],
    {
      cwd: path.dirname(backendExecutable),
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: undefined,
        SPREAD_AI_DATA_ROOT: runtimeDataRoot,
        SPREAD_AI_SERVICE_HOST: host,
        SPREAD_AI_SERVICE_PORT: String(port),
        SPREAD_AI_SERVICE_ENVIRONMENT: "prod",
        SPREAD_AI_SERVICE_INSTANCE_NAME: "spread-ai-desktop",
      },
    },
  )

  packagedBackendProcess.stdout?.on("data", (chunk) => appendPackagedBackendLog("stdout", chunk))
  packagedBackendProcess.stderr?.on("data", (chunk) => appendPackagedBackendLog("stderr", chunk))
  packagedBackendProcess.on("exit", () => {
    packagedBackendProcess = null
    packagedBackendBaseUrl = null
  })

  await waitForPackagedBackend(packagedBackendBaseUrl)
}

function stopPackagedBackend() {
  if (!packagedBackendProcess) return
  packagedBackendProcess.kill()
  packagedBackendProcess = null
}

function createMainWindow(loadPath = "/") {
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

  window.once("ready-to-show", () => {
    window.setMenuBarVisibility(false)
    window.show()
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
    window.loadURL(new URL(normalizedLoadPath, devServerUrl).toString())
  } else {
    window.loadURL(`app://renderer${normalizedLoadPath}`)
  }

  if (isDebugMode) {
    window.webContents.openDevTools({ mode: "detach" })
  }

  window.on("closed", () => {
    windows.delete(window)
  })

  return window
}

app.whenReady().then(async () => {
  loadDesktopEnvFiles()
  await startPackagedBackend()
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
  createMainWindow()

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
}).catch((error) => {
  console.error(error)
  dialog.showErrorBox("Spread AI 启动失败", error?.message ?? String(error))
  app.quit()
})

app.on("before-quit", () => {
  stopPackagedBackend()
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit()
})
