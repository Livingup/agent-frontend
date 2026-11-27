import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

let viteServer
let rulesMod
let storeMod

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  rulesMod = await viteServer.ssrLoadModule("/src/features/lasp-hub/model/laspHubRules.ts")
  storeMod = await viteServer.ssrLoadModule("/src/features/lasp-hub/model/laspHubStore.ts")
})

after(async () => {
  await viteServer?.close()
})

const sampleClients = [
  {
    client_id: "cli-local",
    client_type: "spread-ai",
    capabilities: { can_create: true },
    agents: [{ agent_id: "coder", name: "Coder" }],
    online: true,
  },
  {
    client_id: "cli-remote",
    client_type: "antigravity",
    capabilities: { can_create: true },
    agents: [],
    online: false,
  },
]

const sampleInstances = [
  {
    instance_id: "inst-alpha-01",
    client_id: "cli-local",
    client_type: "spread-ai",
    agent_id: "coder",
    agent_name: "Coder",
    workspace_path: "G:\\project\\agent",
    nickname: "后端重构",
    active_epoch: 1,
    acked_seq: 3,
    state: "waiting_input",
    deleted: false,
  },
  {
    instance_id: "inst-beta-02",
    client_id: "cli-local",
    client_type: "spread-ai",
    agent_id: "qa",
    agent_name: "QA",
    workspace_path: "/srv/repos/demo-web/",
    nickname: null,
    active_epoch: 2,
    acked_seq: 0,
    state: "executing",
    deleted: false,
  },
]

test("clientProductDisplayName returns clean product title without client hash ID", () => {
  assert.equal(rulesMod.clientProductDisplayName("antigravity", "antigravity-791f93ed"), "Antigravity")
  assert.equal(rulesMod.clientProductDisplayName("spread-ai", "spread-ai-991713ef"), "Spread AI")
  assert.equal(rulesMod.clientProductDisplayName("claude-code", "claude-code-abcd1234"), "Claude Code")
  assert.equal(rulesMod.clientProductDisplayName("codex", "codex-00112233"), "Codex")
  assert.equal(rulesMod.clientProductDisplayName("custom-runner", "custom-runner-12ab"), "Custom Runner")
})

test("extractLeadingAtQuery triggers only at very start for @ or / without body whitespace", () => {
  assert.equal(rulesMod.extractLeadingAtQuery("@"), "")
  assert.equal(rulesMod.extractLeadingAtQuery("/"), "")
  assert.equal(rulesMod.extractLeadingAtQuery("   @后端"), "后端")
  assert.equal(rulesMod.extractLeadingAtQuery("   /后端"), "后端")
  assert.equal(rulesMod.extractLeadingAtQuery("请看下 @后端重构"), null)
  assert.equal(rulesMod.extractLeadingAtQuery("请看下 /后端重构"), null)
  assert.equal(rulesMod.extractLeadingAtQuery("@后端重构 你好"), null)
  assert.equal(rulesMod.extractLeadingAtQuery("/后端重构 你好"), null)
})

test("resolveLeadingAtCommand enforces strict binary leading-@ or leading-/ vs router dispatch", () => {
  assert.deepEqual(
    rulesMod.resolveLeadingAtCommand("@后端重构 修复 LASP 单测", sampleInstances),
    { mode: "direct", targetInstanceId: "inst-alpha-01", body: "修复 LASP 单测" },
  )
  assert.deepEqual(
    rulesMod.resolveLeadingAtCommand("/后端重构 修复 LASP 单测", sampleInstances),
    { mode: "direct", targetInstanceId: "inst-alpha-01", body: "修复 LASP 单测" },
  )
  assert.deepEqual(
    rulesMod.resolveLeadingAtCommand("@inst-alpha-01 检查 SSE", sampleInstances, "inst-alpha-01"),
    { mode: "direct", targetInstanceId: "inst-alpha-01", body: "检查 SSE" },
  )
  assert.deepEqual(
    rulesMod.resolveLeadingAtCommand("检查 SSE", sampleInstances, "inst-alpha-01"),
    { mode: "direct", targetInstanceId: "inst-alpha-01", body: "检查 SSE" },
  )
  assert.deepEqual(
    rulesMod.resolveLeadingAtCommand("请转发给 @后端重构 查下日志", sampleInstances),
    { mode: "router", targetInstanceId: null, body: "请转发给 @后端重构 查下日志" },
  )
  const invalid = rulesMod.resolveLeadingAtCommand("@unknown hello", sampleInstances)
  assert.equal(invalid.mode, "invalid_at")
})

test("buildClientProjectInstanceTree groups Client -> Project -> Instance cleanly", () => {
  assert.equal(rulesMod.shortWorkspaceName("G:\\project\\agent"), "agent")
  assert.equal(rulesMod.shortWorkspaceName("/srv/repos/demo-web/"), "demo-web")

  const tree = rulesMod.buildClientProjectInstanceTree(sampleClients, sampleInstances)
  assert.equal(tree.length, 2)
  assert.equal(tree[0].client.client_id, "cli-local")
  assert.equal(tree[0].projects.length, 2)
  assert.equal(tree[0].projects[0].short_name, "demo-web")
  assert.equal(tree[0].projects[1].short_name, "agent")
  assert.equal(tree[0].projects[1].instances[0].instance_id, "inst-alpha-01")
  assert.equal(rulesMod.filterAtMentionCandidates("demo-web", sampleInstances).length, 1)
})

