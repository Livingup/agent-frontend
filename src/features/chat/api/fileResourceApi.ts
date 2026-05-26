import { requestJson } from "@/shared/api/httpClient"

export type UserMessageAttachment = {
  kind: "image" | "pdf"
  resourceId: string
  name?: string | null
  mimeType?: string | null
  sizeInBytes?: number | null
  width?: number | null
  height?: number | null
  pageCount?: number | null
}

export type FileResourceDto = {
  resource_id: string
  name?: string | null
  mime_type: string
  size_in_bytes: number
  object_storage_url: string
  width?: number | null
  height?: number | null
  page_count?: number | null
  metadata?: Record<string, unknown>
}

export type CreateFileResourceItem = {
  name?: string | null
  mime_type: string
  base64_content: string
}

export type CreateFileResourcesResponse = {
  resources: FileResourceDto[]
}

export function createFileResources(resources: CreateFileResourceItem[]) {
  return requestJson<CreateFileResourcesResponse>("/api/file-resources", {
    method: "POST",
    body: { resources },
    timeoutMs: 5 * 60 * 1000,
  })
}

export function fileResourceContentUrl(resourceId: string): string {
  return `/api/file-resources/${encodeURIComponent(resourceId)}/content`
}

export function fileResourceToAttachment(resource: FileResourceDto, fallbackName?: string | null): UserMessageAttachment {
  const category = typeof resource.metadata?.resource_category === "string" ? resource.metadata.resource_category : undefined
  return {
    kind: category === "pdf" || resource.mime_type === "application/pdf" ? "pdf" : "image",
    resourceId: resource.resource_id,
    name: resource.name ?? fallbackName ?? null,
    mimeType: resource.mime_type,
    sizeInBytes: resource.size_in_bytes,
    width: resource.width ?? null,
    height: resource.height ?? null,
    pageCount: resource.page_count ?? null,
  }
}

export function attachmentToRequest(attachment: UserMessageAttachment) {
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
