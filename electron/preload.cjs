const { contextBridge, ipcRenderer, webUtils } = require("electron")

function pathToFileUri(filePath) {
  if (typeof filePath !== "string" || filePath.trim().length === 0) return null
  const normalizedPath = filePath.replace(/\\/g, "/")
  const encodedPath = normalizedPath
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")
  if (normalizedPath.startsWith("//")) return `file:${encodedPath}`
  if (/^[A-Za-z]:\//.test(normalizedPath)) return `file:///${encodedPath}`
  if (normalizedPath.startsWith("/")) return `file://${encodedPath}`
  return null
}

function getFilePath(file) {
  const filePath = webUtils?.getPathForFile?.(file) || file?.path || null
  return typeof filePath === "string" && filePath.trim().length > 0 ? filePath.trim() : null
}

function getFileUri(file) {
  const filePath = getFilePath(file)
  return pathToFileUri(filePath)
}

contextBridge.exposeInMainWorld("spreadDesktop", {
  platform: process.platform,
  isElectron: true,
  isDebugMode: process.env.ELECTRON_DEBUG_MODE === "1" || Boolean(process.env.ELECTRON_RENDERER_URL),
  // 通知主进程创建一个新的 BrowserWindow；主进程会复用 createMainWindow() 流程，自动加载相同 renderer 入口。
  openNewWindow: () => ipcRenderer.invoke("spread:open-new-window"),
  openLaspHubWindow: () => ipcRenderer.invoke("spread:open-lasp-hub-window"),
  openMainWindowRoute: (targetPath) => ipcRenderer.invoke("spread:open-main-window-route", targetPath),
  onNavigateRoute: (handler) => {
    if (typeof handler !== "function") return () => {}
    const listener = (_event, route) => {
      if (typeof route === "string") handler(route)
    }
    ipcRenderer.on("spread:navigate-route", listener)
    return () => ipcRenderer.removeListener("spread:navigate-route", listener)
  },
  openPdfWindow: (targetUrl) => ipcRenderer.invoke("spread:open-pdf-window", targetUrl),
  openExternalUrl: (targetUrl) => ipcRenderer.invoke("spread:open-external-url", targetUrl),
  openSystemPath: (targetPath) => ipcRenderer.invoke("spread:open-system-path", targetPath),
  revealSystemPath: (targetPath) => ipcRenderer.invoke("spread:reveal-system-path", targetPath),
  getFilePath,
  getFileUri,
  appendPerformanceLog: (records) => ipcRenderer.invoke("spread:append-performance-log", records),
  restartRuntime: () => ipcRenderer.invoke("spread:restart-runtime"),
  getRuntimeApiBaseUrl: () => ipcRenderer.sendSync("spread:get-runtime-api-base-url"),
  syncDesktopAuthState: (state) => ipcRenderer.invoke("spread:sync-desktop-auth-state", state),
  reportWorkspaceState: (state) => ipcRenderer.invoke("spread:report-workspace-state", state),
  claimProjectWorkspace: (workspacePath) => ipcRenderer.invoke("spread:claim-project-workspace", workspacePath),
  reportLaspSessionReady: (ready) => ipcRenderer.invoke("spread:lasp-session-ready", ready),
  onLaspBridgeRequest: (handler) => {
    if (typeof handler !== "function") return () => {}
    const listener = (_event, request) => handler(request)
    ipcRenderer.on("spread:lasp-bridge-request", listener)
    return () => ipcRenderer.removeListener("spread:lasp-bridge-request", listener)
  },
  sendLaspBridgeResult: (result) => ipcRenderer.send("spread:lasp-bridge-result", result),
})