test("laspHubStore enforces generation guard, deduplication, epoch isolation, and interaction resolution", () => {
  const store = storeMod.useLaspHubStore
  store.getState().resetAll()

  const staleGen = store.getState().bumpGeneration()
  store.getState().bumpGeneration()

  const baseSnapshot = {
    stream_id: "lasp-hub-global",
    event_stream_url: "/api/communication/streams/lasp-hub-global/events",
    settings: {
      router_llm_policy_group_id: "pol-1",
      api_key_configured: true,
      api_key_preview: "lasp_abc...xyz",
      require_api_key_on_loopback: false,
    },
    clients: sampleClients,
    instances: sampleInstances,
    messages: [
      {
        entry_id: "uplink:inst-alpha-01:1:1",
        role: "interaction",
        kind: "interaction_request",
        source: "agent",
        content: "选择方案",
        created_at: "2026-11-27T00:00:00Z",
        instance_id: "inst-alpha-01",
        epoch: 1,
        seq: 1,
        attachments: [],
        interaction_id: "int-1",
        interaction_options: ["A", "B"],
        interaction_resolved: false,
        routed_by_steward: false,
      },
    ],
    limits: { max_attachments_per_message: 4, max_attachment_total_bytes: 2 * 1024 * 1024 },
  }

  // Stale generation MUST be rejected
  assert.equal(store.getState().hydrateSnapshot(baseSnapshot, staleGen), false)
  assert.equal(store.getState().hydrated, false)

  const currentGen = store.getState().generation
  assert.equal(store.getState().hydrateSnapshot(baseSnapshot, currentGen), true)
  assert.equal(store.getState().hydrated, true)
  assert.equal(store.getState().messages.length, 1)

  // Duplicate append is ignored
  store.getState().appendMessage(baseSnapshot.messages[0])
  assert.equal(store.getState().messages.length, 1)

  // Interaction resolution flips flag in place
  store.getState().markInteractionResolved("inst-alpha-01", 1, "int-1")
  assert.equal(store.getState().messages[0].interaction_resolved, true)

  // Reset removes previous-epoch messages and updates epoch
  store.getState().resetInstanceEpoch({ ...sampleInstances[0], active_epoch: 2, state: "idle_empty" }, 1)
  assert.equal(store.getState().messages.length, 0)
  assert.equal(
    store.getState().instances.find((i) => i.instance_id === "inst-alpha-01").active_epoch,
    2,
  )

  store.getState().markInstanceDeleted("inst-alpha-01")
  assert.equal(
    store.getState().instances.some((i) => i.instance_id === "inst-alpha-01"),
    false,
  )
})

test("Shell header, Electron main singleton, redesigned UI boundaries, and router stay compliant", () => {
  const headerSource = readFileSync(
    path.join(projectRoot, "src/shared/layout/ShellHeaderActions.tsx"),
    "utf8",
  )
  const mainSource = readFileSync(path.join(projectRoot, "electron/main.mjs"), "utf8")
  const preloadSource = readFileSync(path.join(projectRoot, "electron/preload.cjs"), "utf8")
  const routerSource = readFileSync(path.join(projectRoot, "src/app/router.tsx"), "utf8")
  const pageSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/LaspHubPage.tsx"),
    "utf8",
  )
  const sidebarSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/ManagedTreeSidebar.tsx"),
    "utf8",
  )
  const composerSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/ComposerBar.tsx"),
    "utf8",
  )
  const modalSource = readFileSync(
    path.join(projectRoot, "src/features/lasp-hub/components/LaspHubSettingsModal.tsx"),
    "utf8",
  )

  assert.match(headerSource, /runtimeSession\.authenticated\s*&&\s*!isMobileShell/)
  assert.match(headerSource, /window\.open\("\/lasp-hub",\s*"spread-ai-lasp-hub"\)/)
  assert.doesNotMatch(headerSource, /window\.open\("\/lasp-hub"[^)]*noreferrer/)

  assert.match(mainSource, /function showOrCreateLaspHubWindow\(\)/)
  assert.match(mainSource, /createMainWindow\("\/lasp-hub",\s*\{\s*primary:\s*false\s*\}\)/)
  assert.match(mainSource, /targetUrl\.pathname\s*===\s*"\/lasp-hub"/)
  assert.match(mainSource, /spread:open-main-window-route/)
  assert.match(preloadSource, /openMainWindowRoute/)

  assert.match(routerSource, /path:\s*"\/lasp-hub"/)

  // LASP Hub page & redesigned component invariants
  assert.match(pageSource, /<DesktopShellHeader/)
  assert.match(pageSource, /hideLaspHubEntry/)
  assert.doesNotMatch(pageSource, /CreateInstanceModal|新建受管实例|实时通道已连接/)
  assert.doesNotMatch(sidebarSource, /CreateInstance|新建|border-dashed/)
  assert.match(sidebarSource, /clientProductDisplayName/)
  assert.doesNotMatch(composerSource, /\.\.\/api\/laspHubApi|<AtSign/)
  assert.match(composerSource, /onSelectRouterPolicy/)
  assert.match(modalSource, /createPortal/)
  assert.match(modalSource, /bg-app-surface/)
  assert.doesNotMatch(modalSource, /require_api_key_on_loopback|use_local_hub|router_llm_policy_group_id/)
})
