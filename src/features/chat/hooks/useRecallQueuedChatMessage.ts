import { useMutation } from "@tanstack/react-query"

import { removeAgentInstancePendingUserMessage } from "@/features/chat/api/agentRuntimeApi"
import { useChatStore } from "@/features/chat/model/chatStore"
import { chatEventCoordinator } from "@/features/chat/runtime/chatEventCoordinator"

export function useRecallQueuedChatMessage(rootAgentInstanceId: string | null) {
  const removeQueuedUserMessage = useChatStore((state) => state.removeQueuedUserMessage)
  return useMutation({
    mutationFn: (args: { sceneId: string; instanceId: string; pendingMessageId: string }) =>
      removeAgentInstancePendingUserMessage(args.instanceId, args.pendingMessageId),
    onMutate: ({ sceneId, instanceId }) => chatEventCoordinator.captureInstanceRequest(sceneId, instanceId),
    onSuccess: (data, variables, current) => {
      if (!current?.(data.runtimeBootId) || data.agent_instance?.instance_id !== variables.instanceId) return
      chatEventCoordinator.dispatchInstanceReceipt(variables.sceneId, variables.instanceId, data.agent_instance)
      removeQueuedUserMessage(variables.sceneId, variables.instanceId, variables.pendingMessageId)
      chatEventCoordinator.syncConversationControls(variables.sceneId, variables.instanceId, rootAgentInstanceId)
    },
    onError: (error, variables, current) => {
      if (!current?.()) return
      chatEventCoordinator.dispatchAssistantMessage(
        variables.sceneId,
        variables.instanceId,
        error instanceof Error ? error.message : "Recall queued message failed.",
        rootAgentInstanceId,
      )
    },
  })
}
