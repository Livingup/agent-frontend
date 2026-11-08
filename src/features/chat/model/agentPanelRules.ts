/** 最小结构类型：规则层不依赖 API DTO、React 或请求客户端。 */
export type AgentPanelInstance = {
  instance_id: string
  status: string
}

export type AgentPanelRelation = {
  parent_instance_id: string
  child_instance_id: string
  released: boolean
}

export function parentAgentInstanceIdOf(
  relations: readonly AgentPanelRelation[],
  childInstanceId: string,
  rootAgentInstanceId: string | null,
): string | null {
  if (childInstanceId === rootAgentInstanceId) return null
  const relation = relations.find((candidate) => candidate.child_instance_id === childInstanceId)
  return relation?.parent_instance_id ?? null
}

export function isReleasedAgentStatus(status: string): boolean {
  return status === "released" || status === "completed" || status === "failed" || status === "cancelled"
}

export function effectiveAgentPanelStatus(
  instance: AgentPanelInstance | null,
  rootAgentInstanceId: string | null,
  relations: readonly AgentPanelRelation[] = [],
  isExecuting = false,
): string {
  const status = instance?.status ?? "created"
  if (isExecuting && !isReleasedAgentStatus(status)) {
    return "running"
  }
  if (!instance || instance.instance_id === rootAgentInstanceId) return status
  if (isReleasedChildRelation(relations, instance.instance_id)) {
    return isReleasedAgentStatus(status) ? status : "released"
  }
  return status
}

export function isReleasedChildAgentPanel(
  instance: AgentPanelInstance | null,
  rootAgentInstanceId: string | null,
  relations: readonly AgentPanelRelation[] = [],
): boolean {
  if (!instance || instance.instance_id === rootAgentInstanceId) return false
  return isReleasedChildRelation(relations, instance.instance_id)
    || isReleasedAgentStatus(effectiveAgentPanelStatus(instance, rootAgentInstanceId, relations))
}

function isReleasedChildRelation(
  relations: readonly AgentPanelRelation[],
  childInstanceId: string | null | undefined,
): boolean {
  if (!childInstanceId) return false
  return relations.some((relation) => relation.child_instance_id === childInstanceId && relation.released)
}
