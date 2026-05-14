const { contextBridge } = require("electron")

contextBridge.exposeInMainWorld("spreadDesktop", {
  platform: process.platform,
  isElectron: true,
})
