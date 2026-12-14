import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

let viteServer
let agentRules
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

test("agent panel keeps null and root agent semantics", () => {
  assert.equal(agentRules.effectiveAgentPanelStatus(null, null), "created")
  assert.equal(agentRules.isReleasedChildAgentPanel(null, null), false)
  const root = { instance_id: "root", status: "running" }
  const relations = [{ parent_instance_id: "other", child_instance_id: "root", released: true }]
  assert.equal(agentRules.effectiveAgentPanelStatus(root, "root", relations), "running")
  assert.equal(agentRules.isReleasedChildAgentPanel(root, "root", relations), false)
  assert.equal(agentRules.parentAgentInstanceIdOf(relations, "root", "root"), null)
})

test("agent panel derives released state from relation without losing terminal status", () => {
  const relation = { parent_instance_id: "root", child_instance_id: "child", released: true }
  assert.equal(agentRules.effectiveAgentPanelStatus({ instance_id: "child", status: "running" }, "root", [relation]), "released")
  for (const status of ["released", "completed", "failed", "cancelled"]) {
    assert.equal(agentRules.effectiveAgentPanelStatus({ instance_id: "child", status }, "root", [relation]), status)
  }
  assert.equal(agentRules.parentAgentInstanceIdOf([relation], "child", "root"), "root")
})

test("agent panel ignores unrelated relations and preserves active child state", () => {
  const child = { instance_id: "child", status: "running" }
  const unrelated = { parent_instance_id: "root", child_instance_id: "other", released: true }
  assert.equal(agentRules.effectiveAgentPanelStatus(child, "root", [unrelated]), "running")
  assert.equal(agentRules.isReleasedChildAgentPanel(child, "root", [unrelated]), false)
  assert.equal(agentRules.parentAgentInstanceIdOf([unrelated], "child", "root"), null)
})

test("terminal child status disables the panel even without a released relation", () => {
  for (const status of ["released", "completed", "failed", "cancelled"]) {
    assert.equal(agentRules.isReleasedChildAgentPanel({ instance_id: "child", status }, "root"), true)
  }
  assert.equal(agentRules.isReleasedAgentStatus("running"), false)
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
