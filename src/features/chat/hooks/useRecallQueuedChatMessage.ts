import { useMutation } from "@tanstack/react-query"

import { removeAgentInstancePendingUserMessage } from "@/features/chat/api/agentRuntimeApi"
import { useChatStore } from "@/features/chat/model/chatStore"
import { chatEventCoordinator } from "@/features/chat/runtime/chatEventCoordinator"

export function useRecallQueuedChatMessage(rootAgentInstanceId: string | null) {
  const setAgentInstance = useChatStore((state) => state.setAgentInstance)
  const removeQueuedUserMessage = useChatStore((state) => state.removeQueuedUserMessage)
  return useMutation({
    mutationFn: (args: { sceneId: string; instanceId: string; pendingMessageId: string }) =>
      removeAgentInstancePendingUserMessage(args.instanceId, args.pendingMessageId),
    onSuccess: (data, variables) => {
      setAgentInstance(variables.sceneId, data.agent_instance, { syncRunStatus: false })
      removeQueuedUserMessage(variables.sceneId, variables.instanceId, variables.pendingMessageId)
      chatEventCoordinator.syncConversationControls(variables.sceneId, variables.instanceId, rootAgentInstanceId)
    },
    onError: (error, variables) => {
      chatEventCoordinator.dispatchAssistantMessage(
        variables.sceneId,
        variables.instanceId,
        error instanceof Error ? error.message : "Recall queued message failed.",
        rootAgentInstanceId,
      )
    },
  })
}
