import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import React from "react"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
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
let chatAgentHeaderModule

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  composerModule = await viteServer.ssrLoadModule("/src/features/chat/components/Composer.tsx")
  chatAgentHeaderModule = await viteServer.ssrLoadModule("/src/features/chat/components/ChatAgentHeader.tsx")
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
    assert.equal(typeof mutation.isSwitchingFor, "function")
    assert.equal(typeof mutation.getErrorFor, "function")
    assert.equal(mutation.isSwitchingFor("s", "child"), false)
    assert.equal(mutation.getErrorFor("s", "child"), null)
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

const HEADER_ROOT_ID = "agent-instance-root-test"
const HEADER_CHILD_ID = "agent-instance-child-test"

function renderAgentHeader({
  isMobileLayout,
  released,
  activeSceneId = "scene-header-test",
  selectedInstanceId = HEADER_CHILD_ID,
  availablePolicies = [],
  switchPolicyMutation,
}) {
  const { ChatAgentHeader } = chatAgentHeaderModule
  const rootInstance = { instance_id: HEADER_ROOT_ID, agent_definition_id: "task-orchestrator", status: "running" }
  const childInstance = {
    instance_id: HEADER_CHILD_ID,
    agent_definition_id: "problem-worker",
    status: released ? "released" : "running",
  }
  const instance = selectedInstanceId === HEADER_ROOT_ID ? rootInstance : childInstance
  return renderToStaticMarkup(
    React.createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
      React.createElement(ChatAgentHeader, {
        controller: {
          availableAgents: [
            { agent_id: "task-orchestrator", name: "任务指挥中枢" },
            { agent_id: "problem-worker", name: "通用问题求解器" },
          ],
          availablePolicies,
          refetchChatConfigOptions: () => {},
          switchPolicyMutation: switchPolicyMutation ?? {
            isPending: false,
            error: null,
            isSwitchingFor: () => false,
            getErrorFor: () => null,
            mutate: () => {},
          },
        },
        fallback: null,
        activeSceneId,
        agentInstance: instance,
        sceneAgentInstances: [rootInstance, childInstance],
        rootAgentInstanceId: HEADER_ROOT_ID,
        parentChildRelations: [
          { parent_instance_id: HEADER_ROOT_ID, child_instance_id: HEADER_CHILD_ID, released },
        ],
        sceneRunStatus: "idle",
        sceneTaskId: null,
        activeCommunicationView: null,
        currentWorkspacePath: "G:/project/agent",
        isRootAgentPanel: selectedInstanceId === HEADER_ROOT_ID,
        composerTextAreaRef: { current: null },
        onSelectAgentInstance: () => {},
        onCloseAgentInstancePanel: () => {},
        onRetryActiveCommunication: () => {},
        onSubmitUserMessage: () => {},
        onRecallQueuedUserMessage: () => {},
        onCopyWorkspacePathsToComposer: () => {},
        chatDebug: () => {},
        recordMobileChatDebugLog: () => {},
        showMobileSendDiagnostic: () => {},
        isMobileLayout,
      }),
    ),
  )
}

function selectedAgentTabClass(html) {
  const match = html.match(/<div role="tab" aria-selected="true"[^>]*class="([^"]*)"/)
  assert.ok(match, "selected agent instance tab must be rendered")
  return match[1]
}

test("selected released child agent tab sizes to its content instead of keeping a fixed min width", () => {
  for (const [isMobileLayout, floorClass, heightClass] of [[false, "min-w-[18rem]", "h-9"], [true, "min-w-[13rem]", "h-10"]]) {
    const html = renderAgentHeader({ isMobileLayout, released: true })
    const selectedClass = selectedAgentTabClass(html)
    assert.ok(!selectedClass.includes(floorClass), `released tab must not keep ${floorClass}: ${selectedClass}`)
    assert.doesNotMatch(selectedClass, /min-w-\[/, `released tab must not carry any min width floor: ${selectedClass}`)
    assert.match(selectedClass, new RegExp(`\\b${heightClass}\\b`))
    assert.match(selectedClass, /\bpr-2\b/)
    assert.match(html, /关闭已释放的子 Agent 面板/)
    assert.match(html, /max-w-44|max-w-40/)
  }
})

test("running agent tab keeps its fixed min width and full runtime controls", () => {
  for (const [isMobileLayout, floorClass, heightClass] of [[false, "min-w-[18rem]", "h-9"], [true, "min-w-[13rem]", "h-10"]]) {
    const html = renderAgentHeader({ isMobileLayout, released: false })
    const selectedClass = selectedAgentTabClass(html)
    assert.ok(selectedClass.includes(floorClass), `running tab must keep ${floorClass}: ${selectedClass}`)
    assert.match(selectedClass, new RegExp(`\\b${heightClass}\\b`))
    assert.doesNotMatch(html, /关闭已释放的子 Agent 面板/)
  }
})

test("ChatAgentHeader scopes policy switch errors and pending state to the failing scene and instance", () => {
  const blockedMessage = "当前会话已包含 OpenAI Responses 云端压缩消息"
  const switchPolicyMutation = {
    isPending: true,
    error: new Error(blockedMessage),
    isSwitchingFor: (sceneId, instanceId) => sceneId === "scene-a" && instanceId === HEADER_ROOT_ID,
    getErrorFor: (sceneId, instanceId) => (sceneId === "scene-a" && instanceId === HEADER_ROOT_ID ? blockedMessage : null),
    mutate: () => {},
  }
  const availablePolicies = [{ policy_group_id: "p1", name: "Policy 1" }]

  // Failing instance in failing scene renders error with title tooltip and switching spinner.
  const failingHtml = renderAgentHeader({
    isMobileLayout: false,
    released: false,
    activeSceneId: "scene-a",
    selectedInstanceId: HEADER_ROOT_ID,
    availablePolicies,
    switchPolicyMutation,
  })
  assert.match(failingHtml, new RegExp(`title="${blockedMessage}"`))
  assert.match(failingHtml, new RegExp(`>${blockedMessage}</div>`))
  assert.match(failingHtml, /<select[^>]*disabled=""[^>]*aria-label="切换 LLM 策略"/)
  assert.doesNotMatch(failingHtml, /lucide-chevron-down/)

  // Sibling child instance in the same scene must NOT inherit the root's error or disabled switching state.
  const siblingHtml = renderAgentHeader({
    isMobileLayout: false,
    released: false,
    activeSceneId: "scene-a",
    selectedInstanceId: HEADER_CHILD_ID,
    availablePolicies,
    switchPolicyMutation,
  })
  assert.doesNotMatch(siblingHtml, /OpenAI Responses/)
  assert.doesNotMatch(siblingHtml, /<select[^>]*disabled=""[^>]*aria-label="切换 LLM 策略"/)
  assert.match(siblingHtml, /lucide-chevron-down/)

  // Same instance ID in another scene (or different scene) must NOT inherit the error or switching state.
  const otherSceneHtml = renderAgentHeader({
    isMobileLayout: false,
    released: false,
    activeSceneId: "scene-b",
    selectedInstanceId: HEADER_ROOT_ID,
    availablePolicies,
    switchPolicyMutation,
  })
  assert.doesNotMatch(otherSceneHtml, /OpenAI Responses/)
  assert.doesNotMatch(otherSceneHtml, /<select[^>]*disabled=""[^>]*aria-label="切换 LLM 策略"/)
  assert.match(otherSceneHtml, /lucide-chevron-down/)
})
