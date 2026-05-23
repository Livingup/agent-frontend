import { spawnSync } from "node:child_process"
import fs from "node:fs/promises"
import path from "node:path"
import process from "node:process"
import { fileURLToPath } from "node:url"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const workspaceRoot = path.resolve(projectRoot, "..")
const runtimeRoot = path.join(workspaceRoot, "agentruntime")
const resourcesRoot = path.join(projectRoot, "build-resources")
const backendOutputDir = path.join(resourcesRoot, "backend")
const runtimeConfigDir = path.join(resourcesRoot, "runtime-config")

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? projectRoot,
    stdio: "inherit",
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: undefined,
      ...options.env,
    },
  })
  if (result.error) {
    console.error(result.error)
    process.exit(1)
  }
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

await fs.mkdir(backendOutputDir, { recursive: true })
await fs.mkdir(runtimeConfigDir, { recursive: true })
await fs.copyFile(
  path.join(runtimeRoot, "config", "agent_runtime.yaml"),
  path.join(runtimeConfigDir, "agent_runtime.yaml"),
)

run("python", ["-m", "pip", "install", "pyinstaller>=6.0,<7.0"], { cwd: runtimeRoot })
run("python", ["scripts/build_desktop_runtime.py", "--output", backendOutputDir], { cwd: runtimeRoot })
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm"
const npxCommand = process.platform === "win32" ? "npx.cmd" : "npx"

run(npmCommand, ["run", "build"], { cwd: projectRoot })
run(npxCommand, ["electron-builder", "--win", "portable"], { cwd: projectRoot })
