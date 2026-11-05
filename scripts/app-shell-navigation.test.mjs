import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const shellSource = (name) => readFileSync(path.join(projectRoot, "src/shared/layout", name), "utf8")
const desktopHeaderSource = shellSource("DesktopShellHeader.tsx")
const mobileHeaderSource = shellSource("MobileShellHeader.tsx")
const appShellSource = shellSource("AppShell.tsx")

let viteServer
let navigationModule

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  navigationModule = await viteServer.ssrLoadModule("/src/shared/layout/appShellNavigation.ts")
})

after(async () => {
  await viteServer?.close()
})

test("desktop web and Electron receive the complete configuration navigation", () => {
  const navigation = navigationModule.getAppShellNavigation(false)
  assert.deepEqual(navigation.mainItems.map((item) => item.label), [
    "Agent", "MCP", "Skill", "Memory", "LLM", "Compression", "LACP", "Tools",
  ])
  assert.deepEqual(navigation.utilityItems.map((item) => item.label), ["Settings", "log"])
  assert.equal(navigation.showSecondaryNavigation, true)
  assert.deepEqual(navigation.mainItems.find((item) => item.to === "/agents").children.map((item) => item.to), [
    "/agents/definitions", "/agents/prompts", "/agents/variables",
  ])
  assert.deepEqual(navigation.mainItems.find((item) => item.to === "/llm").children.map((item) => item.to), [
    "/llm/policies", "/llm/providers", "/llm/models",
  ])
})

test("mobile web exposes no configuration links or configuration secondary navigation", () => {
  const navigation = navigationModule.getAppShellNavigation(true)
  assert.deepEqual(navigation.mainItems, [])
  assert.deepEqual(navigation.utilityItems, [])
  assert.equal(navigation.showSecondaryNavigation, false)
})

test("mobile policy does not mutate the shared desktop navigation", () => {
  navigationModule.getAppShellNavigation(true)
  const desktopNavigation = navigationModule.getAppShellNavigation(false)
  assert.equal(desktopNavigation.mainItems.length, 8)
  assert.equal(desktopNavigation.utilityItems.length, 2)
  assert.equal(desktopNavigation.showSecondaryNavigation, true)
})

test("Desktop and Mobile Headers use shared actions without giving mobile configuration navigation", () => {
  assert.match(desktopHeaderSource, /mainItems\.map/)
  assert.match(desktopHeaderSource, /utilityItems\.map/)
  assert.match(desktopHeaderSource, /<ShellHeaderActions/)
  assert.match(mobileHeaderSource, /<ShellHeaderActions/)
  assert.doesNotMatch(mobileHeaderSource, /\bNavLink\b|mainItems|utilityItems|\/settings|\/logs|\/agents|\/llm/)
})

test("AppShell selects one header variant and leaves account state to the shared action component", () => {
  assert.match(appShellSource, /isMobileShell \? \(/)
  assert.match(appShellSource, /<MobileShellHeader/)
  assert.match(appShellSource, /<DesktopShellHeader/)
  assert.doesNotMatch(appShellSource, /useRuntimeSession|accountMenuOpen|accountMenuRef/)
})
