import { requestJson } from "@/shared/api/httpClient"

export type ContextCompressionMarkdownResponse = {
  conversation_id: string
  message_index: number
  markdown: string
  text_format: "markdown"
  matched_reference: string
  summary_message_id?: string | null
  archive_job_id?: string | null
}

export type GetContextCompressionMarkdownRequest = {
  targetConversationId: string
  summaryMessageId?: string | null
  summaryMessageIndex?: number | null
  archiveJobId?: string | null
}

export function getContextCompressionMarkdown(request: GetContextCompressionMarkdownRequest) {
  const params = new URLSearchParams()
  if (request.summaryMessageId) params.set("summary_message_id", request.summaryMessageId)
  if (request.summaryMessageIndex !== undefined && request.summaryMessageIndex !== null) {
    params.set("summary_message_index", String(request.summaryMessageIndex))
  }
  if (request.archiveJobId) params.set("archive_job_id", request.archiveJobId)
  const query = params.toString()
  return requestJson<ContextCompressionMarkdownResponse>(
    `/api/context-compression/conversations/${encodeURIComponent(request.targetConversationId)}/compressed-markdown${query ? `?${query}` : ""}`,
  )
}
