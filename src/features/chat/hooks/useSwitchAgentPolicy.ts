import { useMutation } from "@tanstack/react-query"
import { useCallback, useState } from "react"

import { switchAgentInstanceLlmPolicy } from "@/features/chat/api/agentRuntimeApi"
import {
  beginPolicySwitch,
  createAgentPolicySwitchState,
  finishPolicySwitch,
  isPolicySwitchPending,
} from "@/features/chat/model/agentPolicySwitchState"
import { chatEventCoordinator } from "@/features/chat/runtime/chatEventCoordinator"
import { HttpError } from "@/shared/api/httpClient"
import { useAppNotification } from "@/shared/interaction/AppInteractionProvider"

export function useSwitchAgentPolicy() {
  const { notify } = useAppNotification()
  const [pendingCounts, setPendingCounts] = useState(createAgentPolicySwitchState)
  const mutation = useMutation({
    mutationFn: (args: { sceneId: string; instanceId: string; llmPolicyGroupId: string }) =>
      switchAgentInstanceLlmPolicy(args.instanceId, { llm_policy_group_id: args.llmPolicyGroupId }),
    onMutate: (variables) => {
      setPendingCounts((current) => beginPolicySwitch(current, variables.sceneId, variables.instanceId))
      return chatEventCoordinator.captureInstanceRequest(variables.sceneId, variables.instanceId)
    },
    onSettled: (_data, _error, variables) => {
      setPendingCounts((current) => finishPolicySwitch(current, variables.sceneId, variables.instanceId))
    },
    onSuccess: (instance, variables, current) => {
      if (current?.(instance.runtimeBootId)) chatEventCoordinator.dispatchInstanceReceipt(variables.sceneId, variables.instanceId, instance)
    },
    onError: (error, _variables, current) => {
      if (!current?.()) return
      const errorMessage = error instanceof Error ? error.message : "切换策略组失败。"
      // Only the runtime has the actual model history, including native compaction items.
      if (error instanceof HttpError && error.status === 400 &&
          (error.body as { code?: unknown } | null)?.code === "openai_compaction_incompatible") {
        notify({
          title: "无法切换策略组",
          message: errorMessage,
          tone: "warning",
        })
        return
      }
      notify({
        title: "切换策略组失败",
        message: errorMessage,
        tone: "error",
      })
    },
  })
  const isSwitchingFor = useCallback(
    (sceneId: string, instanceId: string) => isPolicySwitchPending(pendingCounts, sceneId, instanceId),
    [pendingCounts],
  )
  return {
    ...mutation,
    isSwitchingFor,
  }
}
