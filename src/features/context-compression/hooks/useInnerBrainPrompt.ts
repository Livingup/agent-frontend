import { useQuery } from "@tanstack/react-query"
import { contextCompressionKeys, getInnerBrainPrompt } from "../api/contextCompressionApi"

export function useInnerBrainPrompt() {
  return useQuery({
    queryKey: contextCompressionKeys.innerBrainPrompt,
    queryFn: ({ signal }) => getInnerBrainPrompt(signal),
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
  })
}
