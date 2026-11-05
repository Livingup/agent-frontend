import { AgentInteractionSoundToggle } from "@/features/chat/components/AgentInteractionSoundToggle"
import { ChatAgentComposer } from "@/features/chat/components/ChatAgentComposer"
import { ChatAgentHeader } from "@/features/chat/components/ChatAgentHeader"
import { ChatWorkspacePanel } from "@/features/chat/components/ChatWorkspacePanel"
import { CommunicationStatusOverlay } from "@/features/chat/components/CommunicationStatusOverlay"
import { ConversationPane } from "@/features/chat/components/ConversationPane"
import { LacpStatusOverlay } from "@/features/chat/components/LacpStatusOverlay"
import { TerminalPanelContainer } from "@/features/chat/components/TerminalPanelContainer"
import { TimelinePane } from "@/features/chat/components/TimelinePane"
import type { ChatViewProps } from "@/features/chat/components/chatViewTypes"
import { isReleasedChildAgentPanel } from "@/features/chat/model/agentPanelRules"
import {
  DEFAULT_TERMINAL_PANEL_WIDTH_PX,
  DEFAULT_WORKSPACE_PANEL_WIDTH_PX,
  MAX_TERMINAL_PANEL_WIDTH_PX,
  MAX_WORKSPACE_PANEL_WIDTH_PX,
  MIN_TERMINAL_PANEL_WIDTH_PX,
  MIN_WORKSPACE_PANEL_WIDTH_PX,
} from "@/features/chat/runtime/runtimeConfig"

