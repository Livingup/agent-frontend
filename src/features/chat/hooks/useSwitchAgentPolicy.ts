import { useMutation } from "@tanstack/react-query"

import { switchAgentInstanceLlmPolicy } from "@/features/chat/api/agentRuntimeApi"
import { useChatStore } from "@/features/chat/model/chatStore"
import { chatEventCoordinator } from "@/features/chat/runtime/chatEventCoordinator"
import { HttpError } from "@/shared/api/httpClient"
import { useAppConfirm } from "@/shared/interaction/AppInteractionProvider"

export function useSwitchAgentPolicy(rootAgentInstanceId: string | null) {
  const confirm = useAppConfirm()
  const setAgentInstance = useChatStore((state) => state.setAgentInstance)
  return useMutation({
    mutationFn: (args: { sceneId: string; instanceId: string; llmPolicyGroupId: string }) =>
      switchAgentInstanceLlmPolicy(args.instanceId, { llm_policy_group_id: args.llmPolicyGroupId }),
    onSuccess: (instance, variables) => setAgentInstance(variables.sceneId, instance),
    onError: (error, variables) => {
      // Only the runtime has the actual model history, including native compaction items.
      if (error instanceof HttpError && error.status === 400 &&
          (error.body as { code?: unknown } | null)?.code === "openai_compaction_incompatible") {
        void confirm({
          title: "无法切换策略组",
          description: error.message,
          confirmLabel: "我知道了",
          cancelLabel: "关闭",
          tone: "warning",
        })
        return
      }
      chatEventCoordinator.dispatchAssistantMessage(
        variables.sceneId,
        variables.instanceId,
        error instanceof Error ? error.message : "Switch execution policy failed.",
        rootAgentInstanceId,
      )
    },
  })
}
