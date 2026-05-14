const { contextBridge } = require("electron")

contextBridge.exposeInMainWorld("spreadDesktop", {
  platform: process.platform,
  isElectron: true,
  isDebugMode: process.env.ELECTRON_DEBUG_MODE === "1" || Boolean(process.env.ELECTRON_RENDERER_URL),
})
