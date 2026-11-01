import assert from "node:assert/strict"
import path from "node:path"
import { after, before, describe, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

let viteServer
let viewModule
let apiModule
let httpModule

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  viewModule = await viteServer.ssrLoadModule("/src/features/chat/model/focusProblemView.ts")
  apiModule = await viteServer.ssrLoadModule("/src/features/chat/api/focusContextApi.ts")
  httpModule = await viteServer.ssrLoadModule("/src/shared/api/httpClient.ts")
})

after(async () => {
  await viteServer?.close()
})

function problem(overrides) {
  return {
    problem_id: "P1",
    title: "title",
    parent_id: null,
    state: "open",
    outcome: null,
    compaction: "none",
    tokens_before: null,
    tokens_after: null,
    error: null,
    ...overrides,
  }
}

function snapshot(problems, total = problems.length) {
  return {
    task_id: "task",
    agent_instance_id: "agent",
    conversation_id: "conv",
    session_version: 1,
    total,
    problems,
  }
}

describe("focusProblemView: buildFocusProblemListView", () => {
  test("empty input yields empty view", () => {
    assert.deepEqual(viewModule.buildFocusProblemListView(undefined), { nodes: [], total: 0, hiddenCount: 0 })
  })

  test("interleaved parents and children are ordered depth-first with creation order kept", () => {
    const view = viewModule.buildFocusProblemListView(snapshot([
      problem({ problem_id: "P1" }),
      problem({ problem_id: "P2" }),
      problem({ problem_id: "P3", parent_id: "P1" }),
      problem({ problem_id: "P4", parent_id: "P2" }),
      problem({ problem_id: "P5", parent_id: "P3" }),
      problem({ problem_id: "P6", parent_id: "P1" }),
    ]))
    assert.deepEqual(view.nodes.map((n) => [n.problemId, n.depth]), [
      ["P1", 0], ["P3", 1], ["P5", 2], ["P6", 1], ["P2", 0], ["P4", 1],
    ])
  })

  test("orphan parent_id is rendered as a root", () => {
    const view = viewModule.buildFocusProblemListView(snapshot([
      problem({ problem_id: "P2", parent_id: "P9" }),
    ]))
    assert.deepEqual(view.nodes.map((n) => [n.problemId, n.depth]), [["P2", 0]])
  })

  test("state and outcome texts", () => {
    const view = viewModule.buildFocusProblemListView(snapshot([
      problem({ problem_id: "P1", state: "open" }),
      problem({ problem_id: "P2", state: "closed", outcome: "solved" }),
      problem({ problem_id: "P3", state: "closed", outcome: "unsolvable" }),
      problem({ problem_id: "P4", state: "closed", outcome: "obsolete" }),
      problem({ problem_id: "P5", state: "closed", outcome: null }),
    ]))
    assert.deepEqual(view.nodes.map((n) => n.statusText), ["进行中", "已解决", "无法解决", "已过时", "已关闭"])
  })

  test("compaction texts", () => {
    const states = ["none", "pending", "running", "applied", "failed"]
    const view = viewModule.buildFocusProblemListView(snapshot(states.map((compaction, index) =>
      problem({ problem_id: `P${index + 1}`, compaction }))))
    assert.deepEqual(view.nodes.map((n) => n.compactionText), [null, "待整理", "整理中", "已整理", "整理失败"])
  })

  test("tokens text requires both sides; error text is surfaced", () => {
    const view = viewModule.buildFocusProblemListView(snapshot([
      problem({ problem_id: "P1", tokens_before: 6100, tokens_after: 1300 }),
      problem({ problem_id: "P2", tokens_before: 6100, tokens_after: null }),
      problem({ problem_id: "P3", tokens_before: null, tokens_after: 1300, error: "hash mismatch" }),
    ]))
    assert.deepEqual(view.nodes.map((n) => n.tokensText), ["6100→1300 tokens", null, null])
    assert.deepEqual(view.nodes.map((n) => n.errorText), [null, null, "hash mismatch"])
  })

  test("latest conclusion and earlier segment conclusions belong to their problem", () => {
    const view = viewModule.buildFocusProblemListView(snapshot([
      problem({
        problem_id: "P1", state: "closed", outcome: "solved", conclusion: "Completed A",
        conclusion_history: [{ segment_id: "seg-1", outcome: "shelved", conclusion: "Paused A" }],
      }),
      problem({ problem_id: "P2", state: "shelved", outcome: "shelved", conclusion: "Paused B" }),
      problem({ problem_id: "P3", state: "open", conclusion: "Earlier progress" }),
      problem({ problem_id: "P4", state: "open" }),
    ]))
    assert.deepEqual(view.nodes.map((n) => n.conclusionText), ["Completed A", "Paused B", "Earlier progress", null])
    assert.deepEqual(view.nodes.map((n) => n.conclusionLabel), ["最终结论", "阶段结论", "上次阶段结论", null])
    assert.deepEqual(view.nodes[0].conclusionHistory, [
      { segmentId: "seg-1", outcomeText: "已挂起", conclusion: "Paused A" },
    ])
    assert.deepEqual(view.nodes[1].conclusionHistory, [])
  })

  test("total beyond returned page produces hiddenCount", () => {
    const problems = Array.from({ length: 500 }, (_, index) => problem({ problem_id: `P${index + 1}` }))
    const view = viewModule.buildFocusProblemListView(snapshot(problems, 600))
    assert.equal(view.nodes.length, 500)
    assert.equal(view.total, 600)
    assert.equal(view.hiddenCount, 100)
  })
})

describe("focusContextApi: error classification and retry", () => {
  test("503/404/other classification", () => {
    const { HttpError } = httpModule
    assert.equal(apiModule.classifyFocusContextError(new HttpError("x", 503, {})), "storage_unavailable")
    assert.equal(apiModule.classifyFocusContextError(new HttpError("x", 404, {})), "agent_not_found")
    assert.equal(apiModule.classifyFocusContextError(new HttpError("x", 500, {})), "other")
    assert.equal(apiModule.classifyFocusContextError(new Error("x")), "other")
  })

  test("retry policy", () => {
    const { HttpError } = httpModule
    assert.equal(apiModule.shouldRetryFocusContextQuery(0, new HttpError("x", 404, {})), false)
    assert.equal(apiModule.shouldRetryFocusContextQuery(0, new HttpError("x", 401, { code: "auth_token_invalid" })), false)
    assert.equal(apiModule.shouldRetryFocusContextQuery(0, new HttpError("x", 503, {})), true)
    assert.equal(apiModule.shouldRetryFocusContextQuery(1, new HttpError("x", 503, {})), false)
  })

  test("query keys", () => {
    assert.deepEqual(apiModule.focusContextKeys.all, ["focus-context"])
    assert.deepEqual(apiModule.focusContextKeys.detail("t", "a"), ["focus-context", "t", "a"])
    assert.deepEqual(apiModule.focusContextKeys.detail(), ["focus-context", null, null])
  })
})

describe("focus error view", () => {
  test("retryable flags", () => {
    assert.equal(viewModule.focusContextErrorView("storage_unavailable", "m").retryable, true)
    assert.equal(viewModule.focusContextErrorView("agent_not_found", "m").retryable, false)
    assert.equal(viewModule.focusContextErrorView("other", "m").retryable, true)
  })
})
