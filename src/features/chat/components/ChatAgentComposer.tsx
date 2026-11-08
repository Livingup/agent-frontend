import { Composer } from "@/features/chat/components/Composer"
import type { ChatViewProps } from "@/features/chat/components/chatViewTypes"
import { useIsAgentTimelineRunning } from "@/features/chat/hooks/useAgentUiProjection"
import { effectiveAgentPanelStatus, isReleasedChildAgentPanel } from "@/features/chat/model/agentPanelRules"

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
  if (!activeSceneId || !agentInstance) return null
  const isTimelineRunning = useIsAgentTimelineRunning(activeSceneId, agentInstance.instance_id)
  const isReleasedChildAgent = isReleasedChildAgentPanel(agentInstance, rootAgentInstanceId, parentChildRelations)
  const status = effectiveAgentPanelStatus(agentInstance, rootAgentInstanceId, parentChildRelations, isTimelineRunning)
  return (
    <Composer
      sceneId={activeSceneId}
      agentInstanceId={agentInstance.instance_id}
      disabled={controller.isActiveAgentSendPending || isReleasedChildAgent}
      placeholder={isReleasedChildAgent ? "该子 Agent 已结束，不能继续输入。" : `Send to ${agentInstance.agent_definition_id}, instance ${agentInstance.instance_id}`}
      isRunning={status === "running" && !isReleasedChildAgent}
      isInterrupting={controller.isActiveAgentInterruptPending}
      isCompletingTask={controller.isTaskCompletionPending}
      textAreaElementRef={composerTextAreaRef}
      presentation={presentation}
      onInterrupt={() => controller.interruptMutation.mutate({
        sceneId: activeSceneId,
        instanceId: agentInstance.instance_id,
      })}
      onCompleteTask={isRootAgentPanel ? controller.requestCompleteCurrentTask : undefined}
      onSubmit={onSubmitUserMessage}
      onDebug={presentation === "mobile" ? recordMobileChatDebugLog : chatDebug}
      onDiagnostic={presentation === "mobile" ? showMobileSendDiagnostic : undefined}
    />
  )
}
