import {
  decrementPendingOperationCount,
  incrementPendingOperationCount,
  type PendingOperationCounts,
} from "@/features/chat/model/pendingOperationCounts"

export function policySwitchTargetKey(sceneId: string, instanceId: string): string {
  return `${sceneId}\0${instanceId}`
}

export function createAgentPolicySwitchState(): PendingOperationCounts {
  return {}
}

export function beginPolicySwitch(
  counts: PendingOperationCounts,
  sceneId: string,
  instanceId: string,
): PendingOperationCounts {
  return incrementPendingOperationCount(counts, policySwitchTargetKey(sceneId, instanceId))
}

export function finishPolicySwitch(
  counts: PendingOperationCounts,
  sceneId: string,
  instanceId: string,
): PendingOperationCounts {
  return decrementPendingOperationCount(counts, policySwitchTargetKey(sceneId, instanceId))
}

export function isPolicySwitchPending(
  counts: PendingOperationCounts,
  sceneId: string,
  instanceId: string,
): boolean {
  return (counts[policySwitchTargetKey(sceneId, instanceId)] ?? 0) > 0
}
