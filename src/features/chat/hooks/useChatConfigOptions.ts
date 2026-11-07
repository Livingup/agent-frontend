import { useQuery } from "@tanstack/react-query"
import { useCallback, useMemo } from "react"

import { getLacpClientStatus } from "@/features/chat/api/agentRuntimeApi"
import { lacpStatusRefetchInterval } from "@/features/chat/model/lacpPolling"
import { listLlmExecutionPolicies } from "@/features/settings/settingsApi"
import { listAgents } from "@/features/studio/studioApi"

export function useChatConfigOptions() {
  const agentsQuery = useQuery({ queryKey: ["chat", "agents"], queryFn: listAgents })
  const policiesQuery = useQuery({ queryKey: ["chat", "llm-execution-policies"], queryFn: listLlmExecutionPolicies })
  const { refetch: refetchAgents } = agentsQuery
  const { refetch: refetchPolicies } = policiesQuery
  const availableAgents = useMemo(
    () => (agentsQuery.data ?? []).filter((agent) => !agent.disabled && !agent.builtin_background_agent),
    [agentsQuery.data],
  )
  const availablePolicies = useMemo(
    () => (policiesQuery.data ?? []).filter((policy) => policy.enabled && (policy.candidates ?? []).some((candidate) => candidate.enabled)),
    [policiesQuery.data],
  )
  const refetchChatConfigOptions = useCallback(() => {
    void refetchAgents()
    void refetchPolicies()
  }, [refetchAgents, refetchPolicies])
  const lacpStatusQuery = useQuery({
    queryKey: ["chat", "lacp-status"],
    queryFn: getLacpClientStatus,
    refetchInterval: (query) => lacpStatusRefetchInterval(query.state.data),
    refetchIntervalInBackground: false,
  })
  return { availableAgents, availablePolicies, lacpStatusQuery, refetchChatConfigOptions }
}
