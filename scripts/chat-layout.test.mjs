import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

let viteServer
let layoutModule
let runtimeConfig

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  layoutModule = await viteServer.ssrLoadModule("/src/features/chat/hooks/useDesktopChatLayout.ts")
  runtimeConfig = await viteServer.ssrLoadModule("/src/features/chat/runtime/runtimeConfig.ts")
})

after(async () => {
  await viteServer?.close()
})

function options(overrides = {}) {
  return {
    isMobileLayout: false,
    showTerminalPanel: false,
    showWorkspacePanel: false,
    terminalPanelWidth: 360,
    workspacePanelWidth: 260,
    ...overrides,
  }
}

test("mobile always uses one shrinkable column regardless of desktop panel preferences", () => {
  assert.equal(layoutModule.buildChatGridTemplateColumns(options({
    isMobileLayout: true,
    showTerminalPanel: true,
    showWorkspacePanel: true,
  })), "minmax(0,1fr)")
})

test("desktop uses only the central conversation column when auxiliary panels are hidden", () => {
  assert.equal(layoutModule.buildChatGridTemplateColumns(options()), `minmax(${runtimeConfig.MIN_CHAT_PANEL_WIDTH_PX}px,1fr)`)
})

test("desktop composes workspace, conversation and terminal columns with shared separators", () => {
  const result = layoutModule.buildChatGridTemplateColumns(options({ showTerminalPanel: true, showWorkspacePanel: true }))
  const separator = `${runtimeConfig.SPLIT_SEPARATOR_WIDTH_PX}px`
  assert.equal(result, [
    "260px", separator,
    `minmax(${runtimeConfig.MIN_CHAT_PANEL_WIDTH_PX}px,1fr)`,
    separator, "360px",
  ].join(" "))
})
