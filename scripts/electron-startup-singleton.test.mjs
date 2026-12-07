import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { test } from "node:test"
import vm from "node:vm"
import { fileURLToPath } from "node:url"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const mainSource = fs.readFileSync(path.join(projectRoot, "electron", "main.mjs"), "utf8")

function extractTopLevelFunction(name) {
  const marker = `function ${name}(`
  const start = mainSource.indexOf(marker)
  assert.notEqual(start, -1, `electron/main.mjs 中未找到函数 ${name}`)
  const nextPlain = mainSource.indexOf("\nfunction ", start + marker.length)
  const nextAsync = mainSource.indexOf("\nasync function ", start + marker.length)
  const boundaries = [nextPlain, nextAsync].filter((value) => value !== -1)
  const end = boundaries.length > 0 ? Math.min(...boundaries) : mainSource.length
  return mainSource.slice(start, end).trimEnd()
}

const resolveActionSource = extractTopLevelFunction("resolvePrimaryWindowAction")
const notifyWaitingSource = extractTopLevelFunction("notifyPackagedStartupWaiting")
const showOrCreateSource = extractTopLevelFunction("showOrCreateMainWindow")

function createStartupHarness({ requiresBackendWait = true, withTrayBalloon = true } = {}) {
  const createdWindows = []
  const logs = []
  const balloons = []
  const state = {
    primaryWindow: null,
    mainAppStartupReady: false,
    pendingPrimaryWindowShowAfterStartup: false,
    startupWaitingBalloonShown: false,
  }

  const context = vm.createContext({
    get primaryWindow() {
      return state.primaryWindow
    },
    set primaryWindow(value) {
      state.primaryWindow = value
    },
    get mainAppStartupReady() {
      return state.mainAppStartupReady
    },
    set mainAppStartupReady(value) {
      state.mainAppStartupReady = value
    },
    get pendingPrimaryWindowShowAfterStartup() {
      return state.pendingPrimaryWindowShowAfterStartup
    },
    set pendingPrimaryWindowShowAfterStartup(value) {
      state.pendingPrimaryWindowShowAfterStartup = value
    },
    get startupWaitingBalloonShown() {
      return state.startupWaitingBalloonShown
    },
    set startupWaitingBalloonShown(value) {
      state.startupWaitingBalloonShown = value
    },
    tray: withTrayBalloon
      ? { displayBalloon: (payload) => balloons.push(payload) }
      : {},
    isRuntimeTrayEnabled: () => requiresBackendWait,
    appendElectronMainLog: (message) => logs.push(message),
    createMainWindow: (loadPath, opts) => {
      let minimized = false
      let destroyed = false
      let showCount = 0
      let focusCount = 0
      let restoreCount = 0
      const win = {
        loadPath,
        opts,
        isDestroyed: () => destroyed,
        isMinimized: () => minimized,
        restore: () => {
          minimized = false
          restoreCount += 1
        },
        show: () => {
          showCount += 1
        },
        focus: () => {
          focusCount += 1
        },
        setMinimized: (value) => {
          minimized = value
        },
        destroyWindow: () => {
          destroyed = true
        },
        getStats: () => ({ showCount, focusCount, restoreCount }),
      }
      createdWindows.push(win)
      if (opts?.primary) state.primaryWindow = win
      return win
    },
  })

  const scriptSource = [
    resolveActionSource,
    notifyWaitingSource,
    showOrCreateSource,
    "({ resolvePrimaryWindowAction, showOrCreateMainWindow })",
  ].join("\n\n")
  const api = new vm.Script(scriptSource, {
    filename: "electron/main.mjs#startupSingleton",
  }).runInContext(context)

  return { api, state, createdWindows, logs, balloons }
}

test("后端启动未就绪时收到 second-instance 与托盘点击，仅延迟提示且不提前建窗，就绪后仅建唯一主窗口", () => {
  const { api, state, createdWindows, logs, balloons } = createStartupHarness({ requiresBackendWait: true })

  const firstClick = api.showOrCreateMainWindow("/", { source: "second-instance" })
  assert.equal(firstClick, null)
  assert.equal(createdWindows.length, 0)
  assert.equal(state.pendingPrimaryWindowShowAfterStartup, true)
  assert.equal(balloons.length, 1)

  const secondClick = api.showOrCreateMainWindow("/", { source: "tray-click" })
  assert.equal(secondClick, null)
  assert.equal(createdWindows.length, 0)
  assert.equal(balloons.length, 1, "等待提示气泡只应弹出一次，避免重复打扰")
  assert.ok(logs.some((line) => line.includes("source=second-instance")))
  assert.ok(logs.some((line) => line.includes("still deferred") && line.includes("source=tray-click")))

  state.mainAppStartupReady = true
  const readyWin = api.showOrCreateMainWindow("/", { source: "startup-ready-deferred" })
  assert.ok(readyWin)
  assert.equal(createdWindows.length, 1)
  assert.equal(state.pendingPrimaryWindowShowAfterStartup, false)
  assert.equal(readyWin.opts?.primary, true)
})

test("主窗口已存在（包括最小化/隐藏托盘后）再次触发 second-instance，仅恢复聚焦不新建窗口", () => {
  const { api, state, createdWindows } = createStartupHarness({ requiresBackendWait: true })
  state.mainAppStartupReady = true

  const primary = api.showOrCreateMainWindow("/", { source: "startup-ready" })
  assert.equal(createdWindows.length, 1)
  primary.setMinimized(true)

  const reused = api.showOrCreateMainWindow("/", { source: "second-instance" })
  assert.equal(reused, primary)
  assert.equal(createdWindows.length, 1)
  assert.deepEqual(primary.getStats(), { showCount: 1, focusCount: 1, restoreCount: 1 })
})

test("开发态或无需等待打包后端时直接允许创建主窗口", () => {
  const { api, createdWindows } = createStartupHarness({ requiresBackendWait: false })
  const win = api.showOrCreateMainWindow("/", { source: "dev-startup" })
  assert.ok(win)
  assert.equal(createdWindows.length, 1)
})

test("主进程入口接线：second-instance 与启动完成均经由 showOrCreateMainWindow 门控", () => {
  assert.match(mainSource, /app\.on\("second-instance",\s*\(\)\s*=>\s*\{[\s\S]*showOrCreateMainWindow\("\/",\s*\{\s*source:\s*"second-instance"\s*\}\)/)
  assert.match(mainSource, /await ensurePackagedBackendStarted\(\)[\s\S]*mainAppStartupReady\s*=\s*true[\s\S]*showOrCreateMainWindow\("\/",/)
  assert.doesNotMatch(mainSource, /await ensurePackagedBackendStarted\(\)[\s\S]{0,300}\n\s*createMainWindow\("\/",\s*\{\s*primary:\s*true\s*\}\)/)
})
