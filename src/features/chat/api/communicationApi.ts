import { requestJson } from "@/shared/api/httpClient"
import type { AgentEvent } from "@/features/chat/model/agentEvents"

/**
 * 通信流历史消息列表。
 *
 * 后端响应模型 CommunicationMessageResponse 与 SSE 推送的事件载荷字段一致，
 * 因此前端复用 AgentEvent 类型；调用方可以直接把它喂给 chatStore.appendEvent / hydrateScene。
 */
export type CommunicationMessage = AgentEvent

export type ListCommunicationMessagesQuery = {
  // 仅返回 seq > after_seq 的消息，用于 SSE 断线续传或翻页。默认 0。
  after_seq?: number
  // 单次最多返回多少条；后端默认 500，最大 5000。
  limit?: number
  // 是否读取最新 N 条消息窗口；用于打开 scene 时恢复最近对话上下文。
  latest?: boolean
}

export type ListCommunicationMessagesOptions = {
  timeoutMs?: number
}

/**
 * 拉取指定通信流的历史消息（按 seq 升序）。
 *
 * 用于前端 attach 后 hydrate 最近 N 条事件，重建已运行场景的对话上下文。
 */
export function listCommunicationMessages(
  streamId: string,
  query: ListCommunicationMessagesQuery = {},
  options: ListCommunicationMessagesOptions = {},
) {
  const search = new URLSearchParams()
  if (typeof query.after_seq === "number") {
    search.set("after_seq", String(query.after_seq))
  }
  if (typeof query.limit === "number") {
    search.set("limit", String(query.limit))
  }
  if (typeof query.latest === "boolean") {
    search.set("latest", String(query.latest))
  }
  const queryString = search.toString()
  const url = `/api/communication/streams/${encodeURIComponent(streamId)}/messages${
    queryString ? `?${queryString}` : ""
  }`
  return requestJson<CommunicationMessage[]>(url, { timeoutMs: options.timeoutMs })
}
