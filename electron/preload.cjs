const { contextBridge, ipcRenderer } = require("electron")

contextBridge.exposeInMainWorld("spreadDesktop", {
  platform: process.platform,
  isElectron: true,
  isDebugMode: process.env.ELECTRON_DEBUG_MODE === "1" || Boolean(process.env.ELECTRON_RENDERER_URL),
  // 通知主进程创建一个新的 BrowserWindow；主进程会复用 createMainWindow() 流程，自动加载相同 renderer 入口。
  openNewWindow: () => ipcRenderer.invoke("spread:open-new-window"),
  openPdfWindow: (targetUrl) => ipcRenderer.invoke("spread:open-pdf-window", targetUrl),
  appendLlmStreamLog: (line) => ipcRenderer.invoke("spread:append-llm-stream-log", line),
  appendNetworkLog: (records) => ipcRenderer.invoke("spread:append-network-log", records),
})
