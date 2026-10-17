import { listSceneChatBubbles } from "@/features/chat/api/agentRuntimeApi"
import { chatBubbleToMessage } from "@/features/chat/model/chatStore"
import type { ConversationHistoryPage } from "@/features/chat/model/conversationHistory"
import { buildConversationRenderableMessages } from "@/features/chat/model/conversationProjection"
import {
  CONVERSATION_HISTORY_PAGE_SIZE,
  CONVERSATION_HISTORY_REQUEST_TIMEOUT_MS,
} from "@/features/chat/runtime/runtimeConfig"
import { HttpError } from "@/shared/api/httpClient"

export class ConversationHistoryProtocolError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "ConversationHistoryProtocolError"
  }
}

export const conversationHistoryKeys = {
  all: ["conversationHistory"] as const,
  session: (
    sceneId: string,
    agentInstanceId: string,
    originRevision: number,
    sessionId: string,
  ) =>
    [
      ...conversationHistoryKeys.all,
      "session",
      sceneId,
      agentInstanceId,
      originRevision,
      sessionId,
    ] as const,
  page: (
    sceneId: string,
    agentInstanceId: string,
    originRevision: number,
    sessionId: string,
    cursor: number | null,
  ) =>
    [
      ...conversationHistoryKeys.session(
        sceneId,
        agentInstanceId,
        originRevision,
        sessionId,
      ),
      "page",
      cursor,
    ] as const,
}

export function shouldRetryConversationHistoryQuery(
  failureCount: number,
  error: unknown,
): boolean {
  if (failureCount >= 1) return false
  if (error instanceof ConversationHistoryProtocolError) return false
  if (error instanceof DOMException && error.name === "AbortError") return false
  if (error && typeof error === "object" && (error as any).name === "AbortError") return false
  if (error instanceof HttpError) {
    // 4xx（包含 401、403、404 等）不自动重试
    if (error.status >= 400 && error.status < 500) return false
    // 5xx 可重试 1 次
    return true
  }
  // 其他暂时网络错误、超时等可重试 1 次
  return true
}

export async function fetchConversationHistoryPage(
  sceneId: string,
  agentInstanceId: string,
  beforeSortOrder: number | null,
  signal: AbortSignal,
): Promise<ConversationHistoryPage> {
  const response = await listSceneChatBubbles(
    sceneId,
    {
      limit: CONVERSATION_HISTORY_PAGE_SIZE,
      before_sort_order: beforeSortOrder ?? undefined,
      agent_instance_id: agentInstanceId,
    },
    {
      signal,
      timeoutMs: CONVERSATION_HISTORY_REQUEST_TIMEOUT_MS,
    },
  )

  if (!response || !Array.isArray(response.messages)) {
    throw new ConversationHistoryProtocolError(
      `Invalid chat bubbles response shape for scene=${sceneId} agent=${agentInstanceId}`,
    )
  }

  const rawBubbles = response.messages
  const rawCount = rawBubbles.length

  if (rawCount === 0) {
    return {
      requestedBeforeSortOrder: beforeSortOrder,
      rawCount: 0,
      nextBeforeSortOrder: null,
      maxSortOrder: null,
      messages: [],
    }
  }

  const normalizedTargetOwner = agentInstanceId.trim()
  let minSortOrder = Infinity
  let maxSortOrder = -Infinity

  for (const bubble of rawBubbles) {
    if (!bubble || typeof bubble !== "object") {
      throw new ConversationHistoryProtocolError(
        `Invalid bubble item in response for scene=${sceneId} agent=${agentInstanceId}`,
      )
    }

    if (bubble.scene_id !== sceneId) {
      throw new ConversationHistoryProtocolError(
        `Bubble scene mismatch: expected=${sceneId} actual=${bubble.scene_id}`,
      )
    }

    const bubbleOwner =
      typeof bubble.agent_instance_id === "string"
        ? bubble.agent_instance_id.trim()
        : ""
    if (bubbleOwner !== normalizedTargetOwner) {
      throw new ConversationHistoryProtocolError(
        `Bubble owner mismatch: expected=${normalizedTargetOwner} actual=${bubbleOwner}`,
      )
    }

    const sortOrder = bubble.sort_order
    if (
      typeof sortOrder !== "number" ||
      !Number.isFinite(sortOrder) ||
      sortOrder <= 0
    ) {
      throw new ConversationHistoryProtocolError(
        `Invalid sort_order=${sortOrder} for bubble=${bubble.bubble_id}`,
      )
    }

    if (beforeSortOrder !== null && sortOrder >= beforeSortOrder) {
      throw new ConversationHistoryProtocolError(
        `Sort order ${sortOrder} not strictly less than requested cursor ${beforeSortOrder}`,
      )
    }

    if (sortOrder < minSortOrder) minSortOrder = sortOrder
    if (sortOrder > maxSortOrder) maxSortOrder = sortOrder
  }

  const nextBeforeSortOrder = Number.isFinite(minSortOrder) ? minSortOrder : null
  const pageMaxSortOrder = Number.isFinite(maxSortOrder) ? maxSortOrder : null

  if (nextBeforeSortOrder === null) {
    throw new ConversationHistoryProtocolError(
      `Failed to determine nextBeforeSortOrder for non-empty page in scene=${sceneId}`,
    )
  }

  const rawMessages = rawBubbles.map(chatBubbleToMessage)
  const messages = buildConversationRenderableMessages(rawMessages)

  return {
    requestedBeforeSortOrder: beforeSortOrder,
    rawCount,
    nextBeforeSortOrder,
    maxSortOrder: pageMaxSortOrder,
    messages,
  }
}
