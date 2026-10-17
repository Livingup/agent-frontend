import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useReducer, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import {
  conversationHistoryKeys,
  fetchConversationHistoryPage,
  shouldRetryConversationHistoryQuery,
} from "@/features/chat/api/conversationHistoryApi"
import { chatAgentRuntimeScopeId } from "@/features/chat/model/chatAgentScope"
import {
  deriveConversationHistoryView,
  isConversationHistoryTokenCurrent,
  selectUnseenConversationHistoryMessages,
  type ConversationHistoryPage,
  type ConversationHistorySourceToken,
  type ConversationHistoryView,
  type HistoryKnowledge,
} from "@/features/chat/model/conversationHistory"
import { resolveAgentRuntimeState, useChatStore } from "@/features/chat/model/chatStore"
import { useConversationUiStore } from "@/features/chat/model/conversationUiStore"
import { chatEventCoordinator } from "@/features/chat/runtime/chatEventCoordinator"
import {
  CONVERSATION_HISTORY_PAGE_SIZE,
  CONVERSATION_HISTORY_RETRY_DELAY_MS,
  CONVERSATION_HISTORY_SCAN_YIELD_EVERY,
} from "@/features/chat/runtime/runtimeConfig"

type ScanState = {
  sourceKey: string
  cursor: number | null
  upperSortOrder: number | null
  scannedPageCount: number
  yielded: boolean
  knowledge: HistoryKnowledge
  probeError: unknown | null
}

type ScanAction =
  | { type: "reset"; state: ScanState }
  | { type: "available"; sourceKey: string; upperSortOrder: number | null }
  | { type: "advance"; sourceKey: string; cursor: number | null; upperSortOrder: number | null }
  | { type: "exhausted"; sourceKey: string }
  | { type: "error"; sourceKey: string; error: unknown }
  | { type: "resume"; sourceKey: string }

function scanReducer(state: ScanState, action: ScanAction): ScanState {
  if (action.type === "reset") return action.state
  if (action.sourceKey !== state.sourceKey) return state
  switch (action.type) {
    case "available":
      return { ...state, knowledge: "available", upperSortOrder: action.upperSortOrder, probeError: null }
    case "advance": {
      const scannedPageCount = state.scannedPageCount + 1
      return {
        ...state,
        cursor: action.cursor,
        upperSortOrder: action.upperSortOrder,
        knowledge: "unknown",
        probeError: null,
        scannedPageCount: scannedPageCount % CONVERSATION_HISTORY_SCAN_YIELD_EVERY,
        yielded: scannedPageCount >= CONVERSATION_HISTORY_SCAN_YIELD_EVERY,
      }
    }
    case "exhausted":
      return { ...state, knowledge: "exhausted", probeError: null }
    case "error":
      return { ...state, probeError: action.error }
    case "resume":
      return { ...state, yielded: false }
  }
}

function isDocumentVisible(): boolean {
  return typeof document === "undefined" || !document.hidden
}

// Re-read authoritative control-plane state at the point of every side effect.
// A render snapshot alone cannot reject a click/response arriving during a tab switch.
function readCurrentScope(token: ConversationHistorySourceToken) {
  const state = useChatStore.getState()
  const scene = state.scenes[token.sceneId]
  const scope = useConversationUiStore.getState().scopes[token.scopeId]
  if (
    state.activeSceneId !== token.sceneId ||
    !scene ||
    (scene.selectedAgentInstanceId ?? scene.rootAgentInstanceId) !== token.resolvedAgentId ||
    resolveAgentRuntimeState(scene, token.resolvedAgentId)?.hydrationState !== "ready" ||
    !scope || scope.sceneId !== token.sceneId || scope.agentInstanceId !== token.resolvedAgentId ||
    scope.historyOrigin.revision !== token.originRevision ||
    scope.historyOrigin.hydrationGeneration !== token.generation ||
    chatEventCoordinator.getHydrationGeneration(token.scopeId) !== token.generation ||
    chatEventCoordinator.isScopeHydrating(token.scopeId)
  ) return null
  return scope
}

