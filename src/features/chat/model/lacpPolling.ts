export const LACP_STATUS_CONNECTED_POLL_MS = 30_000
export const LACP_STATUS_RECOVERING_POLL_MS = 5_000
export const LACP_REGISTRATION_TRANSITION_POLL_MS = 2_000

type LacpStatusPollingSnapshot = {
  enabled?: boolean
  connected?: boolean
}

type LacpRegistrationPollingSnapshot = {
  status?: string
}

/** Disabled LACP needs no steady-state polling; mutations/window focus still invalidate it. */
export function lacpStatusRefetchInterval(snapshot: LacpStatusPollingSnapshot | undefined): number | false {
  if (!snapshot) return LACP_STATUS_RECOVERING_POLL_MS
  if (!snapshot.enabled) return false
  return snapshot.connected ? LACP_STATUS_CONNECTED_POLL_MS : LACP_STATUS_RECOVERING_POLL_MS
}

/** Only registration transitions need polling; registered/disabled/failed are stable locally. */
export function lacpRegistrationRefetchInterval(
  snapshot: LacpRegistrationPollingSnapshot | undefined,
): number | false {
  if (!snapshot) return LACP_STATUS_RECOVERING_POLL_MS
  return snapshot.status === "registering" || snapshot.status === "unregistering"
    ? LACP_REGISTRATION_TRANSITION_POLL_MS
    : false
}
