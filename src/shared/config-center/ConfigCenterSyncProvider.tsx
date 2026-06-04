import { useQueryClient } from "@tanstack/react-query"
import { useEffect, type ReactNode } from "react"

import { HttpError } from "@/shared/api/httpClient"
import { listConfigCenterChanges } from "@/shared/config-center/configCenterApi"

const DEFAULT_CONFIG_CENTER_POLL_INTERVAL_MS = 5_000

type ConfigCenterSyncProviderProps = {
  children: ReactNode
}

export function ConfigCenterSyncProvider({ children }: ConfigCenterSyncProviderProps) {
  const queryClient = useQueryClient()

  useEffect(() => {
    let disposed = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let lastSeenRevision = 0

    const scheduleNext = (delayMs: number) => {
      if (disposed) return
      if (timer !== null) clearTimeout(timer)
      timer = setTimeout(() => {
        void poll()
      }, Math.max(delayMs, 1_000))
    }

    const poll = async () => {
      try {
        const previousRevision = lastSeenRevision
        const changes = await listConfigCenterChanges(lastSeenRevision)
        if (disposed) return

        lastSeenRevision = Math.max(lastSeenRevision, changes.current_revision)
        if (previousRevision > 0 && changes.changes.length > 0) {
          void queryClient.invalidateQueries()
        }

        const intervalSeconds = Number.isFinite(changes.poll_interval_seconds)
          ? changes.poll_interval_seconds
          : DEFAULT_CONFIG_CENTER_POLL_INTERVAL_MS / 1000
        scheduleNext(intervalSeconds * 1000)
      } catch (error) {
        if (!disposed && !(error instanceof HttpError && error.status === 503)) {
          console.debug("[config-center] polling failed", error)
        }
        scheduleNext(DEFAULT_CONFIG_CENTER_POLL_INTERVAL_MS)
      }
    }

    void poll()

    return () => {
      disposed = true
      if (timer !== null) clearTimeout(timer)
    }
  }, [queryClient])

  return <>{children}</>
}