export function useConversationHistory(params: {
  sceneId: string
  agentInstanceId: string | null | undefined
  onBeforeReveal?: () => void
}): {
  view: ConversationHistoryView
  knowledge: HistoryKnowledge
  revealPrevious: () => void
  retryHistory: () => void
  isCommitting: boolean
  retryPending: boolean
  probeError: unknown | null
} {
  const { sceneId, agentInstanceId, onBeforeReveal } = params
  const instanceId = useId()
  const queryClient = useQueryClient()
  const [selectionVersion, setSelectionVersion] = useState(0)
  const sessionId = `${instanceId}:${selectionVersion}`
  const rootAgentInstanceId = useChatStore((state) => state.scenes[sceneId]?.rootAgentInstanceId ?? null)
  const resolvedAgentId = agentInstanceId ?? rootAgentInstanceId ?? ""
  const scopeId = chatAgentRuntimeScopeId(sceneId, resolvedAgentId, rootAgentInstanceId)
  const isSelected = useChatStore((state) =>
    state.activeSceneId === sceneId &&
    (state.scenes[sceneId]?.selectedAgentInstanceId ?? state.scenes[sceneId]?.rootAgentInstanceId) === resolvedAgentId,
  )
  const hydrationState = useChatStore((state) =>
    resolveAgentRuntimeState(state.scenes[sceneId], resolvedAgentId)?.hydrationState,
  )
  const uiScope = useConversationUiStore((state) => state.scopes[scopeId])
  const hasHistoryScope = Boolean(uiScope)
  const origin = uiScope?.historyOrigin
  const originRevision = origin?.revision ?? 0
  const generation = chatEventCoordinator.getHydrationGeneration(scopeId)
  const sourceToken = useMemo<ConversationHistorySourceToken>(() => ({
    sceneId, resolvedAgentId, scopeId, originRevision, generation, sessionId,
  }), [generation, originRevision, resolvedAgentId, sceneId, scopeId, sessionId])
  const sourceKey = JSON.stringify(sourceToken)
  const sourceTokenRef = useRef<ConversationHistorySourceToken | null>(sourceToken)
  const renderedTokenRef = useRef(sourceToken)
  renderedTokenRef.current = sourceToken
  sourceTokenRef.current = sourceToken
  const mountedRef = useRef(false)
  const sessionKey = useMemo(() => conversationHistoryKeys.session(
    sceneId, resolvedAgentId, originRevision, sessionId,
  ), [originRevision, resolvedAgentId, sceneId, sessionId])
  const sessionKeyRef = useRef(sessionKey)
  sessionKeyRef.current = sessionKey

  useLayoutEffect(() => {
    mountedRef.current = true
    sourceTokenRef.current = renderedTokenRef.current
    // Invalidate synchronously, including A -> B -> A in one React batch.
    const unsubscribe = useChatStore.subscribe((state, previous) => {
      const selected = state.scenes[sceneId]?.selectedAgentInstanceId ?? state.scenes[sceneId]?.rootAgentInstanceId
      const oldSelected = previous.scenes[sceneId]?.selectedAgentInstanceId ?? previous.scenes[sceneId]?.rootAgentInstanceId
      if (state.activeSceneId === previous.activeSceneId && selected === oldSelected) return
      sourceTokenRef.current = null
      void queryClient.cancelQueries({ queryKey: sessionKeyRef.current })
      setSelectionVersion((value) => value + 1)
    })
    return () => {
      mountedRef.current = false
      sourceTokenRef.current = null
      unsubscribe()
    }
  }, [queryClient, sceneId])

  const isCurrent = useCallback((expected: ConversationHistorySourceToken) => Boolean(
    mountedRef.current && isDocumentVisible() && sourceTokenRef.current &&
    isConversationHistoryTokenCurrent(expected, sourceTokenRef.current) && readCurrentScope(expected),
  ), [])

  const initialScan: ScanState = {
    sourceKey,
    cursor: origin?.beforeSortOrder ?? null,
    upperSortOrder: origin?.upperSortOrder ?? null,
    scannedPageCount: 0,
    yielded: false,
    knowledge: origin?.knownEmpty ? "exhausted" : "unknown",
    probeError: null,
  }
  const [storedScan, dispatch] = useReducer(scanReducer, initialScan)
  // Reset during this component's render, before any effect/query can use the new
  // owner with the previous owner's cursor. React discards this render's effects.
  const scan = storedScan.sourceKey === sourceKey ? storedScan : initialScan
  if (storedScan.sourceKey !== sourceKey) dispatch({ type: "reset", state: initialScan })

  const scopeReady = Boolean(isSelected && hydrationState === "ready" && readCurrentScope(sourceToken))
  useEffect(() => {
    const state = useChatStore.getState()
    const scene = state.scenes[sceneId]
    if (!resolvedAgentId || state.activeSceneId !== sceneId ||
      (scene?.selectedAgentInstanceId ?? scene?.rootAgentInstanceId) !== resolvedAgentId ||
      !resolveAgentRuntimeState(scene, resolvedAgentId)) return
    useConversationUiStore.getState().ensureHistoryScope(
      scopeId, sceneId, resolvedAgentId, chatEventCoordinator.getHydrationGeneration(scopeId),
    )
  }, [generation, hasHistoryScope, hydrationState, isSelected, resolvedAgentId, sceneId, scopeId])

  const [documentVisible, setDocumentVisible] = useState(isDocumentVisible)
  useEffect(() => {
    if (typeof document === "undefined") return
    const onVisibilityChange = () => {
      const visible = isDocumentVisible()
      if (!visible) void queryClient.cancelQueries({ queryKey: sessionKeyRef.current })
      setDocumentVisible(visible)
    }
    document.addEventListener("visibilitychange", onVisibilityChange)
    return () => document.removeEventListener("visibilitychange", onVisibilityChange)
  }, [queryClient])

  useEffect(() => {
    if (!scan.yielded || !scopeReady || !documentVisible) return
    const timer = setTimeout(() => {
      if (isCurrent(sourceToken)) dispatch({ type: "resume", sourceKey })
    }, 0)
    return () => clearTimeout(timer)
  }, [documentVisible, isCurrent, scan.yielded, scopeReady, sourceKey, sourceToken])

  const [committingKey, setCommittingKey] = useState<string | null>(null)
  const commitLockRef = useRef<string | null>(null)
  const retryLockRef = useRef<string | null>(null)
  const [retryingKey, setRetryingKey] = useState<string | null>(null)
  const isCommitting = committingKey === sourceKey
  const queryPageKey = useMemo(() => conversationHistoryKeys.page(
    sceneId, resolvedAgentId, originRevision, sessionId, scan.cursor,
  ), [originRevision, resolvedAgentId, scan.cursor, sceneId, sessionId])
  const pageKey = JSON.stringify(queryPageKey)
  const query = useQuery<ConversationHistoryPage>({
    queryKey: queryPageKey,
    queryFn: ({ signal }) => {
      if (!isCurrent(sourceToken)) throw new DOMException("History source is inactive", "AbortError")
      return fetchConversationHistoryPage(sceneId, resolvedAgentId, scan.cursor, signal)
    },
    enabled: scopeReady && documentVisible && scan.knowledge === "unknown" &&
      !scan.yielded && !scan.probeError && !isCommitting,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    retry: shouldRetryConversationHistoryQuery,
    retryDelay: CONVERSATION_HISTORY_RETRY_DELAY_MS,
  })

  // Disabled candidate pages still have an observer. gcTime:0 reclaims only pages
  // after their observer has moved; removing a page in old-effect cleanup can
  // otherwise let the still-attached observer rebuild that stale cache entry.
  useEffect(() => () => {
    void queryClient.cancelQueries({ queryKey: sessionKey })
    queueMicrotask(() => {
      if (!mountedRef.current || JSON.stringify(sessionKeyRef.current) !== JSON.stringify(sessionKey)) {
        queryClient.removeQueries({ queryKey: sessionKey })
      }
    })
  }, [queryClient, sessionKey])

  const currentPage = query.isSuccess && query.data?.requestedBeforeSortOrder === scan.cursor
    ? query.data : null
  const effectiveUpper = scan.upperSortOrder ?? currentPage?.maxSortOrder ?? null
  // Evidence is derived from the latest work set, not cached in the scan reducer.
  const candidates = useMemo(() => currentPage
    ? selectUnseenConversationHistoryMessages(uiScope?.messages ?? [], currentPage.messages, effectiveUpper)
    : [], [currentPage, effectiveUpper, uiScope?.messages])
  const pageConsumedRef = useRef<string | null>(null)
  const advance = useCallback((page: ConversationHistoryPage, upperSortOrder: number | null) => {
    if (!isCurrent(sourceToken) || pageConsumedRef.current === pageKey) return
    pageConsumedRef.current = pageKey
    dispatch({ type: "advance", sourceKey, cursor: page.nextBeforeSortOrder, upperSortOrder })
  }, [isCurrent, pageKey, sourceKey, sourceToken])

  useEffect(() => {
    if (!scopeReady || isCommitting || query.isFetching || !isCurrent(sourceToken)) return
    if (query.isError) {
      if (query.error?.name !== "AbortError" && scan.probeError !== query.error) {
        dispatch({ type: "error", sourceKey, error: query.error })
      }
      return
    }
    if (!currentPage || pageConsumedRef.current === pageKey || scan.knowledge === "exhausted") return
    const currentScope = readCurrentScope(sourceToken)
    if (!currentScope) return
    const fresh = selectUnseenConversationHistoryMessages(currentScope.messages, currentPage.messages, effectiveUpper)
    if (currentPage.rawCount === 0) {
      dispatch({ type: "exhausted", sourceKey })
    } else if (fresh.length === 0) {
      advance(currentPage, effectiveUpper)
    } else if (currentScope.visibleMessages.length === 0) {
      if (useConversationUiStore.getState().prependMessages(
        scopeId, sceneId, resolvedAgentId, fresh, originRevision,
      )) advance(currentPage, effectiveUpper)
    } else if (scan.knowledge !== "available" || scan.probeError || scan.upperSortOrder !== effectiveUpper) {
      dispatch({ type: "available", sourceKey, upperSortOrder: effectiveUpper })
    }
  }, [
    advance, candidates, currentPage, documentVisible, effectiveUpper, isCommitting, isCurrent,
    originRevision, pageKey, query.error, query.isError, query.isFetching, resolvedAgentId,
    scan.knowledge, scan.probeError, scan.upperSortOrder, sceneId, scopeId, scopeReady, sourceKey, sourceToken,
  ])

  const revealPrevious = useCallback(() => {
    if (!isCurrent(sourceToken) || commitLockRef.current) return
    const currentScope = readCurrentScope(sourceToken)
    if (!currentScope || currentScope.visibleMessages.length === 0) return
    commitLockRef.current = sourceKey
    try {
      if (currentScope.hiddenConversationMessageCount > 0) {
        onBeforeReveal?.()
        if (!isCurrent(sourceToken)) return
        setCommittingKey(sourceKey)
        useConversationUiStore.getState().expandHistoryWindow(
          scopeId, CONVERSATION_HISTORY_PAGE_SIZE, originRevision,
        )
        return
      }
      if (scan.knowledge !== "available" || pageConsumedRef.current === pageKey) return
      const page = queryClient.getQueryData<ConversationHistoryPage>(queryPageKey)
      if (!page || page.requestedBeforeSortOrder !== scan.cursor) return
      const fresh = selectUnseenConversationHistoryMessages(currentScope.messages, page.messages, scan.upperSortOrder)
      if (fresh.length === 0) {
        advance(page, scan.upperSortOrder)
        return
      }
      onBeforeReveal?.()
      if (!isCurrent(sourceToken)) return
      setCommittingKey(sourceKey)
      if (useConversationUiStore.getState().prependMessages(
        scopeId, sceneId, resolvedAgentId, fresh, originRevision,
      )) advance(page, scan.upperSortOrder)
    } finally {
      // Hold through this JS turn so click + startReached cannot reveal twice.
      queueMicrotask(() => {
        if (commitLockRef.current === sourceKey) commitLockRef.current = null
        if (mountedRef.current) setCommittingKey((key) => key === sourceKey ? null : key)
      })
    }
  }, [
    advance, isCurrent, onBeforeReveal, originRevision, pageKey, queryClient, queryPageKey,
    resolvedAgentId, scan.cursor, scan.knowledge, scan.upperSortOrder, sceneId, scopeId, sourceKey, sourceToken,
  ])

  const retryHistory = useCallback(() => {
    if (!isCurrent(sourceToken) || retryLockRef.current || !scan.probeError ||
      queryClient.getQueryState(queryPageKey)?.fetchStatus === "fetching") return
    retryLockRef.current = pageKey
    setRetryingKey(pageKey)
    void query.refetch({ cancelRefetch: false }).finally(() => {
      if (retryLockRef.current === pageKey) retryLockRef.current = null
      if (mountedRef.current) setRetryingKey((key) => key === pageKey ? null : key)
    })
  }, [isCurrent, pageKey, query.refetch, queryClient, queryPageKey, scan.probeError, sourceToken])

  const knowledge: HistoryKnowledge = scan.knowledge === "available" && candidates.length === 0
    ? "unknown" : scan.knowledge
  const view = deriveConversationHistoryView({
    scopeReady,
    visibleCount: uiScope?.visibleMessages.length ?? 0,
    hiddenLocalCount: uiScope?.hiddenConversationMessageCount ?? 0,
    knowledge,
    candidateCount: candidates.length,
    queryPending: query.isFetching,
    queryError: Boolean(scan.probeError),
    commitPending: isCommitting,
  })
  return {
    view, knowledge, revealPrevious, retryHistory, isCommitting,
    retryPending: scopeReady && (query.isFetching || retryingKey === pageKey),
    probeError: scan.probeError,
  }
}
