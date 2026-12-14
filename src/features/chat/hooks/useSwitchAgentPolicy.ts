import { useMutation } from "@tanstack/react-query"
import { useCallback, useRef, useState } from "react"

import { switchAgentInstanceLlmPolicy } from "@/features/chat/api/agentRuntimeApi"
import {
  beginPolicySwitch,
  completePolicySwitchFailure,
  completePolicySwitchSuccess,
  createAgentPolicySwitchState,
  getPolicySwitchError,
  isPolicySwitchPending,
} from "@/features/chat/model/agentPolicySwitchState"
import { useChatStore } from "@/features/chat/model/chatStore"
import { chatEventCoordinator } from "@/features/chat/runtime/chatEventCoordinator"
import { HttpError } from "@/shared/api/httpClient"
import { useAppConfirm } from "@/shared/interaction/AppInteractionProvider"

export function useSwitchAgentPolicy(rootAgentInstanceId: string | null) {
  const confirm = useAppConfirm()
  const setAgentInstance = useChatStore((state) => state.setAgentInstance)
  const requestSeqRef = useRef(0)
  const [policySwitchState, setPolicySwitchState] = useState(createAgentPolicySwitchState)
  const mutation = useMutation({
    mutationFn: (args: { sceneId: string; instanceId: string; llmPolicyGroupId: string }) =>
      switchAgentInstanceLlmPolicy(args.instanceId, { llm_policy_group_id: args.llmPolicyGroupId }),
    onMutate: (variables) => {
      const requestSeq = requestSeqRef.current + 1
      requestSeqRef.current = requestSeq
      setPolicySwitchState((current) =>
        beginPolicySwitch(current, variables.sceneId, variables.instanceId, requestSeq),
      )
      return { requestSeq }
    },
    onSuccess: (instance, variables, context) => {
      setPolicySwitchState((current) =>
        completePolicySwitchSuccess(current, variables.sceneId, variables.instanceId, context?.requestSeq),
      )
      setAgentInstance(variables.sceneId, instance)
    },
    onError: (error, variables, context) => {
      const errorMessage = error instanceof Error ? error.message : "Switch execution policy failed."
      setPolicySwitchState((current) =>
        completePolicySwitchFailure(current, variables.sceneId, variables.instanceId, context?.requestSeq, errorMessage),
      )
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
        errorMessage,
        rootAgentInstanceId,
      )
    },
  })
  const isSwitchingFor = useCallback(
    (sceneId: string, instanceId: string) => isPolicySwitchPending(policySwitchState, sceneId, instanceId),
    [policySwitchState],
  )
  const getErrorFor = useCallback(
    (sceneId: string, instanceId: string) => getPolicySwitchError(policySwitchState, sceneId, instanceId),
    [policySwitchState],
  )
  return {
    ...mutation,
    isSwitchingFor,
    getErrorFor,
  }
}
