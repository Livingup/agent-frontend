import { Profiler, useCallback, type ReactNode } from "react"

import { performanceMonitor, type PerformanceContext } from "@/shared/performance/performanceMonitor"

export function PerformanceProfiler({
  id,
  context,
  children,
}: {
  id: string
  context?: PerformanceContext
  children: ReactNode
}) {
  const handleRender = useCallback((
    profilerId: string,
    phase: "mount" | "update" | "nested-update",
    actualDuration: number,
    baseDuration: number,
    _startTime: number,
    _commitTime: number,
  ) => {
    const renderContext = { profiler_id: profilerId, phase }
    performanceMonitor.observe("render", "react.commit.actual_duration", actualDuration, renderContext)
    performanceMonitor.observe("render", "react.commit.base_duration", baseDuration, renderContext)
    performanceMonitor.increment("react.commits", renderContext, 1, "render")
    if (actualDuration >= 50) {
      performanceMonitor.alert("slow_react_commit", { ...context, ...renderContext }, actualDuration)
    }
  }, [context])

  return <Profiler id={id} onRender={handleRender}>{children}</Profiler>
}
