import { useMutation } from "@tanstack/react-query"
import { useState } from "react"

import { sendAgentInstanceMessage } from "@/features/chat/api/agentRuntimeApi"
import { attachmentToRequest, type UserMessageAttachment } from "@/features/chat/api/fileResourceApi"
import { getAgentRuntimeState, useChatStore } from "@/features/chat/model/chatStore"
import { validStatus } from "@/features/chat/model/instanceStatus.rules"
import { listChatBubblePersistenceSnapshots } from "@/features/chat/runtime/chatBubblePersistenceOutbox"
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
  showMobileSendDiagnostic,
}: SendChatMessageOptions) {
  const enqueueUserMessage = useChatStore((state) => state.enqueueUserMessage)
  const markQueuedUserMessageFailed = useChatStore((state) => state.markQueuedUserMessageFailed)
  const [pendingCounts, setPendingCounts] = useState<PendingOperationCounts>({})
  const sendMessageMutation = useMutation({
    retry: false,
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
      const instance = useChatStore.getState().scenes[args.sceneId]?.agentInstances[args.instanceId]
      if (!instance || instance.unavailable === "missing") throw new Error("目标实例已不可用。")
      const selection = args.interactionSelection
      const ledger = getAgentRuntimeState(args.sceneId, args.instanceId)
      const pending = ledger?.pendingInteraction
      if (selection) {
        if (!pending || pending.eventId !== selection.interactionMessageId || !pending.status_version
          || (selection.statusVersion && selection.statusVersion !== pending.status_version)
          || (selection.interactionId && selection.interactionId !== pending.interaction_id)
          || instance.status_version !== pending.status_version || validStatus(instance)?.waiting_reason !== "user_input") {
          throw new Error("问题状态已变化，请同步后重试。")
        }
        const original = ledger.messages.find((m) => m.id === pending.eventId)
        if (!original?.content.metadata?.chat_bubble_sort_order && !listChatBubblePersistenceSnapshots(args.sceneId)
          .some((item) => item.bubbleId === pending.eventId && item.body.agent_instance_id === args.instanceId)) {
          throw new Error("问题卡片尚未保存，请稍后重试。")
        }
      }
      return sendAgentInstanceMessage(args.instanceId, {
        ...(selection && pending?.status_version ? { interaction_reply: { interaction_id: pending.interaction_id,
          status_version: pending.status_version, selected_option_id: selection.optionId ?? null } } : {}),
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
      const scene = useChatStore.getState().scenes[variables.sceneId]
      const pending = getAgentRuntimeState(variables.sceneId, variables.instanceId)?.pendingInteraction
      return { current: chatEventCoordinator.captureInstanceRequest(variables.sceneId, variables.instanceId),
        root: scene?.rootAgentInstanceId ?? null, taskId: scene?.agentInstances[variables.instanceId]?.task_id,
        interactionId: pending?.interaction_id }
    },
    onSettled: (_data, _error, variables) => {
      setPendingCounts((current) => decrementPendingOperationCount(current, variables.instanceId))
    },
    onSuccess: (data, variables, request) => {
      if (!request?.current(data.runtimeBootId)) return
      if (data.agent_instance_id !== variables.instanceId || data.agent_instance?.instance_id !== variables.instanceId
        || data.task_id !== request.taskId || data.agent_instance.task_id !== request.taskId
        || (variables.streamId && variables.streamId !== data.communication_stream_id)
        || (data.client_message_id && data.client_message_id !== variables.clientMessageId)) {
        chatEventCoordinator.refreshInventory(variables.sceneId, true)
        return
      }
      recordMobileChatDebugLog("send.mutation.success", {
        sceneId: variables.sceneId,
        instanceId: variables.instanceId,
        streamId: data.communication_stream_id,
        clientMessageId: data.client_message_id ?? variables.clientMessageId,
        queuedForLater: Boolean(data.queued_for_later),
        pendingMessageId: data.pending_message_id ?? null,
      })
      showMobileSendDiagnostic(data.queued_for_later ? "消息已进入待发送队列。" : "消息已提交。")
      chatEventCoordinator.dispatchInstanceReceipt(variables.sceneId, variables.instanceId, data.agent_instance)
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
        chatEventCoordinator.syncConversationControls(variables.sceneId, variables.instanceId, request.root)
        return
      }
      const selection = variables.interactionSelection
      const resolution = data.interaction_resolution
      const confirmed = selection && resolution?.kind === "answered" && resolution.interaction_id === request.interactionId
        && resolution.bubble_id === selection.interactionMessageId && resolution.client_message_id === variables.clientMessageId
        && resolution.selected_option_id === (selection.optionId ?? null)
        ? { ...selection, interactionId: resolution.interaction_id, confirmed: true } : undefined
      if (selection && !confirmed) {
        chatEventCoordinator.refreshInventory(variables.sceneId, true)
        return
      }
      if (confirmed) enqueueInteractionAnsweredPatch(variables.sceneId, variables.instanceId, confirmed)
      chatEventCoordinator.dispatchOptimisticUserMessage(
        variables.sceneId,
        variables.instanceId,
        variables.message,
        data.client_message_id ?? variables.clientMessageId,
        request.root,
        variables.attachments,
        confirmed,
      )
    },
    onError: (error, variables, request) => {
      if (!request?.current()) return
      chatEventCoordinator.refreshInventory(variables.sceneId, true)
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
      chatEventCoordinator.syncConversationControls(variables.sceneId, variables.instanceId, request.root)
    },
  })
  return {
    sendMessageMutation,
    isActiveAgentSendPending: activeAgentInstanceId ? (pendingCounts[activeAgentInstanceId] ?? 0) > 0 : false,
  }
}
