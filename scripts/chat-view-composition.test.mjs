import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import React from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const component = (name) => readFileSync(path.join(projectRoot, "src/features/chat/components", name), "utf8")
const desktopView = component("DesktopChatView.tsx")
const mobileView = component("MobileChatView.tsx")
const agentHeader = component("ChatAgentHeader.tsx")
const chatPage = component("ChatPage.tsx")

let viteServer
let composerModule

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  composerModule = await viteServer.ssrLoadModule("/src/features/chat/components/Composer.tsx")
})

after(async () => {
  await viteServer?.close()
})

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

test("Composer outer container remains transparent without a rectangular backdrop or top border", () => {
  const { Composer } = composerModule
  for (const [presentation, expectedRadius] of [["desktop", "rounded-2xl"], ["mobile", "rounded-xl"]]) {
    const html = renderToStaticMarkup(
      React.createElement(Composer, {
        sceneId: "scene-test",
        agentInstanceId: "agent-test",
        presentation,
        onSubmit: () => {},
      }),
    )
    const match = html.match(/^<div class="([^"]+)"><div class="([^"]+)"/)
    assert.ok(match, `Expected nested wrapper and card divs in ${presentation} Composer markup`)
    const [, outerClass, innerClass] = match
    assert.match(outerClass, /\bshrink-0\b/)
    assert.doesNotMatch(outerClass, /\bbg-|\bborder-t\b/)
    assert.match(innerClass, new RegExp(`\\b${expectedRadius}\\b`))
  }
})
