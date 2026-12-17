import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { after, before, test } from "node:test"
import { fileURLToPath } from "node:url"

import { createServer } from "vite"

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
let viteServer
let fileResourceApi
let attachmentsModel

before(async () => {
  viteServer = await createServer({
    root: projectRoot,
    appType: "custom",
    logLevel: "silent",
    server: { middlewareMode: true },
  })
  fileResourceApi = await viteServer.ssrLoadModule("/src/features/chat/api/fileResourceApi.ts")
  attachmentsModel = await viteServer.ssrLoadModule("/src/features/chat/model/attachments.ts")
})

after(async () => {
  await viteServer?.close()
})

test("fileResourceToAttachment preserves objectStorageStatus and degradedReason", () => {
  const skipped = fileResourceApi.fileResourceToAttachment({
    resource_id: "res-1",
    name: "a.png",
    mime_type: "image/png",
    size_in_bytes: 120,
    object_storage_url: "",
    local_storage_path: "/tmp/a.png",
    object_storage_status: "skipped",
    degraded_reason: "oss_not_configured",
  })
  assert.equal(skipped.objectStorageStatus, "skipped")
  assert.equal(skipped.degradedReason, "oss_not_configured")
  assert.equal(skipped.objectStorageUrl, "")
  assert.equal(skipped.localStoragePath, "/tmp/a.png")
})

test("attachmentTransportBadge maps skipped/failed without blocking succeeded attachments", () => {
  const skippedBadge = attachmentsModel.attachmentTransportBadge({
    objectStorageStatus: "skipped",
    degradedReason: "oss_not_configured",
  })
  assert.equal(skippedBadge?.tone, "neutral")
  assert.ok(skippedBadge?.label.includes("本地 Base64 发送"))

  const failedBadge = attachmentsModel.attachmentTransportBadge({
    objectStorageStatus: "failed",
    degradedReason: "oss_upload_timeout",
  })
  assert.equal(failedBadge?.tone, "warning")
  assert.ok(failedBadge?.detail.includes("超时"))

  assert.equal(attachmentsModel.attachmentTransportBadge({ objectStorageStatus: "succeeded", degradedReason: null }), null)
  assert.equal(attachmentsModel.attachmentTransportBadge({}), null)
})

test("media transport diagnostics do not change the LLM timeline", async () => {
  const execution = await viteServer.ssrLoadModule("/src/features/chat/runtime/executionProcess.ts")
  const payload = { llm_call_id: "call-1", llm_request_id: "req-1", model_alias: "test-model" }
  function timeline(extra) {
    let metadata = execution.normalizeExecutionProcessMetadata({})
    metadata = execution.reduceExecutionProcessMetadata(metadata, {
      type: "llm.request.started", seq: 1, message_id: "start", created_at: "2026-01-01T00:00:01Z", payload,
    })
    metadata = execution.reduceExecutionProcessMetadata(metadata, {
      type: "llm.response.completed", seq: 2, message_id: "end", created_at: "2026-01-01T00:00:02Z",
      payload: { ...payload, attempt_count: 1, assistant_part_count: 1, ...extra },
    })
    return execution.parseExecutionProcessIterations(metadata)
  }
  const baseline = timeline({})
  assert.equal(baseline.length, 1)
  for (const reason_code of ["oss_url_missing", "user_switch_off", "url_unavailable"]) {
    const notice = { resource_id: "r1", kind: "image", target_protocol: "openai_responses", reason_code, inline_bytes: 100 }
    assert.deepEqual(timeline({ media_degradation_notices: [notice] }), baseline)
  }
})

test("SettingsPage, RuntimeAuthGate and Composer wire OSS switch and non-blocking upload UX", async () => {
  const settingsPage = readFileSync(path.join(projectRoot, "src/features/settings/SettingsPage.tsx"), "utf8")
  assert.ok(settingsPage.includes("replaceBase64WithUrl"))
  assert.ok(settingsPage.includes('role="switch"'))
  assert.ok(settingsPage.includes("请求 LLM 时使用 OSS URL 替换 Base64"))
  assert.ok(settingsPage.includes("replace_base64_with_url: replaceBase64WithUrl"))
  assert.ok(settingsPage.includes("ObjectStorageVendorReferenceSection"))

  const vendorRefSection = readFileSync(
    path.join(projectRoot, "src/features/settings/components/ObjectStorageVendorReferenceSection.tsx"),
    "utf8",
  )
  assert.equal(/#[0-9a-fA-F]{3,8}/.test(vendorRefSection), false, "No hardcoded hex colors in ObjectStorageVendorReferenceSection")
  assert.ok(vendorRefSection.includes("核对时间："))
  assert.ok(vendorRefSection.includes("系统不在本地校验图片或文件的大小与数量限制"))

  const vendorRefModel = await viteServer.ssrLoadModule("/src/features/settings/model/objectStorageVendorReference.ts")
  assert.equal(vendorRefModel.OBJECT_STORAGE_VENDOR_REFERENCE_VERIFIED_DATE, "2026-12-17")
  assert.equal(vendorRefModel.OBJECT_STORAGE_VENDOR_REFERENCES.length, 6)

  const authGate = readFileSync(path.join(projectRoot, "src/shared/runtime/RuntimeAuthGate.tsx"), "utf8")
  assert.ok(authGate.includes("本地 Base64 完成多模态对话"))

  const composer = readFileSync(path.join(projectRoot, "src/features/chat/components/Composer.tsx"), "utf8")
  assert.ok(composer.includes("attachmentTransportBadge"))
  assert.ok(composer.includes("部分附件 OSS 上传失败"))
  assert.doesNotMatch(composer, /getAgentInstanceFileInputState|validatePredictedFileInput/)
})
