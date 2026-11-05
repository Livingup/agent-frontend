import { useMutation } from "@tanstack/react-query"
import { useRef, useState, type RefObject } from "react"

import { completeCurrentSceneTask } from "@/features/chat/api/agentRuntimeApi"
import { focusContextKeys } from "@/features/chat/api/focusContextApi"
import { useChatStore } from "@/features/chat/model/chatStore"
import { useSceneUiStore } from "@/features/chat/model/sceneStore"
import { queryClient } from "@/shared/api/queryClient"
import { useAppConfirm, useAppNotification } from "@/shared/interaction/AppInteractionProvider"

type CompleteCurrentTaskOptions = {
  activeSceneId: string | null
  composerTextAreaRef: RefObject<HTMLTextAreaElement | null>
  currentWorkspacePath: string | null
  isRootAgentPanel: boolean
}

export function useCompleteCurrentTask({
  activeSceneId,
  composerTextAreaRef,
  currentWorkspacePath,
  isRootAgentPanel,
}: CompleteCurrentTaskOptions) {
  const confirm = useAppConfirm()
  const { notify } = useAppNotification()
  const [taskCompletionPendingSceneId, setTaskCompletionPendingSceneId] = useState<string | null>(null)
  const taskCompletionInFlightSceneIdRef = useRef<string | null>(null)
  const completeCurrentTaskMutation = useMutation({
    mutationFn: (args: { sceneId: string; workspacePath: string }) =>
      completeCurrentSceneTask(args.sceneId, args.workspacePath),
    onMutate: (variables) => {
      setTaskCompletionPendingSceneId(variables.sceneId)
    },
    onSettled: (_data, _error, variables) => {
      setTaskCompletionPendingSceneId((current) => current === variables.sceneId ? null : current)
      if (taskCompletionInFlightSceneIdRef.current === variables.sceneId) {
        taskCompletionInFlightSceneIdRef.current = null
      }
    },
    onSuccess: (result) => {
      if (result.outcome !== "completed") {
        notify({
          title: "结束任务会话",
          message: result.message,
          tone: "warning",
        })
      } else {
        queryClient.removeQueries({ queryKey: focusContextKeys.all })
      }
    },
    onError: (error) => {
      notify({
        title: "结束任务会话失败",
        message: error instanceof Error ? error.message : "结束任务会话失败。",
        tone: "error",
      })
    },
  })

  const requestCompleteCurrentTask = async () => {
    if (
      !activeSceneId
      || !currentWorkspacePath
      || !isRootAgentPanel
      || (activeSceneId && taskCompletionPendingSceneId === activeSceneId)
      || completeCurrentTaskMutation.isPending
      || taskCompletionInFlightSceneIdRef.current !== null
    ) return
    const targetSceneId = activeSceneId
    const targetWorkspacePath = currentWorkspacePath
    taskCompletionInFlightSceneIdRef.current = targetSceneId
    const releaseConfirmationClaim = () => {
      if (taskCompletionInFlightSceneIdRef.current === targetSceneId) {
        taskCompletionInFlightSceneIdRef.current = null
      }
    }
    const confirmed = await confirm({
      title: "结束当前 Task 会话",
      description: "当前 Task、终端和子 Agent 将结束并清理；Scene 和主 Agent 会继续保留。",
      confirmLabel: "结束任务会话",
      cancelLabel: "取消",
      tone: "danger",
      focusFallback: () => composerTextAreaRef.current,
      preferFocusFallback: true,
    })
    if (!confirmed) {
      releaseConfirmationClaim()
      return
    }
    const latestWorkspacePath = useSceneUiStore.getState().currentWorkspacePath
    const latestScene = useChatStore.getState().scenes[targetSceneId]
    const latestSelectedAgentInstanceId = latestScene
      ? latestScene.selectedAgentInstanceId ?? latestScene.agentInstance?.instance_id ?? latestScene.rootAgentInstanceId
      : null
    if (
      latestWorkspacePath !== targetWorkspacePath
      || useChatStore.getState().activeSceneId !== targetSceneId
      || !latestScene
      || latestSelectedAgentInstanceId !== latestScene.rootAgentInstanceId
    ) {
      releaseConfirmationClaim()
      notify({
        title: "未结束任务会话",
        message: "确认期间当前工作区、Scene 或 Agent 面板已变化，请在目标根 Agent 面板重新操作。",
        tone: "warning",
      })
      return
    }
    completeCurrentTaskMutation.mutate({
      sceneId: targetSceneId,
      workspacePath: targetWorkspacePath,
    })
  }

  return {
    isTaskCompletionPending: Boolean(activeSceneId && taskCompletionPendingSceneId === activeSceneId),
    requestCompleteCurrentTask,
  }
}
