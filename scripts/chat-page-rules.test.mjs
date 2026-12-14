import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

let viteServer
let agentRules
let statusRules
let badge
let tabs
let workspaceRules
let pendingRules
let policySwitchRules
let terminalPresentation

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  agentRules = await viteServer.ssrLoadModule("/src/features/chat/model/agentPanelRules.ts")
  statusRules = await viteServer.ssrLoadModule("/src/features/chat/model/instanceStatus.rules.ts")
  badge = await viteServer.ssrLoadModule("/src/features/chat/components/AgentStatusBadge.tsx")
  tabs = await viteServer.ssrLoadModule("/src/features/chat/components/SceneTabsBar.tsx")
  workspaceRules = await viteServer.ssrLoadModule("/src/features/chat/model/workspaceTree.ts")
  pendingRules = await viteServer.ssrLoadModule("/src/features/chat/model/pendingOperationCounts.ts")
  policySwitchRules = await viteServer.ssrLoadModule("/src/features/chat/model/agentPolicySwitchState.ts")
  terminalPresentation = await viteServer.ssrLoadModule("/src/features/chat/components/terminalXtermPresentation.ts")
})

after(async () => {
  await viteServer?.close()
})

test("pending operation counts isolate agents and delete a key after the last decrement", () => {
  const initial = {}
  const first = pendingRules.incrementPendingOperationCount(initial, "agent-a")
  const second = pendingRules.incrementPendingOperationCount(first, "agent-a")
  const other = pendingRules.incrementPendingOperationCount(second, "agent-b")
  assert.deepEqual(initial, {})
  assert.deepEqual(other, { "agent-a": 2, "agent-b": 1 })
  assert.deepEqual(pendingRules.decrementPendingOperationCount(other, "agent-a"), { "agent-a": 1, "agent-b": 1 })
  const removed = pendingRules.decrementPendingOperationCount(other, "agent-b")
  assert.deepEqual(removed, { "agent-a": 2 })
  assert.equal(Object.hasOwn(removed, "agent-b"), false)
  assert.deepEqual(pendingRules.decrementPendingOperationCount({}, "missing"), {})
})

function row(instance_id, status_version, status = "idle", waiting_reason = null) {
  return { instance_id, status_version, status, waiting_reason, task_id: "t", agent_definition_id: "def" }
}

function snapshot(inventory_version, ...agent_instances) {
  return { scene_id: "s", task_id: "t", root_agent_instance_id: "root", inventory_version, agent_instances,
    parent_child_relations: [], active_interactions: [], interaction_resolutions: [] }
}

function base() {
  const scene = { sceneId: "s", inventory: statusRules.initialInventory(), agentInstances: {}, agentInstanceOrder: [],
    parentChildRelations: [], rootAgentInstanceId: null, selectedAgentInstanceId: null }
  return { ...scene, ...statusRules.mergeInventory(scene, snapshot("9", row("root", "9"))) }
}

test("agent panel keeps relationships distinct from runtime status", () => {
  const root = row("root", "1", "running")
  const child = row("child", "2", "completed")
  const relations = [{ parent_instance_id: "root", child_instance_id: "child", released: true }]
  assert.equal(agentRules.effectiveAgentPanelStatus(null), "missing")
  assert.equal(agentRules.isReleasedChildAgentPanel(null, null), false)
  assert.deepEqual(agentRules.effectiveAgentPanelStatus(root), { status: "running", waiting_reason: null })
  assert.equal(agentRules.effectiveAgentPanelStatus(child), "unknown")
  assert.equal(agentRules.isReleasedChildAgentPanel(root, "root", relations), false)
  assert.equal(agentRules.parentAgentInstanceIdOf(relations, "root", "root"), null)
  assert.equal(agentRules.parentAgentInstanceIdOf(relations, "child", "root"), "root")
  assert.equal(agentRules.isReleasedChildAgentPanel(child, "root"), false)
  assert.equal(agentRules.isReleasedChildAgentPanel(child, "root", relations), true)
  assert.equal(agentRules.isReleasedChildAgentPanel({ ...child, unavailable: "missing" }, "root"), true)
})

test("agent status compares exact decimals and preserves newer siblings and removals", () => {
  const s = base()
  const a = row("a", "9007199254740993", "waiting", "user_input")
  const b = row("b", "9007199254740992", "waiting", "external_event")
  for (const item of [a, b]) Object.assign(s, statusRules.mergeStatus(s, item, "change"))
  Object.assign(s, statusRules.mergeInventory(s, snapshot("10", row("root", "9"))))
  Object.assign(s, statusRules.mergeStatus(s, row("a", b.status_version), "receipt"))
  assert.equal(s.agentInstances.a.status_version, a.status_version)
  assert.equal(s.agentInstances.b.waiting_reason, "external_event")
  assert.equal(statusRules.hasUserWait(s.agentInstances), true)
  Object.assign(s, statusRules.mergeStatus(s, row("a", "9007199254740994"), "remove"))
  Object.assign(s, statusRules.mergeInventory(s, snapshot(a.status_version, row("root", "9"), a, b)))
  Object.assign(s, statusRules.mergeStatus(s, a, "change"))
  assert.equal(s.agentInstances.a.unavailable, "missing")
  assert.equal(statusRules.hasUserWait(s.agentInstances), false)
  assert.equal(s.agentInstances.b.waiting_reason, "external_event")
})

