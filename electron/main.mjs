import { createRequire } from "node:module"
import fs from "node:fs/promises"
import path from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

const require = createRequire(import.meta.url)
const { app, BrowserWindow, net, protocol, shell } = require("electron")
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(__dirname, "..")
const distRoot = path.resolve(projectRoot, "dist")
const distRootWithSeparator = `${distRoot}${path.sep}`
const devServerUrl = process.env.ELECTRON_RENDERER_URL
const isDebugMode = process.env.ELECTRON_DEBUG_MODE === "1" || Boolean(devServerUrl)

let mainWindow = null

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

function createMainWindow() {
  mainWindow = new BrowserWindow({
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

  mainWindow.once("ready-to-show", () => {
    mainWindow?.setMenuBarVisibility(false)
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url)
    return { action: "deny" }
  })

  if (devServerUrl) {
    mainWindow.loadURL(devServerUrl)
  } else {
    mainWindow.loadURL("app://renderer/")
  }

  if (isDebugMode) {
    mainWindow.webContents.openDevTools({ mode: "detach" })
  }

  mainWindow.on("closed", () => {
    mainWindow = null
  })
}

app.whenReady().then(() => {
  registerRendererProtocol()
  createMainWindow()

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow()
  })
})

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit()
})
