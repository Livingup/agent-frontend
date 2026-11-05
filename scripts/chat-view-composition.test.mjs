import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const component = (name) => readFileSync(path.join(projectRoot, "src/features/chat/components", name), "utf8")
const desktopView = component("DesktopChatView.tsx")
const mobileView = component("MobileChatView.tsx")
const agentHeader = component("ChatAgentHeader.tsx")
const chatPage = component("ChatPage.tsx")

test("Desktop and Mobile Views do not create queries, mutations, controllers or Scene communication", () => {
  for (const source of [desktopView, mobileView]) {
    assert.doesNotMatch(source, /\buse(?:Query|Mutation)\s*\(/)
    assert.doesNotMatch(source, /\buseChatPageController\s*\(/)
    assert.doesNotMatch(source, /\buseSceneCommunication\s*\(/)
    assert.doesNotMatch(source, /\battachScene\s*\(/)
  }
})

test("Desktop and Mobile Views reuse the same Agent header, workspace and Composer adapters", () => {
  for (const source of [desktopView, mobileView]) {
    assert.match(source, /<ChatAgentHeader/)
    assert.match(source, /<ChatAgentComposer/)
    assert.match(source, /ChatWorkspacePanel/)
    assert.match(source, /ChatViewProps/)
  }
})

test("new multi-end view adapters use shared theme tokens instead of fixed legacy colors", () => {
  const forbiddenThemeClasses = /bg-\[#|(?:bg|text|border)-slate-|text-blue-|bg-white(?:\/|\b)|amber-/
  for (const source of [desktopView, mobileView, agentHeader]) {
    assert.doesNotMatch(source, forbiddenThemeClasses)
  }
})

test("ChatPage owns one shared controller and selects the two views at the composition boundary", () => {
  assert.equal((chatPage.match(/\buseChatPageController\s*\(/g) ?? []).length, 1)
  assert.match(chatPage, /isMobileLayout \? \(/)
  assert.match(chatPage, /<MobileChatView/)
  assert.match(chatPage, /<DesktopChatView/)
  assert.match(chatPage, /const viewProps: ChatViewProps/)
})
