import type { AgentEvent, AgentExecutionInterruptedPayload, AskUserRequestedPayload } from "@/features/chat/model/agentEvents"
import type { ChatMessage } from "@/features/chat/model/chatTypes"
import {
  buildInitialContextCompressionBubbleMetadata,
  contextCompressionBubbleStatus,
  contextCompressionBubbleText,
  contextCompressionEventJobId,
  reduceContextCompressionBubbleMetadata,
  type ContextCompressionBubbleMetadata,
} from "@/features/chat/runtime/executionProcess"
import { buildUserVisibleToolResultMetadata, userVisibleToolResultText } from "@/features/chat/runtime/userVisibleToolResults"
import type { UserMessageAcceptedPayload } from "@/features/chat/model/agentEvents"
import type { AgentRuntimeState } from "@/features/chat/model/chatStore"

type RecordValue = Record<string, unknown>

function recordValue(value: unknown): RecordValue {
  return value && typeof value === "object" && !Array.isArray(value) ? value as RecordValue : {}
}

function stringValue(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null
}

function eventOwner(event: AgentEvent): string | null {
  return stringValue(recordValue(event.payload).agent_instance_id) ?? stringValue(event.metadata?.agent_instance_id)
}

function messageBase(event: AgentEvent, agentInstanceId: string, text: string, textFormat: ChatMessage["content"]["text_format"], metadata: RecordValue = {}): ChatMessage {
  return {
    id: event.message_id,
    role: "agent",
    createdAt: event.created_at,
    status: "completed",
    content: { text, text_format: textFormat, channel: "web", metadata: {
      ...metadata,
      communication_message_id: event.message_id,
      communication_seq: event.seq,
      agent_instance_id: agentInstanceId,
    } },
    backendMessageId: event.message_id,
    agentInstanceId,
  }
}

export function buildAcceptedConversationMessage(event: AgentEvent, message: ChatMessage | null): ChatMessage | null {
  return message && message.agentInstanceId ? message : null
}

export function buildLifecycleConversationMessage(event: AgentEvent): ChatMessage | null {
  const owner = eventOwner(event)
  if (!owner) return null
  const payload = recordValue(event.payload)
  const frontend = recordValue(payload.frontend_message)
  const text = stringValue(frontend.text)
  if (!text) return null
  const textFormat = (stringValue(frontend.text_format) ?? "markdown") as ChatMessage["content"]["text_format"]
  const interactionState = stringValue(payload.interaction_state) ?? (payload.requires_user_response === true ? "pending" : "none")
  return {
    ...messageBase(event, owner, text, textFormat, {
      ...recordValue(frontend.metadata),
      lifecycle_action: payload.lifecycle_action ?? null,
      requires_user_response: payload.requires_user_response ?? false,
      interaction_state: interactionState,
      loop_decision: recordValue(payload.loop_control).decision ?? null,
    }),
    interactionState: interactionState === "pending" || interactionState === "answered" ? interactionState : "none",
  }
}

export function buildAssistantConversationMessage(event: AgentEvent): ChatMessage | null {
  const owner = eventOwner(event)
  if (!owner) return null
  const payload = recordValue(event.payload)
  const frontend = recordValue(payload.frontend_message)
  const text = stringValue(payload.text) ?? stringValue(payload.message) ?? stringValue(frontend.text)
  if (!text) return null
  const textFormat = (stringValue(payload.text_format) ?? stringValue(frontend.text_format) ?? "markdown") as ChatMessage["content"]["text_format"]
  return { ...messageBase(event, owner, text, textFormat, { projection_identity: `assistant:${event.correlation_id ?? event.message_id}` }), status: "completed" }
}

export function buildInteractionConversationMessage(event: AgentEvent): { message: ChatMessage; pendingInteraction: AskUserRequestedPayload & { eventId: string } } | null {
  const owner = eventOwner(event)
  if (!owner) return null
  const payload = event.payload as AskUserRequestedPayload
  if (!payload?.question?.text) return null
  const message = {
    ...messageBase(event, owner, payload.question.text, payload.question.text_format, {
      interaction_id: payload.interaction_id,
      requires_user_response: payload.requires_user_response ?? true,
      interaction_state: payload.interaction_state ?? "pending",
    }),
    interactionOptions: payload.options,
    interactionState: "pending" as const,
  }
  return { message, pendingInteraction: { ...payload, requires_user_response: payload.requires_user_response ?? true, interaction_state: payload.interaction_state ?? "pending", eventId: event.message_id } }
}

export function buildInterruptedConversationMessage(event: AgentEvent): ChatMessage | null {
  const owner = eventOwner(event)
  if (!owner) return null
  const payload = event.payload as AgentExecutionInterruptedPayload
  return messageBase(event, owner, `Agent 执行中断：${payload.error_message || "未知错误"}`, "markdown", { error_type: payload.error_type, resumable: payload.resumable, retryable: payload.retryable, bubble_kind: "execution_interrupted" })
}

export function buildContextCompressionConversationMessage(event: AgentEvent, current?: ChatMessage | null): ChatMessage | null {
  const owner = eventOwner(event)
  if (!owner) return null
  const currentMetadata = current?.content.metadata as ContextCompressionBubbleMetadata | undefined
  const seed = currentMetadata?.bubble_kind === "context_compression" ? currentMetadata : buildInitialContextCompressionBubbleMetadata(event)
  const metadata = reduceContextCompressionBubbleMetadata(seed, event)
  metadata.process_status = contextCompressionBubbleStatus(metadata)
  metadata.communication_message_id = event.message_id
  metadata.communication_seq = event.seq
  metadata.updated_at = event.created_at
  metadata.agent_instance_id = owner
  return {
    ...messageBase(event, owner, contextCompressionBubbleText(metadata), "plain_text", metadata),
    id: current?.id ?? `context-compression-${contextCompressionEventJobId(event)}`,
    status: contextCompressionBubbleStatus(metadata),
  }
}

export function buildUserVisibleToolConversationMessage(event: AgentEvent): ChatMessage | null {
  const owner = eventOwner(event)
  const metadata = buildUserVisibleToolResultMetadata(event)
  if (!owner || !metadata) return null
  metadata.agent_instance_id = owner
  return {
    ...messageBase(event, owner, userVisibleToolResultText(metadata), "plain_text", metadata),
    id: `user-visible-tool-result-${metadata.tool_call_id}`,
  }
}

export function canonicalAcceptedPayload(event: AgentEvent): UserMessageAcceptedPayload {
  return event.payload as UserMessageAcceptedPayload
}

export function findOpenProjectedMessage(messages: AgentRuntimeState["messages"], kind: string, jobId?: string): ChatMessage | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    if (message.content.metadata?.bubble_kind !== kind) continue
    if (!jobId || message.content.metadata?.compression && recordValue(message.content.metadata.compression).job_id === jobId) return message
  }
  return null
}
