import assert from "node:assert/strict"
import { mkdtemp, readFile, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { test } from "node:test"

import { createElectronMainPerformanceRecorder, createPerformanceLogWriter } from "../electron/performanceLog.mjs"

test("performance writer persists independent sanitized JSONL records", async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), "spread-performance-test-"))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const filePath = path.join(directory, "frontend-performance.jsonl")
  const writer = createPerformanceLogWriter({ filePath, rotateLogIfNeeded: async () => undefined })
  writer.append([{
    schema_version: 1, category: "span", name: "execution.reduce", value: 4,
    context: { access_token: "secret", message: "safe" },
  }])
  await writer.flush()
  const lines = (await readFile(filePath, "utf8")).trim().split("\n").map(JSON.parse)
  assert.equal(lines.length, 1)
  assert.equal(lines[0].context.access_token, "<redacted>")
  assert.equal(lines[0].context.message, "safe")
  assert.equal(writer.pendingCount(), 0)
})

test("electron main recorder captures main and per-process memory/cpu metrics", async () => {
  const writes = []
  const writer = { append: (records) => writes.push(...records), flush: async () => undefined }
  const app = {
    getVersion: () => "1.2.3", isPackaged: false,
    getAppMetrics: () => [{
      pid: 42, type: "renderer", memory: { workingSetSize: 128, peakWorkingSetSize: 256 },
      cpu: { percentCPUUsage: 7.5 },
    }],
  }
  const recorder = createElectronMainPerformanceRecorder({
    writer, app, BrowserWindow: { getAllWindows: () => [{}] },
  })
  recorder.start()
  await recorder.stop()
  assert.ok(writes.some((record) => record.name === "electron.main.rss"))
  const rendererMemory = writes.find((record) => record.name === "electron.process.working_set")
  assert.equal(rendererMemory.value, 128 * 1024)
  assert.equal(rendererMemory.context.process_type, "renderer")
  assert.equal(writes.find((record) => record.name === "electron.process.cpu").value, 7.5)
})