test("agent status recovery rejects stale snapshots and conflicting same-version updates", () => {
  const s = base()
  Object.assign(s, statusRules.mergeStatus(s, row("root", "10", "waiting"), "change"))
  assert.equal(agentRules.effectiveAgentPanelStatus(s.agentInstance), "unknown")
  Object.assign(s, statusRules.mergeInventory(s, snapshot("10", row("root", "10"))))
  assert.equal(s.agentInstance.status, "idle")
  Object.assign(s, statusRules.mergeStatus(s, row("root", "10", "running"), "change"))
  assert.equal(s.inventory.refresh, true)
  assert.equal(s.agentInstance.status, "idle")
  s.inventory.removed = new Map(Array.from({ length: 1024 }, (_, i) => [`gone${i}`, "11"]))
  Object.assign(s, statusRules.mergeStatus(s, row("x", "12"), "remove"))
  Object.assign(s, statusRules.mergeInventory(s, snapshot("11", row("root", "10"), row("x", "11"))))
  Object.assign(s, statusRules.mergeStatus(s, row("x", "11"), "change"))
  assert.equal(s.inventory.recoveryFloor, "12")
  assert.equal(s.agentInstances.x, undefined)
  Object.assign(s, statusRules.mergeInventory(s, snapshot("12", row("root", "10"))))
  assert.equal(s.inventory.floor, "12")
  const rebound = snapshot("13", { ...row("root", "13"), task_id: "next" })
  Object.assign(s, statusRules.mergeInventory(s, { ...rebound, task_id: "next" }))
  Object.assign(s, statusRules.mergeStatus(s, row("root", "14", "running"), "receipt"))
  assert.equal(s.agentInstance.task_id, "next")
  assert.equal(s.agentInstance.status, "idle")
})

test("agent status maps valid and unavailable states; only background user waits add a scene description", async () => {
  const { createElement } = await import("react")
  const { renderToStaticMarkup } = await import("react-dom/server")
  for (const [value, label, tone] of [
    [row("a", "1"), "空闲", "neutral"], [row("a", "2", "running"), "执行中", "ok"],
    [row("a", "3", "waiting", "user_input"), "等待用户", "warning"],
    [row("a", "4", "waiting", "external_event"), "等待中（外部事件）", "pending"],
    [row("a", "5", "running", "user_input"), "状态未知", "neutral"],
    [row("a", "0"), "状态未知", "neutral"], [null, "无实例", "neutral"],
  ]) assert.deepEqual(badge.getAgentInstanceStatusView(agentRules.effectiveAgentPanelStatus(value)), { label, tone })
  const openedScenes = ["a", "b", "c"].map((sceneId) => ({ sceneId, sceneName: sceneId, hasUserWait: sceneId !== "c" }))
  const markup = renderToStaticMarkup(createElement(tabs.SceneTabsBar, { openedScenes, activeSceneId: "a" }))
  assert.equal(markup.match(/aria-describedby=/g)?.length, 1)
  assert.equal(markup.match(/ring-app-warning-surface/g)?.length, 1)
  assert.match(markup, /ID b\n有 Agent 等待用户答复/ )
  assert.doesNotMatch(markup, /ID [ac]\n有 Agent 等待用户答复/)
})

test("workspace merge replaces root children without mutating the input", () => {
  const workspace = { name: "root", path: "/root", children: [{ name: "old", path: "/root/old", type: "file" }] }
  const snapshot = structuredClone(workspace)
  const children = [{ name: "new", path: "/root/new", type: "file" }]
  const result = workspaceRules.mergeWorkspaceDirectoryChildren(workspace, "/root", children)
  assert.notEqual(result, workspace)
  assert.equal(result.children, children)
  assert.equal(result.name, "root")
  assert.deepEqual(workspace, snapshot)
})

