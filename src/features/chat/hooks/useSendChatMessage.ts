import { useMutation } from "@tanstack/react-query"
import { useState } from "react"

import { sendAgentInstanceMessage } from "@/features/chat/api/agentRuntimeApi"
import { attachmentToRequest, type UserMessageAttachment } from "@/features/chat/api/fileResourceApi"
import { useChatStore } from "@/features/chat/model/chatStore"
import type { InteractionSelection, QueuedUserMessage } from "@/features/chat/model/chatTypes"
import { decrementPendingOperationCount, incrementPendingOperationCount, type PendingOperationCounts } from "@/features/chat/model/pendingOperationCounts"
import { chatEventCoordinator } from "@/features/chat/runtime/chatEventCoordinator"

type SendChatMessageOptions = {
  activeAgentInstanceId: string | null
  enqueueInteractionAnsweredPatch: (sceneId: string, agentInstanceId: string, selection: InteractionSelection) => void
  recordMobileChatDebugLog: (label: string, payload?: unknown) => void
  rootAgentInstanceId: string | null
  showMobileSendDiagnostic: (message: string | null) => void
}

export function useSendChatMessage({
  activeAgentInstanceId,
  enqueueInteractionAnsweredPatch,
  recordMobileChatDebugLog,
  rootAgentInstanceId,
  showMobileSendDiagnostic,
}: SendChatMessageOptions) {
  const setAgentInstance = useChatStore((state) => state.setAgentInstance)
  const setStreamId = useChatStore((state) => state.setStreamId)
  const enqueueUserMessage = useChatStore((state) => state.enqueueUserMessage)
  const markQueuedUserMessageFailed = useChatStore((state) => state.markQueuedUserMessageFailed)
  const [pendingCounts, setPendingCounts] = useState<PendingOperationCounts>({})
  const sendMessageMutation = useMutation({
    mutationFn: (args: {
      sceneId: string
      instanceId: string
      streamId: string | null
      message: string
      attachments: UserMessageAttachment[]
      clientMessageId: string
      interactionSelection?: InteractionSelection
      messageMetadata?: Record<string, unknown>
    }) => {
      recordMobileChatDebugLog("send.api.start", {
        sceneId: args.sceneId,
        instanceId: args.instanceId,
        streamId: args.streamId,
        messageLength: args.message.length,
        attachmentCount: args.attachments.length,
        clientMessageId: args.clientMessageId,
        hasInteractionSelection: Boolean(args.interactionSelection),
      })
      return sendAgentInstanceMessage(args.instanceId, {
        user_message: args.message,
        attachments: args.attachments.map(attachmentToRequest),
        client_message_id: args.clientMessageId,
        communication_stream_id: args.streamId,
        render_options: {
          channel: "web",
          preferred_text_format: "html",
          supported_text_formats: ["html", "markdown", "plain_text", "json"],
        },
        ...(args.messageMetadata ? { message_metadata: args.messageMetadata } : {}),
      })
    },
    onMutate: (variables) => {
      recordMobileChatDebugLog("send.mutation.start", {
        sceneId: variables.sceneId,
        instanceId: variables.instanceId,
        streamId: variables.streamId,
        messageLength: variables.message.length,
        attachmentCount: variables.attachments.length,
        clientMessageId: variables.clientMessageId,
      })
      showMobileSendDiagnostic("正在发送消息…")
      setPendingCounts((current) => incrementPendingOperationCount(current, variables.instanceId))
    },
    onSettled: (_data, _error, variables) => {
      setPendingCounts((current) => decrementPendingOperationCount(current, variables.instanceId))
    },
    onSuccess: (data, variables) => {
      recordMobileChatDebugLog("send.mutation.success", {
        sceneId: variables.sceneId,
        instanceId: variables.instanceId,
        streamId: data.communication_stream_id,
        clientMessageId: data.client_message_id ?? variables.clientMessageId,
        queuedForLater: Boolean(data.queued_for_later),
        pendingMessageId: data.pending_message_id ?? null,
      })
      showMobileSendDiagnostic(data.queued_for_later ? "消息已进入待发送队列。" : "消息已提交。")
      if (data.root_agent_instance) {
        const rootInstance = !data.queued_for_later && (data.root_agent_instance.status === "ready" || data.root_agent_instance.status === "paused")
          ? { ...data.root_agent_instance, status: "running" }
          : data.root_agent_instance
        setAgentInstance(variables.sceneId, rootInstance, { syncRunStatus: false })
      }
      setStreamId(variables.sceneId, data.communication_stream_id)
      chatEventCoordinator.setSceneTransportGeneration(variables.sceneId, { streamId: data.communication_stream_id })
      if (data.queued_for_later) {
        const queuedMessage: QueuedUserMessage = {
          id: data.pending_message_id,
          pendingMessageId: data.pending_message_id,
          clientMessageId: data.client_message_id ?? variables.clientMessageId,
          text: variables.message,
          attachments: variables.attachments,
          createdAt: new Date().toISOString(),
          status: "queued",
          agentInstanceId: data.agent_instance_id ?? variables.instanceId,
          interactionSelection: variables.interactionSelection,
        }
        enqueueUserMessage(variables.sceneId, queuedMessage, variables.interactionSelection)
        chatEventCoordinator.syncConversationControls(variables.sceneId, queuedMessage.agentInstanceId!, rootAgentInstanceId)
        return
      }
      if (variables.interactionSelection) {
        enqueueInteractionAnsweredPatch(variables.sceneId, variables.instanceId, variables.interactionSelection)
      }
      chatEventCoordinator.dispatchOptimisticUserMessage(
        variables.sceneId,
        variables.instanceId,
        variables.message,
        data.client_message_id ?? variables.clientMessageId,
        rootAgentInstanceId,
        variables.attachments,
        variables.interactionSelection,
      )
    },
    onError: (error, variables) => {
      const errorMessage = error instanceof Error ? error.message : "Send failed."
      recordMobileChatDebugLog("send.mutation.error", {
        sceneId: variables.sceneId,
        instanceId: variables.instanceId,
        streamId: variables.streamId,
        clientMessageId: variables.clientMessageId,
        messageLength: variables.message.length,
        attachmentCount: variables.attachments.length,
        errorMessage,
      })
      showMobileSendDiagnostic(`发送失败：${errorMessage}`)
      markQueuedUserMessageFailed(variables.sceneId, variables.instanceId, variables.clientMessageId, errorMessage)
      chatEventCoordinator.syncConversationControls(variables.sceneId, variables.instanceId, rootAgentInstanceId)
    },
  })
  return {
    sendMessageMutation,
    isActiveAgentSendPending: activeAgentInstanceId ? (pendingCounts[activeAgentInstanceId] ?? 0) > 0 : false,
  }
}
