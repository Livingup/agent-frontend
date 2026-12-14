import { X } from "lucide-react"

import { AgentStatusBadge } from "@/features/chat/components/AgentStatusBadge"
import { LacpInstanceRegistrationToggle } from "@/features/chat/components/LacpInstanceRegistrationToggle"
import { RuntimePolicySwitcher } from "@/features/chat/components/RuntimePolicySwitcher"
import { TokenMeterContainer } from "@/features/chat/components/TokenMeterContainer"
import type { ChatViewProps } from "@/features/chat/components/chatViewTypes"
import { effectiveAgentPanelStatus, isReleasedChildAgentPanel, parentAgentInstanceIdOf } from "@/features/chat/model/agentPanelRules"
import type { AgentDefinition } from "@/features/studio/studioApi"

export function ChatAgentHeader({
  controller,
  activeSceneId,
  agentInstance,
  sceneAgentInstances,
  rootAgentInstanceId,
  parentChildRelations,
  onSelectAgentInstance,
  onCloseAgentInstancePanel,
  isMobileLayout,
}: ChatViewProps & { isMobileLayout: boolean }) {
  if (!activeSceneId || !agentInstance) return null
  const { availableAgents, availablePolicies, refetchChatConfigOptions, switchPolicyMutation } = controller
  return (
    <header className={[
      "flex shrink-0 items-stretch border-b border-app-border/80 bg-app-surface/45 backdrop-blur",
      isMobileLayout ? "mobile-horizontal-scrollbar-hidden min-h-12 gap-1 overflow-x-auto px-2 py-1" : "min-h-11 px-4 py-1",
    ].join(" ")}>
      <div
        role="tablist"
        aria-label="当前场景 Agent 实例"
        className={isMobileLayout ? "mobile-horizontal-scrollbar-hidden flex min-w-0 flex-1 items-stretch gap-3 overflow-x-auto" : "flex min-w-0 flex-1 items-stretch gap-6 overflow-x-auto"}
      >
        {(sceneAgentInstances.length > 0 ? sceneAgentInstances : [agentInstance]).map((candidate) => {
          const isSelected = candidate.instance_id === agentInstance.instance_id
          const displayName = agentDefinitionDisplayName(availableAgents, candidate.agent_definition_id)
          const isRootAgent = candidate.instance_id === rootAgentInstanceId
          const candidateStatus = effectiveAgentPanelStatus(candidate, rootAgentInstanceId, parentChildRelations)
          const isReleasedChildAgent = isReleasedChildAgentPanel(candidate, rootAgentInstanceId, parentChildRelations)
          const parentInstanceId = parentAgentInstanceIdOf(parentChildRelations, candidate.instance_id, rootAgentInstanceId)
          const title = [
            displayName,
            `定义 ${candidate.agent_definition_id}`,
            `实例 ${shortInstanceId(candidate.instance_id)} (${candidate.instance_id})`,
            isRootAgent ? "根 Agent" : parentInstanceId ? `父 Agent ${shortInstanceId(parentInstanceId)} (${parentInstanceId})` : "子 Agent",
            `状态 ${candidateStatus}`,
          ].join("\n")
          if (!isSelected) {
            return (
              <div
                key={candidate.instance_id}
                role="tab"
                aria-selected="false"
                title={title}
                className={isMobileLayout
                  ? "inline-flex h-10 max-w-40 shrink-0 items-center gap-1 px-1.5 text-sm font-medium text-app-muted transition hover:text-app-primary"
                  : "inline-flex h-9 max-w-44 shrink-0 items-center gap-1 px-1 text-sm font-medium text-app-muted transition hover:text-app-primary"
                }
              >
                <button
                  type="button"
                  onClick={() => onSelectAgentInstance(activeSceneId, candidate.instance_id)}
                  className="min-w-0 truncate rounded-sm px-0.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-app-accent/30"
                >
                  {displayName}
                </button>
                <AgentStatusBadge status={candidateStatus} hasInstance />
                {isReleasedChildAgent ? (
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation()
                      onCloseAgentInstancePanel(activeSceneId, candidate.instance_id)
                    }}
                    className="inline-flex size-5 shrink-0 items-center justify-center rounded text-app-subtle hover:bg-app-surface-hover hover:text-app-primary"
                    title="关闭已释放的子 Agent 面板"
                    aria-label="关闭已释放的子 Agent 面板"
                  >
                    <X size={12} />
                  </button>
                ) : null}
              </div>
            )
          }
          return (
            <div
              key={candidate.instance_id}
              role="tab"
              aria-selected="true"
              title={title}
              className={[
                "inline-flex max-w-full shrink-0 items-center gap-2 text-xs",
                isMobileLayout ? "h-10 pr-2" : "h-9 pr-2",
                // 已释放子 Agent 的注册/用量/模型控件已被关闭按钮替代，宽度必须随内容收紧，
                // 否则 min-width 会在关闭按钮右侧留下大片空白；未释放标签保留原最小宽度维持导航节奏。
                isReleasedChildAgent ? null : isMobileLayout ? "min-w-[13rem]" : "min-w-[18rem]",
              ]
                .filter(Boolean)
                .join(" ")}
            >
              <button
                type="button"
                onClick={() => onSelectAgentInstance(activeSceneId, candidate.instance_id)}
                className="relative ml-1.5 flex min-w-0 items-center gap-1.5 rounded-sm text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-app-accent/30"
              >
                <svg aria-hidden="true" viewBox="0 0 8 8" className="absolute -left-1.5 -top-1.5 size-2 overflow-visible text-app-accent">
                  <path d="M7 1 A6 6 0 0 0 1 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                </svg>
                <span className="min-w-0 truncate text-sm font-semibold text-app-primary">{displayName}</span>
                <span className="shrink-0 text-[11px] font-medium text-app-accent">{isRootAgent ? "root" : "child"}</span>
              </button>
              <AgentStatusBadge status={candidateStatus} hasInstance />
              {isReleasedChildAgent ? (
                <button
                  type="button"
                  onClick={() => onCloseAgentInstancePanel(activeSceneId, candidate.instance_id)}
                  className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-app-subtle transition hover:bg-app-surface-hover hover:text-app-primary"
                  title="关闭已释放的子 Agent 面板"
                  aria-label="关闭已释放的子 Agent 面板"
                >
                  <X size={13} />
                </button>
              ) : (
                <>
                  <LacpInstanceRegistrationToggle instanceId={candidate.instance_id} />
                  <TokenMeterContainer sceneId={activeSceneId} agentInstanceId={candidate.instance_id} />
                  <RuntimePolicySwitcher
                    agent={availableAgents.find((agent) => agent.agent_id === candidate.agent_definition_id) ?? null}
                    instance={candidate}
                    policies={availablePolicies}
                    isSwitching={switchPolicyMutation.isSwitchingFor(activeSceneId, candidate.instance_id)}
                    error={switchPolicyMutation.getErrorFor(activeSceneId, candidate.instance_id)}
                    onBeforeOpen={refetchChatConfigOptions}
                    onSwitch={(policyGroupId) => {
                      switchPolicyMutation.mutate({
                        sceneId: activeSceneId,
                        instanceId: candidate.instance_id,
                        llmPolicyGroupId: policyGroupId,
                      })
                    }}
                  />
                </>
              )}
            </div>
          )
        })}
      </div>
    </header>
  )
}

function agentDefinitionDisplayName(definitions: AgentDefinition[], agentDefinitionId: string): string {
  const definition = definitions.find((agent) => agent.agent_id === agentDefinitionId)
  return definition?.name?.trim() || agentDefinitionId
}

function shortInstanceId(instanceId: string): string {
  return instanceId.length > 8 ? instanceId.slice(0, 8) : instanceId
}