test("workspace merge updates only the matched nested folder and preserves sibling references", () => {
  const sibling = { name: "sibling", path: "/root/sibling", type: "file" }
  const target = { name: "target", path: "/root/parent/target", type: "folder", children: [], children_loaded: false }
  const parent = { name: "parent", path: "/root/parent", type: "folder", children: [target, sibling] }
  const workspace = { name: "root", path: "/root", children: [parent] }
  const snapshot = structuredClone(workspace)
  const children = [{ name: "loaded", path: "/root/parent/target/loaded", type: "file" }]
  const result = workspaceRules.mergeWorkspaceDirectoryChildren(workspace, target.path, children)
  assert.notEqual(result, workspace)
  assert.notEqual(result.children[0], parent)
  assert.notEqual(result.children[0].children[0], target)
  assert.equal(result.children[0].children[0].children, children)
  assert.equal(result.children[0].children[0].children_loaded, true)
  assert.equal(result.children[0].children[1], sibling)
  assert.deepEqual(workspace, snapshot)
})

test("workspace merge returns the original references when no folder matches", () => {
  const file = { name: "file", path: "/root/missing", type: "file" }
  const folder = { name: "folder", path: "/root/folder", type: "folder", children: [file] }
  const workspace = { name: "root", path: "/root", children: [folder] }
  const result = workspaceRules.mergeWorkspaceDirectoryChildren(workspace, "/root/missing", [])
  const nestedResult = workspaceRules.mergeWorkspaceTreeDirectoryChildren(workspace.children, "/root/missing", [])
  assert.equal(result, workspace)
  assert.equal(nestedResult.updated, false)
  assert.equal(nestedResult.nodes, workspace.children)
})

test("normalizeHydratedTerminalText restores CRLF for LF-only REST hydration", () => {
  assert.equal(terminalPresentation.normalizeHydratedTerminalText(""), "")
  assert.equal(terminalPresentation.normalizeHydratedTerminalText("a\nb\r\nc\n"), "a\r\nb\r\nc\r\n")
})

test("normalizeTerminalResizeDimensions validates bounds and guards degenerate sizes", () => {
  assert.equal(terminalPresentation.normalizeTerminalResizeDimensions(Number.NaN, 80), null)
  assert.equal(terminalPresentation.normalizeTerminalResizeDimensions(4, 80), null)
  assert.equal(terminalPresentation.normalizeTerminalResizeDimensions(30, 19), null)
  assert.deepEqual(terminalPresentation.normalizeTerminalResizeDimensions(43.9, 85.4), { rows: 43, cols: 85 })
  assert.deepEqual(terminalPresentation.normalizeTerminalResizeDimensions(999, 999), { rows: 500, cols: 500 })

  assert.equal(terminalPresentation.shouldSyncTerminalResize(null, { rows: 43, cols: 85 }), true)
  assert.equal(terminalPresentation.shouldSyncTerminalResize({ rows: 43, cols: 85 }, { rows: 43, cols: 85 }), false)
  assert.equal(terminalPresentation.shouldSyncTerminalResize({ rows: 43, cols: 85 }, { rows: 44, cols: 85 }), true)
  assert.equal(terminalPresentation.shouldSyncTerminalResize({ rows: 43, cols: 85 }, { rows: 43, cols: 86 }), true)
})

test("agent policy switch state isolates pending flags across instances and scenes", () => {
  let state = policySwitchRules.createAgentPolicySwitchState()
  assert.equal(policySwitchRules.isPolicySwitchPending(state, "scene-1", "agent-a"), false)

  state = policySwitchRules.beginPolicySwitch(state, "scene-1", "agent-a")
  assert.equal(policySwitchRules.isPolicySwitchPending(state, "scene-1", "agent-a"), true)
  assert.equal(policySwitchRules.isPolicySwitchPending(state, "scene-1", "agent-b"), false)
  assert.equal(policySwitchRules.isPolicySwitchPending(state, "scene-2", "agent-a"), false)

  // Overlapping switch on the same instance keeps pending true until every attempt finishes.
  state = policySwitchRules.beginPolicySwitch(state, "scene-1", "agent-a")
  state = policySwitchRules.beginPolicySwitch(state, "scene-1", "agent-b")
  state = policySwitchRules.finishPolicySwitch(state, "scene-1", "agent-a")
  assert.equal(policySwitchRules.isPolicySwitchPending(state, "scene-1", "agent-a"), true)
  assert.equal(policySwitchRules.isPolicySwitchPending(state, "scene-1", "agent-b"), true)

  state = policySwitchRules.finishPolicySwitch(state, "scene-1", "agent-a")
  assert.equal(policySwitchRules.isPolicySwitchPending(state, "scene-1", "agent-a"), false)
  assert.equal(Object.hasOwn(state, policySwitchRules.policySwitchTargetKey("scene-1", "agent-a")), false)
  assert.equal(policySwitchRules.isPolicySwitchPending(state, "scene-1", "agent-b"), true)

  state = policySwitchRules.finishPolicySwitch(state, "scene-1", "agent-b")
  assert.deepEqual(state, {})
})
