import type { UserMessageAttachmentRequest } from "@/features/chat/api/agentRuntimeApi"
import type { UserMessageAttachment as UiUserMessageAttachment } from "@/features/chat/api/fileResourceApi"

export function requestAttachmentToUiAttachment(attachment: UserMessageAttachmentRequest): UiUserMessageAttachment {
  return {
    kind: attachment.kind,
    resourceId: attachment.resource_id,
    name: attachment.name ?? null,
    mimeType: attachment.mime_type ?? null,
    sizeInBytes: attachment.size_in_bytes ?? null,
    width: attachment.width ?? null,
    height: attachment.height ?? null,
    pageCount: attachment.page_count ?? null,
  }
}

export function normalizeAttachmentList(value: unknown): UiUserMessageAttachment[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return []
    const record = item as Record<string, unknown>
    const resourceId = textValue(record.resourceId) ?? textValue(record.resource_id)
    const kind = textValue(record.kind)
    if (!resourceId || (kind !== "image" && kind !== "pdf")) return []
    return [{
      kind,
      resourceId,
      name: textValue(record.name),
      mimeType: textValue(record.mimeType) ?? textValue(record.mime_type),
      sizeInBytes: numberValue(record.sizeInBytes) ?? numberValue(record.size_in_bytes),
      width: numberValue(record.width),
      height: numberValue(record.height),
      pageCount: numberValue(record.pageCount) ?? numberValue(record.page_count),
    }]
  })
}

export function attachmentToMetadata(attachment: UiUserMessageAttachment): UserMessageAttachmentRequest {
  return {
    kind: attachment.kind,
    resource_id: attachment.resourceId,
    name: attachment.name ?? null,
    mime_type: attachment.mimeType ?? null,
    size_in_bytes: attachment.sizeInBytes ?? null,
    width: attachment.width ?? null,
    height: attachment.height ?? null,
    page_count: attachment.pageCount ?? null,
  }
}

export function describeDegradedUploadReason(reason?: string | null): string {
  switch (reason) {
    case "oss_not_configured":
      return "未配置 OSS，已使用本地缓存"
    case "oss_auth_error":
    case "oss_auth_failed":
      return "OSS 凭据校验失败，已降级为本地缓存发送"
    case "oss_upload_timeout":
      return "OSS 上传超时，已降级为本地缓存发送"
    case "oss_network_error":
      return "OSS 网络连接异常，已降级为本地缓存发送"
    case "oss_bucket_error":
      return "OSS Bucket 或服务受限，已降级为本地缓存发送"
    case "oss_upload_failed":
    case "oss_unknown_error":
      return "OSS 上传失败，已降级为本地缓存发送"
    default:
      return "未使用 OSS URL，已保留本地缓存并以 Base64 发送"
  }
}

export function attachmentTransportBadge(
  attachment: Pick<UiUserMessageAttachment, "objectStorageStatus" | "degradedReason">,
): { label: string; detail: string; tone: "neutral" | "warning" } | null {
  if (attachment.objectStorageStatus === "skipped") {
    return {
      label: "本地 Base64 发送（未上传 OSS）",
      detail: describeDegradedUploadReason(attachment.degradedReason ?? "oss_not_configured"),
      tone: "neutral",
    }
  }
  if (attachment.objectStorageStatus === "failed") {
    return {
      label: "本地 Base64 发送（OSS 上传失败）",
      detail: describeDegradedUploadReason(attachment.degradedReason ?? "oss_upload_failed"),
      tone: "warning",
    }
  }
  return null
}

export function summarizeMediaDegradationNotices(metadata?: Record<string, unknown> | null): string | null {
  if (!metadata || typeof metadata !== "object") return null
  const rawNotices = metadata.media_degradation_notices
  if (!Array.isArray(rawNotices) || rawNotices.length === 0) return null
  const reasons = new Set<string>()
  for (const item of rawNotices) {
    if (!item || typeof item !== "object") continue
    const reason = (item as Record<string, unknown>).reason_code
    if (reason === "user_switch_off" || reason === "oss_url_missing" || reason === "url_unavailable") {
      reasons.add(reason === "url_unavailable" ? "oss_url_missing" : reason)
    }
  }
  if (reasons.size === 0) return null
  const parts: string[] = []
  if (reasons.has("user_switch_off")) parts.push("已关闭 OSS URL 替换")
  if (reasons.has("oss_url_missing")) parts.push("附件无可用 OSS URL")
  return `本次媒体按本地 Base64 发送（原因：${parts.join(" / ")}）`
}

function textValue(value: unknown): string | null {
  if (typeof value !== "string") return null
  return value.length > 0 ? value : null
}

function numberValue(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null
  return value
}
