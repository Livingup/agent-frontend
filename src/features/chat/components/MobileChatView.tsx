import type { Dispatch, SetStateAction } from "react"

import { AgentInteractionSoundToggle } from "@/features/chat/components/AgentInteractionSoundToggle"
import { ChatAgentComposer } from "@/features/chat/components/ChatAgentComposer"
import { ChatAgentHeader } from "@/features/chat/components/ChatAgentHeader"
import { ChatWorkspacePanel } from "@/features/chat/components/ChatWorkspacePanel"
import { CommunicationStatusOverlay } from "@/features/chat/components/CommunicationStatusOverlay"
import { ConversationPane } from "@/features/chat/components/ConversationPane"
import { TimelinePane } from "@/features/chat/components/TimelinePane"
import { LacpStatusOverlay } from "@/features/chat/components/LacpStatusOverlay"
import { TerminalPanelContainer } from "@/features/chat/components/TerminalPanelContainer"
import type { ChatViewProps, MobileChatPanel } from "@/features/chat/components/chatViewTypes"
import { isReleasedChildAgentPanel } from "@/features/chat/model/agentPanelRules"

type MobileChatViewProps = ChatViewProps & {
  mobilePanel: MobileChatPanel
  setMobilePanel: Dispatch<SetStateAction<MobileChatPanel>>
  mobileSendDiagnostic: string | null
}

export function MobileChatView(props: MobileChatViewProps) {
  const {
    controller,
    fallback,
    activeSceneId,
    agentInstance,
    rootAgentInstanceId,
    parentChildRelations,
    sceneTaskId,
    activeCommunicationView,
    currentWorkspacePath,
    onRecallQueuedUserMessage,
    onCopyWorkspacePathsToComposer,
    onSubmitUserMessage,
    onRetryActiveCommunication,
    mobilePanel,
    setMobilePanel,
    mobileSendDiagnostic,
  } = props
  const { terminalPanelSceneId, workspace } = controller
  return (
    <div
      ref={controller.workspaceSplitContainerRef}
      className="grid h-full min-h-0 min-w-0 bg-app-bg"
      style={{ gridTemplateColumns: controller.gridTemplateColumns }}
    >
      <section className="flex min-h-0 min-w-0 flex-col bg-app-bg text-app-primary">
        <ChatAgentHeader {...props} isMobileLayout />
        <div className="relative flex min-h-0 flex-1 flex-col bg-app-surface">
          {fallback ?? (activeSceneId && agentInstance ? (
            <div className="relative flex h-full min-h-0 flex-col">
              <div className="mobile-horizontal-scrollbar-hidden flex shrink-0 gap-4 overflow-x-auto border-b border-app-border/80 bg-app-surface px-4 py-2 text-sm">
                <button
                  type="button"
                  onClick={() => setMobilePanel("chat")}
                  className={mobileTabClassName(mobilePanel === "chat")}
                >
                  聊天
                </button>
                {workspace ? (
                  <button
                    type="button"
                    onClick={() => setMobilePanel("workspace")}
                    className={mobileTabClassName(mobilePanel === "workspace")}
                  >
                    工作区
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setMobilePanel("monitor")}
                  className={mobileTabClassName(mobilePanel === "monitor")}
                >
                  执行
                </button>
                {terminalPanelSceneId ? (
                  <button
                    type="button"
                    onClick={() => setMobilePanel("terminal")}
                    className={mobileTabClassName(mobilePanel === "terminal")}
                  >
                    终端
                  </button>
                ) : null}
              </div>
              {mobileSendDiagnostic ? (
                <div className="shrink-0 border-b border-app-warning-border bg-app-warning-surface px-3 py-2 text-xs text-app-warning" role="status">
                  {mobileSendDiagnostic}
                </div>
              ) : null}
              <div className="min-h-0 flex-1 overflow-hidden">
                {mobilePanel === "chat" ? (
                  <div className="relative flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-app-surface">
                    <div className="pointer-events-none absolute left-3 top-4 z-20 flex flex-col gap-3" aria-label="聊天状态控制">
                      <CommunicationStatusOverlay
                        view={activeCommunicationView}
                        onRetry={onRetryActiveCommunication}
                        presentation="rail"
                      />
                      <LacpStatusOverlay status={controller.lacpStatusQuery.data} presentation="rail" />
                      <AgentInteractionSoundToggle agentInstanceId={agentInstance.instance_id} presentation="rail" />
                    </div>
                    <ConversationPane
                      sceneId={activeSceneId}
                      agentInstanceId={agentInstance.instance_id}
                      onSubmitUserMessage={onSubmitUserMessage}
                      onRecallQueuedUserMessage={onRecallQueuedUserMessage}
                      submitDisabled={controller.isActiveAgentSendPending || isReleasedChildAgentPanel(agentInstance, rootAgentInstanceId, parentChildRelations)}
                      presentation="mobile"
                    />
                  </div>
                ) : mobilePanel === "workspace" && workspace ? (
                  <div className="h-full min-h-0 overflow-hidden rounded-2xl border border-app-border/80 bg-app-surface shadow-card">
                    <ChatWorkspacePanel
                      controller={controller}
                      onCopyPaths={(paths) => {
                        onCopyWorkspacePathsToComposer(paths)
                        setMobilePanel("chat")
                      }}
                    />
                  </div>
                ) : mobilePanel === "monitor" ? (
                  <div className="h-full min-h-0 overflow-hidden rounded-2xl border border-app-border/80 bg-app-bg shadow-card">
                    <TimelinePane
                      sceneId={activeSceneId}
                      taskId={sceneTaskId}
                      agentInstanceId={agentInstance.instance_id}
                      agentDefinitionId={agentInstance.agent_definition_id}
                      hasTerminalPanel={false}
                      presentation="full"
                    />
                  </div>
                ) : mobilePanel === "terminal" && terminalPanelSceneId ? (
                  <div className="h-full min-h-0 overflow-hidden rounded-2xl border border-app-border/80 bg-app-bg shadow-card">
                    <TerminalPanelContainer sceneId={terminalPanelSceneId} workspacePath={currentWorkspacePath} agentInstanceId={agentInstance.instance_id} />
                  </div>
                ) : null}
              </div>
              {mobilePanel === "chat" ? <ChatAgentComposer {...props} presentation="mobile" /> : null}
            </div>
          ) : null)}
        </div>
      </section>
    </div>
  )
}

function mobileTabClassName(isActive: boolean): string {
  return [
    "inline-flex h-9 shrink-0 items-center rounded-lg px-4 font-semibold transition",
    isActive ? "bg-app-accent text-white shadow-sm" : "text-app-secondary hover:bg-app-surface-hover hover:text-app-primary",
  ].join(" ")
}
