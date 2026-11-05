import { useMutation } from "@tanstack/react-query"

import { switchAgentInstanceLlmPolicy } from "@/features/chat/api/agentRuntimeApi"
import { useChatStore } from "@/features/chat/model/chatStore"
import { chatEventCoordinator } from "@/features/chat/runtime/chatEventCoordinator"

export function useSwitchAgentPolicy(rootAgentInstanceId: string | null) {
  const setAgentInstance = useChatStore((state) => state.setAgentInstance)
  return useMutation({
    mutationFn: (args: { sceneId: string; instanceId: string; llmPolicyGroupId: string }) =>
      switchAgentInstanceLlmPolicy(args.instanceId, { llm_policy_group_id: args.llmPolicyGroupId }),
    onSuccess: (instance, variables) => setAgentInstance(variables.sceneId, instance),
    onError: (error, variables) => {
      chatEventCoordinator.dispatchAssistantMessage(
        variables.sceneId,
        variables.instanceId,
        error instanceof Error ? error.message : "Switch execution policy failed.",
        rootAgentInstanceId,
      )
    },
  })
}
