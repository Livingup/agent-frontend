import { useQuery } from "@tanstack/react-query"
import { classifyFocusContextError, fetchFocusSnapshot, focusContextKeys, shouldRetryFocusContextQuery } from "@/features/chat/api/focusContextApi"

export function useFocusContextQuery(taskId?: string | null, agentInstanceId?: string | null) {
  const query = useQuery({
    queryKey: focusContextKeys.detail(taskId, agentInstanceId),
    queryFn: () => fetchFocusSnapshot(taskId!, agentInstanceId!),
    enabled: Boolean(taskId?.trim() && agentInstanceId),
    staleTime: 5000,
    refetchOnMount: true,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: shouldRetryFocusContextQuery,
  })
  return { ...query, errorKind: query.error ? classifyFocusContextError(query.error) : null }
}
