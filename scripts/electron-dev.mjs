import { spawn } from "node:child_process"
import process from "node:process"

const rendererUrl = process.env.ELECTRON_RENDERER_URL ?? "http://127.0.0.1:5173"

const vite = spawn(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "dev", "--", "--host", "127.0.0.1"], {
  stdio: "inherit",
  env: process.env,
})

let electron = null
let stopped = false

async function waitForRenderer() {
  const deadline = Date.now() + 30_000
  while (!stopped && Date.now() < deadline) {
    try {
      const response = await fetch(rendererUrl)
      if (response.ok) return
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 300))
    }
  }
  throw new Error(`Timed out waiting for Vite renderer at ${rendererUrl}`)
}

async function startElectron() {
  if (stopped) return
  await waitForRenderer()
  electron = spawn(process.platform === "win32" ? "npx.cmd" : "npx", ["electron", "."], {
    stdio: "inherit",
    env: {
      ...process.env,
      ELECTRON_RENDERER_URL: rendererUrl,
    },
  })

  electron.on("exit", (code) => {
    if (stopped) return
    stopped = true
    vite.kill()
    process.exit(code ?? 0)
  })
}

function stop() {
  if (stopped) return
  stopped = true
  electron?.kill()
  vite.kill()
}

process.on("SIGINT", () => {
  stop()
  process.exit(0)
})
process.on("SIGTERM", () => {
  stop()
  process.exit(0)
})

startElectron().catch((error) => {
  console.error(error)
  stop()
  process.exit(1)
})
