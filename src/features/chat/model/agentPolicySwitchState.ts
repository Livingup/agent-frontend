import {
  decrementPendingOperationCount,
  incrementPendingOperationCount,
  type PendingOperationCounts,
} from "@/features/chat/model/pendingOperationCounts"

export const MAX_POLICY_SWITCH_ERROR_ENTRIES = 64

export type AgentPolicySwitchState = {
  pendingCounts: PendingOperationCounts
  errorsByKey: Record<string, string>
  latestSeqByKey: Record<string, number>
}

export function policySwitchTargetKey(sceneId: string, instanceId: string): string {
  return `${sceneId}\0${instanceId}`
}

export function createAgentPolicySwitchState(): AgentPolicySwitchState {
  return {
    pendingCounts: {},
    errorsByKey: {},
    latestSeqByKey: {},
  }
}

export function beginPolicySwitch(
  state: AgentPolicySwitchState,
  sceneId: string,
  instanceId: string,
  requestSeq: number,
): AgentPolicySwitchState {
  const key = policySwitchTargetKey(sceneId, instanceId)
  const nextErrorsByKey = omitKey(state.errorsByKey, key)
  return {
    pendingCounts: incrementPendingOperationCount(state.pendingCounts, key),
    errorsByKey: nextErrorsByKey,
    latestSeqByKey: { ...state.latestSeqByKey, [key]: requestSeq },
  }
}

export function completePolicySwitchSuccess(
  state: AgentPolicySwitchState,
  sceneId: string,
  instanceId: string,
  requestSeq?: number,
): AgentPolicySwitchState {
  const key = policySwitchTargetKey(sceneId, instanceId)
  const nextPendingCounts = decrementPendingOperationCount(state.pendingCounts, key)
  const shouldClearError = requestSeq === undefined || state.latestSeqByKey[key] === requestSeq
  const nextErrorsByKey = shouldClearError ? omitKey(state.errorsByKey, key) : state.errorsByKey
  const nextLatestSeqByKey = nextPendingCounts[key] === undefined
    ? omitKey(state.latestSeqByKey, key)
    : state.latestSeqByKey
  return {
    pendingCounts: nextPendingCounts,
    errorsByKey: nextErrorsByKey,
    latestSeqByKey: nextLatestSeqByKey,
  }
}

export function completePolicySwitchFailure(
  state: AgentPolicySwitchState,
  sceneId: string,
  instanceId: string,
  requestSeq: number | undefined,
  errorMessage: string,
): AgentPolicySwitchState {
  const key = policySwitchTargetKey(sceneId, instanceId)
  const nextPendingCounts = decrementPendingOperationCount(state.pendingCounts, key)
  const latestSeq = state.latestSeqByKey[key]
  const shouldRecordError = requestSeq === undefined || latestSeq === undefined || latestSeq === requestSeq
  const nextErrorsByKey = shouldRecordError
    ? recordBoundedError(state.errorsByKey, key, errorMessage)
    : state.errorsByKey
  const nextLatestSeqByKey = nextPendingCounts[key] === undefined
    ? omitKey(state.latestSeqByKey, key)
    : state.latestSeqByKey
  return {
    pendingCounts: nextPendingCounts,
    errorsByKey: nextErrorsByKey,
    latestSeqByKey: nextLatestSeqByKey,
  }
}

export function isPolicySwitchPending(
  state: AgentPolicySwitchState,
  sceneId: string,
  instanceId: string,
): boolean {
  const key = policySwitchTargetKey(sceneId, instanceId)
  return (state.pendingCounts[key] ?? 0) > 0
}

export function getPolicySwitchError(
  state: AgentPolicySwitchState,
  sceneId: string,
  instanceId: string,
): string | null {
  const key = policySwitchTargetKey(sceneId, instanceId)
  return state.errorsByKey[key] ?? null
}

export function clearPolicySwitchError(
  state: AgentPolicySwitchState,
  sceneId: string,
  instanceId: string,
): AgentPolicySwitchState {
  const key = policySwitchTargetKey(sceneId, instanceId)
  if (!Object.hasOwn(state.errorsByKey, key)) return state
  return {
    ...state,
    errorsByKey: omitKey(state.errorsByKey, key),
  }
}

function omitKey<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!Object.hasOwn(record, key)) return record
  const next = { ...record }
  delete next[key]
  return next
}

function recordBoundedError(
  errorsByKey: Record<string, string>,
  key: string,
  errorMessage: string,
): Record<string, string> {
  const next = { ...errorsByKey }
  // Delete before re-inserting so updated keys move to the tail and oldest errors evict first.
  delete next[key]
  next[key] = errorMessage
  const keys = Object.keys(next)
  while (keys.length > MAX_POLICY_SWITCH_ERROR_ENTRIES) {
    const oldestKey = keys.shift()
    if (oldestKey !== undefined) delete next[oldestKey]
  }
  return next
}