export function DesktopChatView(props: ChatViewProps) {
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
    onSubmitUserMessage,
    onRetryActiveCommunication,
  } = props
  const {
    showTerminalPanel,
    showWorkspacePanel,
    terminalPanelSceneId,
    terminalPanelWidth,
    workspacePanelWidth,
  } = controller
  return (
    <div
      ref={controller.workspaceSplitContainerRef}
      className="grid h-full min-h-0 min-w-0 bg-app-bg"
      style={{ gridTemplateColumns: controller.gridTemplateColumns }}
    >
      {showWorkspacePanel ? (
        <>
          <ChatWorkspacePanel controller={controller} allowSystemOpen />
          <div
            role="separator"
            aria-label="调整文件树和主工作区宽度"
            aria-orientation="vertical"
            aria-valuemin={MIN_WORKSPACE_PANEL_WIDTH_PX}
            aria-valuemax={MAX_WORKSPACE_PANEL_WIDTH_PX}
            aria-valuenow={Math.round(workspacePanelWidth)}
            tabIndex={0}
            title="拖动调整文件树和主工作区宽度，双击恢复默认宽度"
            onDoubleClick={() => controller.setWorkspacePanelWidth(DEFAULT_WORKSPACE_PANEL_WIDTH_PX)}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(event.key)) return
              event.preventDefault()
              if (event.key === "ArrowLeft") controller.setWorkspacePanelWidth((value) => controller.clampWorkspacePanelWidth(value - 16))
              if (event.key === "ArrowRight") controller.setWorkspacePanelWidth((value) => controller.clampWorkspacePanelWidth(value + 16))
              if (event.key === "Home") controller.setWorkspacePanelWidth(controller.clampWorkspacePanelWidth(MIN_WORKSPACE_PANEL_WIDTH_PX))
              if (event.key === "End") controller.setWorkspacePanelWidth(controller.clampWorkspacePanelWidth(MAX_WORKSPACE_PANEL_WIDTH_PX))
              if (event.key === "Enter") controller.setWorkspacePanelWidth(controller.clampWorkspacePanelWidth(DEFAULT_WORKSPACE_PANEL_WIDTH_PX))
            }}
            onPointerDown={controller.handleWorkspaceSplitDragStart}
            className="group relative z-20 flex w-2 cursor-col-resize items-stretch justify-center bg-app-border/70 transition-colors hover:bg-app-border-strong/80 focus:outline-none focus:ring-2 focus:ring-app-accent-muted/35"
          >
            <div className="my-2 w-px rounded-full bg-app-border-strong/45 transition-colors group-hover:bg-app-muted/70" />
          </div>
        </>
      ) : null}

      <section className="flex min-h-0 min-w-0 flex-col border-r border-app-border/80 bg-app-bg text-app-primary">
        <ChatAgentHeader {...props} isMobileLayout={false} />
        <div className="relative flex min-h-0 flex-1 flex-col px-4 py-3">
          {fallback ?? (activeSceneId && agentInstance ? (
            <>
              <CommunicationStatusOverlay view={activeCommunicationView} onRetry={onRetryActiveCommunication} />
              <LacpStatusOverlay status={controller.lacpStatusQuery.data} />
              <AgentInteractionSoundToggle agentInstanceId={agentInstance.instance_id} />
              <div className="flex min-h-0 flex-1 overflow-hidden gap-3">
                <ConversationPane
                  sceneId={activeSceneId}
                  agentInstanceId={agentInstance.instance_id}
                  onSubmitUserMessage={onSubmitUserMessage}
                  onRecallQueuedUserMessage={onRecallQueuedUserMessage}
                  submitDisabled={controller.isActiveAgentSendPending || isReleasedChildAgentPanel(agentInstance, rootAgentInstanceId, parentChildRelations)}
                />
                <TimelinePane
                  sceneId={activeSceneId}
                  taskId={sceneTaskId}
                  agentInstanceId={agentInstance.instance_id}
                  agentDefinitionId={agentInstance.agent_definition_id}
                  hasTerminalPanel={false}
                />
              </div>
              <ChatAgentComposer {...props} presentation="desktop" />
            </>
          ) : null)}
        </div>
      </section>

      {showTerminalPanel && terminalPanelSceneId ? (
        <>
          <div
            role="separator"
            aria-label="调整对话区和右侧终端宽度"
            aria-orientation="vertical"
            aria-valuemin={MIN_TERMINAL_PANEL_WIDTH_PX}
            aria-valuemax={MAX_TERMINAL_PANEL_WIDTH_PX}
            aria-valuenow={Math.round(terminalPanelWidth)}
            tabIndex={0}
            title="拖动调整对话区和右侧终端宽度，双击恢复默认宽度"
            onDoubleClick={() => controller.setTerminalPanelWidth(controller.clampTerminalPanelWidth(DEFAULT_TERMINAL_PANEL_WIDTH_PX))}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(event.key)) return
              event.preventDefault()
              if (event.key === "ArrowLeft") controller.setTerminalPanelWidth((value) => controller.clampTerminalPanelWidth(value + 16))
              if (event.key === "ArrowRight") controller.setTerminalPanelWidth((value) => controller.clampTerminalPanelWidth(value - 16))
              if (event.key === "Home") controller.setTerminalPanelWidth(controller.clampTerminalPanelWidth(MAX_TERMINAL_PANEL_WIDTH_PX))
              if (event.key === "End") controller.setTerminalPanelWidth(controller.clampTerminalPanelWidth(MIN_TERMINAL_PANEL_WIDTH_PX))
              if (event.key === "Enter") controller.setTerminalPanelWidth(controller.clampTerminalPanelWidth(DEFAULT_TERMINAL_PANEL_WIDTH_PX))
            }}
            onPointerDown={controller.handleTerminalSplitDragStart}
            className="group relative z-10 flex w-2 cursor-col-resize items-stretch justify-center bg-app-border/70 transition-colors hover:bg-app-border-strong/80 focus:outline-none focus:ring-2 focus:ring-app-accent-muted/35"
          >
            <div className="my-2 w-px rounded-full bg-app-border-strong/45 transition-colors group-hover:bg-app-muted/70" />
          </div>
          <div className="flex min-h-0 min-w-0 flex-col border-l border-app-border/80 bg-app-bg">
            <TerminalPanelContainer sceneId={terminalPanelSceneId} workspacePath={currentWorkspacePath} agentInstanceId={agentInstance?.instance_id ?? null} />
          </div>
        </>
      ) : null}
    </div>
  )
}
