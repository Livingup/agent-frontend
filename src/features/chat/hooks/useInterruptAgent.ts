import { useMutation } from "@tanstack/react-query"
import { useState } from "react"

import { interruptAgentInstance } from "@/features/chat/api/agentRuntimeApi"
import { decrementPendingOperationCount, incrementPendingOperationCount, type PendingOperationCounts } from "@/features/chat/model/pendingOperationCounts"
import { chatEventCoordinator } from "@/features/chat/runtime/chatEventCoordinator"

export function useInterruptAgent(rootAgentInstanceId: string | null, activeAgentInstanceId: string | null) {
  const [pendingCounts, setPendingCounts] = useState<PendingOperationCounts>({})
  const interruptMutation = useMutation({
    mutationFn: (args: { sceneId: string; instanceId: string }) =>
      interruptAgentInstance(args.instanceId, { reason: "user_requested" }),
    onMutate: (variables) => {
      setPendingCounts((current) => incrementPendingOperationCount(current, variables.instanceId))
    },
    onSettled: (_data, _error, variables) => {
      setPendingCounts((current) => decrementPendingOperationCount(current, variables.instanceId))
    },
    onError: (error, variables) => {
      chatEventCoordinator.dispatchAssistantMessage(
        variables.sceneId,
        variables.instanceId,
        error instanceof Error ? error.message : "Interrupt failed.",
        rootAgentInstanceId,
      )
    },
  })
  return {
    interruptMutation,
    isActiveAgentInterruptPending: activeAgentInstanceId ? (pendingCounts[activeAgentInstanceId] ?? 0) > 0 : false,
  }
}
