import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
let viteServer
let lacpPolling
let runtimeConfig

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  lacpPolling = await viteServer.ssrLoadModule("/src/features/chat/model/lacpPolling.ts")
  runtimeConfig = await viteServer.ssrLoadModule("/src/features/chat/runtime/runtimeConfig.ts")
})

after(async () => {
  await viteServer?.close()
})

test("LACP polling stops in stable states and retains transition/recovery fallbacks", () => {
  assert.equal(lacpPolling.lacpStatusRefetchInterval(undefined), 5_000)
  assert.equal(lacpPolling.lacpStatusRefetchInterval({ enabled: false, connected: false }), false)
  assert.equal(lacpPolling.lacpStatusRefetchInterval({ enabled: true, connected: true }), 30_000)
  assert.equal(lacpPolling.lacpStatusRefetchInterval({ enabled: true, connected: false }), 5_000)
  assert.equal(lacpPolling.lacpRegistrationRefetchInterval({ status: "registering" }), 2_000)
  assert.equal(lacpPolling.lacpRegistrationRefetchInterval({ status: "unregistering" }), 2_000)
  assert.equal(lacpPolling.lacpRegistrationRefetchInterval({ status: "registered" }), false)
  assert.equal(lacpPolling.lacpRegistrationRefetchInterval({ status: "disabled" }), false)
  assert.equal(lacpPolling.lacpRegistrationRefetchInterval({ status: "failed" }), false)
})

test("Git and execution-process request policies rely on backend SSE push without foreground polling", () => {
  const appShell = readFileSync(path.join(projectRoot, "src/shared/layout/AppShell.tsx"), "utf8")
  assert.ok(appShell.includes("staleTime: Infinity"))
  assert.ok(appShell.includes("refetchInterval: false"))
  assert.ok(appShell.includes("refetchIntervalInBackground: false"))
  assert.ok(appShell.includes("refetchOnWindowFocus: false"))
  assert.equal(runtimeConfig.CHAT_BUBBLE_CONTENT_DELTA_PERSIST_DELAY_MS, 1_000)
})

test("LACP and Git status ephemeral SSE pushes are wired end-to-end on the frontend consumer", () => {
  const agentRuntimeApi = readFileSync(path.join(projectRoot, "src/features/chat/api/agentRuntimeApi.ts"), "utf8")
  const sceneCommunication = readFileSync(path.join(projectRoot, "src/features/chat/runtime/sceneCommunication.ts"), "utf8")
  const chatPage = readFileSync(path.join(projectRoot, "src/features/chat/components/ChatPage.tsx"), "utf8")
  assert.ok(agentRuntimeApi.includes('export const COMMUNICATION_SSE_LACP_UPDATED_EVENT_TYPE = "communication.lacp_updated"'))
  assert.ok(
    agentRuntimeApi.includes(
      'export const COMMUNICATION_SSE_WORKSPACE_GIT_STATUS_UPDATED_EVENT_TYPE = "communication.workspace_git_status_updated"',
    ),
  )
  assert.ok(agentRuntimeApi.includes("COMMUNICATION_SSE_WORKSPACE_GIT_STATUS_UPDATED_EVENT_TYPE"))
  assert.ok(sceneCommunication.includes("activity.eventType === COMMUNICATION_SSE_LACP_UPDATED_EVENT_TYPE"))
  assert.ok(sceneCommunication.includes("callbacks.onLacpUpdated?.(activity.data as LacpRealtimeUpdatePayload)"))
  assert.ok(sceneCommunication.includes("activity.eventType === COMMUNICATION_SSE_WORKSPACE_GIT_STATUS_UPDATED_EVENT_TYPE"))
  assert.ok(sceneCommunication.includes("callbacks.onWorkspaceGitStatusUpdated?.(activity.data as WorkspaceGitStatusResponse)"))
  assert.ok(chatPage.includes('queryClient.setQueryData(["chat", "lacp-status"], payload.status)'))
  assert.ok(chatPage.includes('["chat", "lacp-instance-registration", payload.registration.instance_id]'))
  assert.ok(chatPage.includes('queryClient.setQueryData(["workspace", "git-status", payload.workspace_path], payload)'))
  assert.equal(chatPage.includes('queryClient.invalidateQueries({ queryKey: ["workspace", "git-status"] })'), false)
})
