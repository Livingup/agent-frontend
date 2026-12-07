import assert from "node:assert/strict"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

globalThis.window = {
  location: {
    protocol: "http:",
    origin: "http://127.0.0.1:18000",
  },
}

let viteServer
let logsApi

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    server: { middlewareMode: true, hmr: false },
    appType: "custom",
    logLevel: "silent",
  })
  logsApi = await viteServer.ssrLoadModule("/src/features/logs/logsApi.ts")
})

after(async () => {
  if (viteServer) {
    await viteServer.close()
  }
})

test("categoryValue recognizes all eleven backend log categories including orchestration and markdown logs", () => {
  const expected = [
    "communication_messages",
    "chat_bubbles",
    "conversations",
    "llm_http_trace",
    "context_compression_archive",
    "focus_context",
    "task_orchestration",
    "terminal_history",
    "agent_trace_markdown",
    "agent_execution_loop_log",
    "orchestrator_logs",
  ]
  for (const cat of expected) {
    assert.equal(logsApi.categoryValue(cat), cat)
  }
  assert.equal(logsApi.categoryValue("unknown_store"), null)
})

test("normalizeLogsCleanupJob preserves all categories without dropping agent traces or loop logs", () => {
  const payload = {
    job_id: "job-123",
    mode: "preview",
    status: "succeeded",
    space_release_mode: "logical_only",
    phase: "completed",
    active_store_id: "agent_trace_markdown",
    release_only: false,
    lifecycle_filters: ["archived_scenes", "ended_tasks"],
    categories: ["agent_execution_loop_log", "agent_trace_markdown", "conversations", "chat_bubbles"],
    created_at: "2026-12-07T00:00:00Z",
    updated_at: "2026-12-07T00:00:01Z",
    result: {
      mode: "preview",
      space_release_mode: "logical_only",
      release_only: false,
      lifecycle_filters: ["archived_scenes", "ended_tasks"],
      categories: ["agent_execution_loop_log", "agent_trace_markdown", "conversations", "chat_bubbles"],
      scope: { task_count: 2, scene_count: 1 },
      category_results: [
        { category: "agent_trace_markdown", label: "Agent Trace Markdown", matched_count: 3, deleted_count: 0, archive_files_deleted_count: 0 },
        { category: "agent_execution_loop_log", label: "Agent execution-loop log", matched_count: 2, deleted_count: 0, archive_files_deleted_count: 0 },
        { category: "conversations", label: "Conversations (LLM context)", matched_count: 1, deleted_count: 0, archive_files_deleted_count: 0 },
        { category: "chat_bubbles", label: "Chat Bubbles", matched_count: 5, deleted_count: 0, archive_files_deleted_count: 0 },
      ],
      total_matched_count: 11,
      total_deleted_count: 0,
      logical_delete_committed: false,
      cleanup_outcome: "preview",
      space_release: null,
    },
  }

  const normalized = logsApi.normalizeLogsCleanupJob(payload)
  assert.equal(normalized.active_store_id, "agent_trace_markdown")
  assert.deepEqual(normalized.categories, [
    "agent_execution_loop_log",
    "agent_trace_markdown",
    "conversations",
    "chat_bubbles",
  ])
  assert.deepEqual(
    normalized.result?.category_results.map((item) => item.category),
    ["agent_trace_markdown", "agent_execution_loop_log", "conversations", "chat_bubbles"],
  )
})

test("buildLogsCleanupRequestKey is invariant under filter/category ordering", () => {
  const keyA = logsApi.buildLogsCleanupRequestKey({
    lifecycle_filters: ["ended_tasks", "archived_scenes"],
    categories: ["chat_bubbles", "agent_trace_markdown"],
    space_release_mode: "safe_physical_release",
    release_only: false,
  })
  const keyB = logsApi.buildLogsCleanupRequestKey({
    lifecycle_filters: ["archived_scenes", "ended_tasks"],
    categories: ["agent_trace_markdown", "chat_bubbles"],
    space_release_mode: "safe_physical_release",
    release_only: false,
  })
  assert.equal(keyA, keyB)
})

test("normalizeLogsOverview parses three-tier governance metadata and automation schedule", () => {
  const overview = logsApi.normalizeLogsOverview({
    items: [
      {
        store_id: "chat_bubbles",
        title: "Chat Bubbles",
        size_bytes: 1024,
        record_count: 12,
        path: "C:/data/chat_bubbles.db",
        available: true,
        governance_group: "manual_user_history",
        cleanup_policy: "仅用户手动清理",
      },
      {
        store_id: "conversations",
        title: "Conversations (LLM context)",
        size_bytes: 2048,
        record_count: 5,
        path: "C:/data/conversations",
        available: true,
        governance_group: "auto_execution_state",
        cleanup_policy: "每日 04:00 自动清理",
      },
      {
        store_id: "agent_trace_markdown",
        title: "Agent Trace Markdown",
        size_bytes: 4096,
        record_count: 20,
        path: "C:/data/agent-traces",
        available: true,
        governance_group: "auto_diagnostic_log",
        cleanup_policy: "保留 14 天 / 512 MB",
      },
    ],
    total_size_bytes: 7168,
    automation: {
      enabled: true,
      schedule_time: "04:00",
      grace_window_hours: 24,
      pending_queue_count: 3,
      last_run_local_date: "2026-12-07",
      last_run_completed_at: "2026-12-07T04:00:05+08:00",
      last_run_status: "succeeded",
      next_run_at: "2026-12-08T04:00:00+08:00",
      last_run_summary: { due_task_count: 2 },
    },
  })

  assert.equal(overview.items.length, 3)
  assert.equal(overview.items[0].governance_group, "manual_user_history")
  assert.equal(overview.items[1].governance_group, "auto_execution_state")
  assert.equal(overview.items[2].governance_group, "auto_diagnostic_log")
  assert.equal(overview.automation?.schedule_time, "04:00")
  assert.equal(overview.automation?.pending_queue_count, 3)
  assert.equal(overview.automation?.last_run_status, "succeeded")
})
