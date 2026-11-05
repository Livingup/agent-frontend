import type { RefObject } from "react"

import { useChatConfigOptions } from "@/features/chat/hooks/useChatConfigOptions"
import { useChatWorkspaceController } from "@/features/chat/hooks/useChatWorkspaceController"
import { useCompleteCurrentTask } from "@/features/chat/hooks/useCompleteCurrentTask"
import { useDesktopChatLayout } from "@/features/chat/hooks/useDesktopChatLayout"
import { useInterruptAgent } from "@/features/chat/hooks/useInterruptAgent"
import { useRecallQueuedChatMessage } from "@/features/chat/hooks/useRecallQueuedChatMessage"
import { useSendChatMessage } from "@/features/chat/hooks/useSendChatMessage"
import { useSwitchAgentPolicy } from "@/features/chat/hooks/useSwitchAgentPolicy"
import type { InteractionSelection } from "@/features/chat/model/chatTypes"

type ChatPageControllerOptions = {
  activeAgentInstanceId: string | null
  activeAgentTerminalCount: number
  activeSceneId: string | null
  composerTextAreaRef: RefObject<HTMLTextAreaElement | null>
  currentWorkspacePath: string | null
  enqueueInteractionAnsweredPatch: (sceneId: string, agentInstanceId: string, selection: InteractionSelection) => void
  isMobileLayout: boolean
  isRootAgentPanel: boolean
  onBeforeWorkspaceOpen: () => void
  recordMobileChatDebugLog: (label: string, payload?: unknown) => void
  rootAgentInstanceId: string | null
  showMobileSendDiagnostic: (message: string | null) => void
}

/** 只组合共享用例，不拥有 Scene attach/recovery，也不向下传递高频消息流。 */
export function useChatPageController(options: ChatPageControllerOptions) {
  const config = useChatConfigOptions()
  const desktopLayout = useDesktopChatLayout({
    activeAgentTerminalCount: options.activeAgentTerminalCount,
    activeSceneId: options.activeSceneId,
    isMobileLayout: options.isMobileLayout,
  })
  const workspace = useChatWorkspaceController({
    currentWorkspacePath: options.currentWorkspacePath,
    isMobileLayout: options.isMobileLayout,
    onBeforeWorkspaceOpen: options.onBeforeWorkspaceOpen,
  })
  const taskCompletion = useCompleteCurrentTask({
    activeSceneId: options.activeSceneId,
    composerTextAreaRef: options.composerTextAreaRef,
    currentWorkspacePath: options.currentWorkspacePath,
    isRootAgentPanel: options.isRootAgentPanel,
  })
  const send = useSendChatMessage({
    activeAgentInstanceId: options.activeAgentInstanceId,
    enqueueInteractionAnsweredPatch: options.enqueueInteractionAnsweredPatch,
    recordMobileChatDebugLog: options.recordMobileChatDebugLog,
    rootAgentInstanceId: options.rootAgentInstanceId,
    showMobileSendDiagnostic: options.showMobileSendDiagnostic,
  })
  const recallQueuedMessageMutation = useRecallQueuedChatMessage(options.rootAgentInstanceId)
  const switchPolicyMutation = useSwitchAgentPolicy(options.rootAgentInstanceId)
  const interrupt = useInterruptAgent(options.rootAgentInstanceId, options.activeAgentInstanceId)
  return {
    ...config,
    ...desktopLayout,
    ...workspace,
    ...taskCompletion,
    ...send,
    ...interrupt,
    recallQueuedMessageMutation,
    switchPolicyMutation,
  }
}
