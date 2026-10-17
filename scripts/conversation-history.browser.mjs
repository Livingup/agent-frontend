import path from "node:path"
import { fileURLToPath } from "node:url"
import { spawn } from "node:child_process"
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"

// An isolated Electron renderer exercises the actual React hooks and Virtuoso DOM.
// All REST calls are mocked by the fixture; no running Runtime or user data is used.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
if (process.versions.electron) {
  const { app, BrowserWindow } = await import("electron")
  app.commandLine.appendSwitch("disable-renderer-backgrounding")
  app.commandLine.appendSwitch("disable-background-timer-throttling")
  void app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 1100, height: 900, show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, offscreen: true },
  })
  win.webContents.setFrameRate(60)
  win.webContents.on("paint", () => {})
  win.webContents.on("console-message", (_event, level, message) => {
    if (level >= 2 || message.startsWith("HISTORY_TEST")) console.log(`renderer: ${message}`)
  })
  const timeout = setTimeout(() => { console.error("Renderer test timeout"); app.exit(1) }, 120000)
  try {
    await win.loadURL(process.argv.at(-1))
    let result
    for (let i = 0; i < 2000; i++) {
      result = await win.webContents.executeJavaScript("window.__historyTestResults ?? null")
      if (result) break
      await new Promise((resolve) => setTimeout(resolve, 50))
    }
    if (!result) throw new Error("Renderer did not produce results")
    console.log(JSON.stringify(result, null, 2))
    clearTimeout(timeout)
    app.exit(result.failed ? 1 : 0)
  } catch (error) {
    console.error(error)
    clearTimeout(timeout)
    app.exit(1)
  }
  })
} else {
  const { createServer } = await import("vite")
  const { default: electron } = await import("electron")
  const appDir = await mkdtemp(path.join(tmpdir(), "history-regression-"))
  await writeFile(path.join(appDir, "package.json"), JSON.stringify({name:"history-regression",type:"module",main:"main.mjs"}))
  await writeFile(path.join(appDir, "main.mjs"), await readFile(fileURLToPath(import.meta.url), "utf8"))
  const vite = await createServer({
    root, appType: "custom", logLevel: "warn",
    server: { host: "127.0.0.1", port: 49381, strictPort: false, proxy: {} },
    plugins: [{
      name: "history-regression-fixture",
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.url?.startsWith("/api/")) { res.statusCode=503; res.end("History test fixture only"); return }
          if (req.url !== "/history-regression.html") return next()
          const html = await server.transformIndexHtml(req.url, '<html><head></head><body><div id="fixture"></div><script type="module" src="/scripts/fixtures/conversation-history-renderer.tsx"></script></body></html>')
          res.setHeader("Content-Type", "text/html; charset=utf-8")
          res.end(html)
        })
      },
    }],
  })
  try {
    await vite.listen()
    const port = vite.httpServer.address().port
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    const fixtureUrl = `http://127.0.0.1:${port}/history-regression.html`
    const fixtureHtml = await (await fetch(fixtureUrl)).text()
    if (!fixtureHtml.includes("conversation-history-renderer.tsx")) throw new Error(`Unexpected fixture HTML: ${fixtureHtml.slice(0,300)}`)
    console.log(`HISTORY_TEST_URL ${fixtureUrl}`)
    const exitCode = await new Promise((resolve, reject) => {
      const child = spawn(electron, [appDir, fixtureUrl], {env, stdio:"inherit"})
      child.once("error", reject)
      child.once("exit", (code) => resolve(code ?? 1))
    })
    process.exitCode = exitCode
  } finally {
    await vite.close()
    await rm(appDir, {recursive:true,force:true})
  }
}
