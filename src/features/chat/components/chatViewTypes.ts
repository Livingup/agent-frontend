import type { ReactNode, RefObject } from "react"

import type { AgentParentChildRelationResponse, AgentRuntimeInstance } from "@/features/chat/api/agentRuntimeApi"
import type { UserMessageAttachment } from "@/features/chat/api/fileResourceApi"
import type { useChatPageController } from "@/features/chat/hooks/useChatPageController"
import type { InteractionSelection, QueuedUserMessage } from "@/features/chat/model/chatTypes"
import type { SceneSlice } from "@/features/chat/model/chatStore"
import type { StatusViewModel } from "@/features/chat/runtime/communicationHealth"

export type ChatPageController = ReturnType<typeof useChatPageController>
export type MobileChatPanel = "chat" | "workspace" | "monitor" | "terminal"

/** 两个 View 共用同一份 controller；本类型只包含展示所需的低频页面数据与稳定动作。 */
export type ChatViewProps = {
  controller: ChatPageController
  fallback: ReactNode
  activeSceneId: string | null
  agentInstance: AgentRuntimeInstance | null
  sceneAgentInstances: AgentRuntimeInstance[]
  rootAgentInstanceId: string | null
  parentChildRelations: AgentParentChildRelationResponse[]
  sceneRunStatus: SceneSlice["runStatus"]
  sceneTaskId: string | null
  activeCommunicationView: StatusViewModel | null
  currentWorkspacePath: string | null
  isRootAgentPanel: boolean
  composerTextAreaRef: RefObject<HTMLTextAreaElement | null>
  onSelectAgentInstance: (sceneId: string, instanceId: string) => void
  onCloseAgentInstancePanel: (sceneId: string, instanceId: string) => void
  onRetryActiveCommunication: () => void
  onSubmitUserMessage: (message: string, attachmentsOrSelection?: UserMessageAttachment[] | InteractionSelection, interactionSelection?: InteractionSelection) => void
  onRecallQueuedUserMessage: (message: QueuedUserMessage) => void
  onCopyWorkspacePathsToComposer: (paths: string[]) => void
  chatDebug: (label: string, payload?: unknown) => void
  recordMobileChatDebugLog: (label: string, payload?: unknown) => void
  showMobileSendDiagnostic: (message: string | null) => void
}
