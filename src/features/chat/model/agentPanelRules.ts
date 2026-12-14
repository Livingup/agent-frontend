import { validStatus, type InstanceRow, type InstanceStatus, type Unavailable } from "./instanceStatus.rules"

export type AgentPanelInstance = InstanceRow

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

export function effectiveAgentPanelStatus(instance: AgentPanelInstance | null, fallback: Unavailable = "missing"): InstanceStatus | Unavailable {
  if (!instance) return fallback
  return validStatus(instance) ?? instance.unavailable ?? "unknown"
}

export function isReleasedChildAgentPanel(
  instance: AgentPanelInstance | null,
  rootAgentInstanceId: string | null,
  relations: readonly AgentPanelRelation[] = [],
): boolean {
  if (!instance || instance.instance_id === rootAgentInstanceId) return false
  return instance.unavailable === "missing" || isReleasedChildRelation(relations, instance.instance_id)
}

function isReleasedChildRelation(
  relations: readonly AgentPanelRelation[],
  childInstanceId: string | null | undefined,
): boolean {
  if (!childInstanceId) return false
  return relations.some((relation) => relation.child_instance_id === childInstanceId && relation.released)
}
