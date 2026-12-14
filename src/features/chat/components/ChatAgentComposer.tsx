import { useCallback } from "react"
import { Composer } from "@/features/chat/components/Composer"
import type { ChatViewProps } from "@/features/chat/components/chatViewTypes"
import { useIsAgentTimelineRunning } from "@/features/chat/hooks/useAgentUiProjection"
import { isReleasedChildAgentPanel } from "@/features/chat/model/agentPanelRules"
import { validStatus } from "@/features/chat/model/instanceStatus.rules"

export function ChatAgentComposer({
  controller,
  activeSceneId,
  agentInstance,
  rootAgentInstanceId,
  parentChildRelations,
  isRootAgentPanel,
  composerTextAreaRef,
  onSubmitUserMessage,
  chatDebug,
  recordMobileChatDebugLog,
  showMobileSendDiagnostic,
  presentation,
}: ChatViewProps & { presentation: "desktop" | "mobile" }) {
  const instanceId = agentInstance?.instance_id ?? ""
  const isTimelineRunning = useIsAgentTimelineRunning(activeSceneId ?? "", instanceId)
  const interruptMutation = controller.interruptMutation
  const handleInterrupt = useCallback(() => {
    if (!activeSceneId || !instanceId) return
    interruptMutation.mutate({
      sceneId: activeSceneId,
      instanceId,
    })
  }, [activeSceneId, instanceId, interruptMutation])
  if (!activeSceneId || !agentInstance) return null
  const isReleasedChildAgent = isReleasedChildAgentPanel(agentInstance, rootAgentInstanceId, parentChildRelations)
  const isRunning = validStatus(agentInstance)?.status === "running" || isTimelineRunning
  return (
    <Composer
      sceneId={activeSceneId}
      agentInstanceId={agentInstance.instance_id}
      disabled={controller.isActiveAgentSendPending || isReleasedChildAgent}
      placeholder={isReleasedChildAgent ? "该子 Agent 已结束，不能继续输入。" : `Send to ${agentInstance.agent_definition_id}, instance ${agentInstance.instance_id}`}
      isRunning={isRunning && !isReleasedChildAgent}
      isInterrupting={controller.isActiveAgentInterruptPending}
      isCompletingTask={controller.isTaskCompletionPending}
      textAreaElementRef={composerTextAreaRef}
      presentation={presentation}
      onInterrupt={handleInterrupt}
      onCompleteTask={isRootAgentPanel ? controller.requestCompleteCurrentTask : undefined}
      onSubmit={onSubmitUserMessage}
      onDebug={presentation === "mobile" ? recordMobileChatDebugLog : chatDebug}
      onDiagnostic={presentation === "mobile" ? showMobileSendDiagnostic : undefined}
    />
  )
}
