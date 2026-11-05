import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { test } from "node:test"
import vm from "node:vm"
import { fileURLToPath } from "node:url"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const mainSource = fs.readFileSync(path.join(projectRoot, "electron", "main.mjs"), "utf8")

/**
 * 从 electron/main.mjs 中摘取顶层函数源码。
 *
 * 不用大括号配平：函数体里含有带 `{` / `}` 的正则字面量（如 extractYamlEnvironmentPlaceholderKeys
 * 的占位符正则），配平会提前截断。顶层函数声明一律顶格书写，因此用「下一个顶层
 * function / async function」作为边界。
 */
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

const placeholderKeysSource = extractTopLevelFunction("extractYamlEnvironmentPlaceholderKeys")
const packagedEnvironmentSource = extractTopLevelFunction("createPackagedBackendEnvironment")

const LOG_FILES = {
  stdoutPath: "C:/userData/logs/backend-stdout.log",
  stderrPath: "C:/userData/logs/backend-stderr.log",
}

function buildPackagedEnvironment(hostEnv, rawConfigYaml = "") {
  const context = vm.createContext({
    process: { env: { ...hostEnv } },
    packagedBackendLogFilePath: (streamName) => `C:/userData/logs/backend-${streamName}.log`,
    packagedBackendRuntimeDir: () => "C:/userData/runtime",
  })
  const scriptSource = [
    placeholderKeysSource,
    packagedEnvironmentSource,
    "createPackagedBackendEnvironment",
  ].join("\n\n")
  const factory = new vm.Script(scriptSource, {
    filename: "electron/main.mjs#createPackagedBackendEnvironment",
  }).runInContext(context)
  const hostEnvAfterCall = context.process.env
  const packagedEnv = factory(LOG_FILES, rawConfigYaml)
  return { packagedEnv, hostEnvAfterCall }
}

test("正式版后端继承宿主设置的 SPREAD_AI_RUNTIME_LOG_LEVEL", () => {
  const { packagedEnv } = buildPackagedEnvironment({ SPREAD_AI_RUNTIME_LOG_LEVEL: "INFO" })
  assert.equal(packagedEnv.SPREAD_AI_RUNTIME_LOG_LEVEL, "INFO")
})

test("继承的日志级别会去掉首尾空白", () => {
  const { packagedEnv } = buildPackagedEnvironment({ SPREAD_AI_RUNTIME_LOG_LEVEL: "  debug  " })
  assert.equal(packagedEnv.SPREAD_AI_RUNTIME_LOG_LEVEL, "debug")
})

test("宿主未设置日志级别时，正式版后端不注入该变量（回落默认 DEBUG）", () => {
  const { packagedEnv } = buildPackagedEnvironment({ PATH: "C:/Windows" })
  assert.equal(Object.hasOwn(packagedEnv, "SPREAD_AI_RUNTIME_LOG_LEVEL"), false)
})

test("宿主日志级别为空白时同样不注入", () => {
  const { packagedEnv } = buildPackagedEnvironment({ SPREAD_AI_RUNTIME_LOG_LEVEL: "   " })
  assert.equal(Object.hasOwn(packagedEnv, "SPREAD_AI_RUNTIME_LOG_LEVEL"), false)
})

test("其它 SPREAD_AI_/VITE_ 变量与 yaml 占位符键仍被剥离", () => {
  const { packagedEnv } = buildPackagedEnvironment(
    {
      SPREAD_AI_RUNTIME_LOG_LEVEL: "DEBUG",
      SPREAD_AI_DATA_ROOT: "C:/leak",
      SPREAD_AI_SOMETHING_ELSE: "leak",
      VITE_API_BASE: "leak",
      SPREAD_AI_FROM_YAML: "leak",
      KEEP_ME: "kept",
      ELECTRON_RUN_AS_NODE: "1",
    },
    "service:\n  env: ${SPREAD_AI_FROM_YAML:-fallback}\n",
  )
  assert.equal(packagedEnv.SPREAD_AI_RUNTIME_LOG_LEVEL, "DEBUG")
  assert.equal(packagedEnv.KEEP_ME, "kept")
  assert.equal(Object.hasOwn(packagedEnv, "SPREAD_AI_DATA_ROOT"), false)
  assert.equal(Object.hasOwn(packagedEnv, "SPREAD_AI_SOMETHING_ELSE"), false)
  assert.equal(Object.hasOwn(packagedEnv, "VITE_API_BASE"), false)
  assert.equal(Object.hasOwn(packagedEnv, "SPREAD_AI_FROM_YAML"), false)
  assert.equal(Object.hasOwn(packagedEnv, "ELECTRON_RUN_AS_NODE"), false)
})

test("始终写入四个正式版日志/运行目录变量", () => {
  const { packagedEnv } = buildPackagedEnvironment({})
  assert.equal(packagedEnv.SPREAD_AI_DESKTOP_BACKEND_STDOUT_LOG, LOG_FILES.stdoutPath)
  assert.equal(packagedEnv.SPREAD_AI_DESKTOP_BACKEND_STDERR_LOG, LOG_FILES.stderrPath)
  assert.equal(packagedEnv.SPREAD_AI_DESKTOP_BACKEND_ERROR_LOG, "C:/userData/logs/backend-error.log")
  assert.equal(packagedEnv.SPREAD_AI_BACKEND_RUNTIME_DIR, "C:/userData/runtime")
})

test("不修改宿主 process.env", () => {
  const { hostEnvAfterCall } = buildPackagedEnvironment({
    SPREAD_AI_RUNTIME_LOG_LEVEL: "WARNING",
    SPREAD_AI_DATA_ROOT: "C:/host",
    ELECTRON_RUN_AS_NODE: "1",
  })
  assert.equal(hostEnvAfterCall.SPREAD_AI_RUNTIME_LOG_LEVEL, "WARNING")
  assert.equal(hostEnvAfterCall.SPREAD_AI_DATA_ROOT, "C:/host")
  assert.equal(hostEnvAfterCall.ELECTRON_RUN_AS_NODE, "1")
})
