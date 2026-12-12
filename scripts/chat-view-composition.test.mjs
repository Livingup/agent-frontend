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

test("policy switch defers to runtime history and only applies successful changes", async () => {
  assert.doesNotMatch(agentHeader, /getAgentRuntimeState|enable_openai_responses_compact/)
  assert.match(agentHeader, /switchPolicyMutation\.mutate\(/)
  const stubs = {
    "/features/chat/model/chatStore.ts": `export const updates = []; export const useChatStore = select => select({ setAgentInstance: (...a) => updates.push(a) })`,
    "/features/chat/runtime/chatEventCoordinator.ts": `export const messages = []; export const chatEventCoordinator = { dispatchAssistantMessage: (...a) => messages.push(a) }`,
    "/shared/interaction/AppInteractionProvider.tsx": `export const warnings = []; export const useAppConfirm = () => option => warnings.push(option)`,
    "/features/chat/api/agentRuntimeApi.ts": `export const switchAgentInstanceLlmPolicy = (id, body) => ({ instance_id: id, ...body })`,
  }
  const server = await createServer({
    root: projectRoot, appType: "custom", logLevel: "silent", server: { middlewareMode: true },
    plugins: [{
      name: "policy-switch-test", enforce: "pre",
      load(id) {
        return Object.entries(stubs).find(([suffix]) => id.endsWith(suffix))?.[1]
      },
    }],
  })
  try {
    const load = path => server.ssrLoadModule(`/src/${path}`)
    const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query")
    const { useSwitchAgentPolicy } = await load("features/chat/hooks/useSwitchAgentPolicy.ts")
    const { HttpError } = await load("shared/api/httpClient.ts")
    const { updates } = await load("features/chat/model/chatStore.ts")
    const { messages } = await load("features/chat/runtime/chatEventCoordinator.ts")
    const { warnings } = await load("shared/interaction/AppInteractionProvider.tsx")
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } })
    let mutation
    function Probe() {
      mutation = useSwitchAgentPolicy("root")
      return null
    }
    renderToStaticMarkup(React.createElement(QueryClientProvider, { client }, React.createElement(Probe)))
    const args = { sceneId: "s", instanceId: "child", llmPolicyGroupId: "target" }
    await mutation.mutateAsync(args)
    assert.deepEqual(updates, [["s", { instance_id: "child", llm_policy_group_id: "target" }]])
    const { options } = client.getMutationCache().getAll()[0]
    options.onError(new HttpError("压缩消息不可回放", 400, { code: "openai_compaction_incompatible" }), args)
    assert.equal(warnings.length, 1)
    assert.equal(warnings[0].description, "压缩消息不可回放")
    assert.equal(messages.length, 0)
    options.onError(new HttpError("other", 400, {}), args)
    assert.equal(messages.length, 1)
    assert.equal(warnings.length, 1)
    assert.equal(updates.length, 1)
    client.clear()
  } finally {
    await server.close()
  }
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
