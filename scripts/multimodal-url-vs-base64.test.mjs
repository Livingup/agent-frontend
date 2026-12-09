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

test("summarizeMediaDegradationNotices formats user_switch_off and oss_url_missing while ignoring protocol_not_support_url", () => {
  assert.equal(attachmentsModel.summarizeMediaDegradationNotices(null), null)
  assert.equal(
    attachmentsModel.summarizeMediaDegradationNotices({
      media_degradation_notices: [
        { resource_id: "r1", kind: "image", target_protocol: "gemini_generate_content", reason_code: "protocol_not_support_url", inline_bytes: 100 },
      ],
    }),
    null,
  )
  const switchOff = attachmentsModel.summarizeMediaDegradationNotices({
    media_degradation_notices: [
      { resource_id: "r1", kind: "image", target_protocol: "openai_responses", reason_code: "user_switch_off", inline_bytes: 100 },
    ],
  })
  assert.equal(switchOff, "本次媒体按本地 Base64 发送（原因：已关闭 OSS URL 替换）")

  const both = attachmentsModel.summarizeMediaDegradationNotices({
    media_degradation_notices: [
      { resource_id: "r1", kind: "image", target_protocol: "openai_responses", reason_code: "user_switch_off", inline_bytes: 100 },
      { resource_id: "r2", kind: "pdf", target_protocol: "openai_responses", reason_code: "oss_url_missing", inline_bytes: 200 },
    ],
  })
  assert.equal(both, "本次媒体按本地 Base64 发送（原因：已关闭 OSS URL 替换 / 附件无可用 OSS URL）")
})

test("SettingsPage, RuntimeAuthGate, Composer, and MessageList wire OSS switch and non-blocking UX", () => {
  const settingsPage = readFileSync(path.join(projectRoot, "src/features/settings/SettingsPage.tsx"), "utf8")
  assert.ok(settingsPage.includes("replaceBase64WithUrl"))
  assert.ok(settingsPage.includes('role="switch"'))
  assert.ok(settingsPage.includes("请求 LLM 时使用 OSS URL 替换 Base64"))
  assert.ok(settingsPage.includes("replace_base64_with_url: replaceBase64WithUrl"))

  const authGate = readFileSync(path.join(projectRoot, "src/shared/runtime/RuntimeAuthGate.tsx"), "utf8")
  assert.ok(authGate.includes("本地 Base64 完成多模态对话"))

  const composer = readFileSync(path.join(projectRoot, "src/features/chat/components/Composer.tsx"), "utf8")
  assert.ok(composer.includes("attachmentTransportBadge"))
  assert.ok(composer.includes("部分附件 OSS 上传失败"))

  const messageList = readFileSync(path.join(projectRoot, "src/features/chat/components/MessageList.tsx"), "utf8")
  assert.ok(messageList.includes("summarizeMediaDegradationNotices"))
})
