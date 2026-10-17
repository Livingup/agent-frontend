import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from "react"
import { useQuery, useQueryClient } from "@tanstack/react-query"

import {
  conversationHistoryKeys,
  fetchConversationHistoryPage,
  shouldRetryConversationHistoryQuery,
} from "@/features/chat/api/conversationHistoryApi"
import { chatAgentRuntimeScopeId } from "@/features/chat/model/chatAgentScope"
import {
  advanceConversationHistoryScan,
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
  CONVERSATION_HISTORY_RETRY_DELAY_MS,
  CONVERSATION_HISTORY_SCAN_YIELD_EVERY,
} from "@/features/chat/runtime/runtimeConfig"

type ScanInternalState = {
  cursor: number | null
  upperSortOrder: number | null
  scannedPageCount: number
  yielded: boolean
  knowledge: HistoryKnowledge
  candidateCount: number
  probeError: unknown | null
  lastProcessedKey: string | null
}

type ScanAction =
  | {
      type: "reset"
      cursor: number | null
      upperSortOrder: number | null
      knowledge: HistoryKnowledge
    }
  | {
      type: "available"
      upperSortOrder: number | null
      candidateCount: number
      processedKey: string
    }
  | {
      type: "advance"
      nextCursor: number | null
      upperSortOrder: number | null
      yield: boolean
      processedKey: string
    }
  | {
      type: "exhausted"
      processedKey: string
    }
  | {
      type: "error"
      error: unknown
      processedKey: string
    }
  | {
      type: "retry"
    }
  | {
      type: "resume_yield"
    }

function scanReducer(state: ScanInternalState, action: ScanAction): ScanInternalState {
  switch (action.type) {
    case "reset":
      return {
        cursor: action.cursor,
        upperSortOrder: action.upperSortOrder,
        scannedPageCount: 0,
        yielded: false,
        knowledge: action.knowledge,
        candidateCount: 0,
        probeError: null,
        lastProcessedKey: null,
      }
    case "available":
      return {
        ...state,
        upperSortOrder: action.upperSortOrder ?? state.upperSortOrder,
        knowledge: "available",
        candidateCount: action.candidateCount,
        probeError: null,
        lastProcessedKey: action.processedKey,
      }
    case "advance":
      return {
        ...state,
        cursor: action.nextCursor,
        upperSortOrder: action.upperSortOrder ?? state.upperSortOrder,
        scannedPageCount: action.yield ? 0 : state.scannedPageCount + 1,
        yielded: action.yield,
        knowledge: "unknown",
        candidateCount: 0,
        probeError: null,
        lastProcessedKey: action.processedKey,
      }
    case "exhausted":
      return {
        ...state,
        cursor: null,
        knowledge: "exhausted",
        candidateCount: 0,
        probeError: null,
        lastProcessedKey: action.processedKey,
      }
    case "error":
      return {
        ...state,
        probeError: action.error,
        lastProcessedKey: action.processedKey,
      }
    case "retry":
      return {
        ...state,
        probeError: null,
        lastProcessedKey: null,
      }
    case "resume_yield":
      return {
        ...state,
        yielded: false,
      }
    default:
      return state
  }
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
  probeError: unknown | null
} {
  const { sceneId, agentInstanceId, onBeforeReveal } = params
  const sessionId = useId()
  const queryClient = useQueryClient()

  const rootAgentInstanceId = useChatStore(
    (state) => state.scenes[sceneId]?.rootAgentInstanceId ?? null,
  )
  const resolvedAgentId = agentInstanceId || rootAgentInstanceId || ""
  const scopeId = chatAgentRuntimeScopeId(sceneId, agentInstanceId, rootAgentInstanceId)
  const uiScope = useConversationUiStore((state) => state.scopes[scopeId])
  const runtimeState = useChatStore((state) =>
    resolveAgentRuntimeState(state.scenes[sceneId], agentInstanceId),
  )

  const origin = uiScope?.historyOrigin
  const originRevision = origin?.revision ?? 0
  const generation = chatEventCoordinator.getHydrationGeneration(scopeId)
  const isHydrating = chatEventCoordinator.isScopeHydrating(scopeId)

  const scopeReady = Boolean(
    sceneId &&
      resolvedAgentId &&
      runtimeState?.hydrationState === "ready" &&
      !isHydrating &&
      uiScope &&
      origin &&
      origin.hydrationGeneration === generation,
  )

  const sourceToken = useMemo<ConversationHistorySourceToken>(
    () => ({
      sceneId,
      resolvedAgentId,
      scopeId,
      originRevision,
      generation,
      sessionId,
    }),
    [generation, originRevision, resolvedAgentId, sceneId, scopeId, sessionId],
  )

  const sourceTokenRef = useRef(sourceToken)
  sourceTokenRef.current = sourceToken

  const initialKnowledge: HistoryKnowledge = origin?.knownEmpty ? "exhausted" : "unknown"
  const [scanState, dispatch] = useReducer(scanReducer, {
    cursor: origin?.beforeSortOrder ?? null,
    upperSortOrder: origin?.upperSortOrder ?? null,
    scannedPageCount: 0,
    yielded: false,
    knowledge: initialKnowledge,
    candidateCount: 0,
    probeError: null,
    lastProcessedKey: null,
  })

  // 当 scopeId 或 origin.revision 发生变更时，重置扫描状态
  const lastResetRef = useRef<{ scopeId: string; revision: number }>({
    scopeId,
    revision: originRevision,
  })
  useEffect(() => {
    if (
      lastResetRef.current.scopeId !== scopeId ||
      lastResetRef.current.revision !== originRevision
    ) {
      lastResetRef.current = { scopeId, revision: originRevision }
      dispatch({
        type: "reset",
        cursor: origin?.beforeSortOrder ?? null,
        upperSortOrder: origin?.upperSortOrder ?? null,
        knowledge: origin?.knownEmpty ? "exhausted" : "unknown",
      })
    }
  }, [origin?.beforeSortOrder, origin?.knownEmpty, origin?.upperSortOrder, originRevision, scopeId])

  // 保证缺失 uiScope 时由当前活跃面板 ensure
  useEffect(() => {
    if (!sceneId || !resolvedAgentId) return
    if (!useConversationUiStore.getState().scopes[scopeId]) {
      useConversationUiStore
        .getState()
        .ensureHistoryScope(scopeId, sceneId, resolvedAgentId, generation)
    }
  }, [generation, resolvedAgentId, sceneId, scopeId])

  // 前后台切屏暂停与恢复
  const [isDocumentHidden, setIsDocumentHidden] = useState(
    typeof document !== "undefined" ? document.hidden : false,
  )
  useEffect(() => {
    const handleVisibilityChange = () => {
      setIsDocumentHidden(document.hidden)
    }
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [])

  // 让出主线程调度
  useEffect(() => {
    if (!scanState.yielded) return
    const timer = setTimeout(() => {
      dispatch({ type: "resume_yield" })
    }, 0)
    return () => clearTimeout(timer)
  }, [scanState.yielded])

  const [isCommitting, setIsCommitting] = useState(false)
  const commitLockRef = useRef(false)

  // 单页 Query 探测
  const queryPageKey = useMemo(
    () =>
      conversationHistoryKeys.page(
        sceneId,
        resolvedAgentId,
        originRevision,
        sessionId,
        scanState.cursor,
      ),
    [originRevision, resolvedAgentId, scanState.cursor, sceneId, sessionId],
  )
  const queryKeyString = queryPageKey.join(":")

  const shouldFetchQuery = Boolean(
    scopeReady &&
      scanState.knowledge === "unknown" &&
      !scanState.yielded &&
      !isDocumentHidden &&
      !isCommitting,
  )

  const queryResult = useQuery<ConversationHistoryPage>({
    queryKey: queryPageKey,
    queryFn: ({ signal }) =>
      fetchConversationHistoryPage(sceneId, resolvedAgentId, scanState.cursor, signal),
    enabled: shouldFetchQuery,
    staleTime: Infinity,
    gcTime: 60_000,
    refetchOnWindowFocus: false,
    retry: (failureCount, error) => shouldRetryConversationHistoryQuery(failureCount, error),
    retryDelay: CONVERSATION_HISTORY_RETRY_DELAY_MS,
  })

  // 响应处理
  useEffect(() => {
    if (!scopeReady || isCommitting) return
    if (!isConversationHistoryTokenCurrent(sourceTokenRef.current, sourceToken)) return

    // 1. 错误分支
    if (queryResult.isError) {
      if (scanState.lastProcessedKey !== queryKeyString) {
        dispatch({ type: "error", error: queryResult.error, processedKey: queryKeyString })
      }
      return
    }

    // 2. 成功分支
    if (queryResult.isSuccess && queryResult.data) {
      const pageData = queryResult.data
      if (pageData.requestedBeforeSortOrder !== scanState.cursor) return
      if (scanState.lastProcessedKey === queryKeyString) return

      const latestStoreScope = useConversationUiStore.getState().scopes[scopeId]
      const currentMessages = latestStoreScope?.messages ?? []
      const effectiveUpper = scanState.upperSortOrder ?? pageData.maxSortOrder
      const candidates = selectUnseenConversationHistoryMessages(
        currentMessages,
        pageData.messages,
        effectiveUpper,
      )

      // 空列表自动首批恢复（补救首屏全为 timeline 的场景）
      if (latestStoreScope && latestStoreScope.visibleMessages.length === 0 && candidates.length > 0) {
        const prepended = useConversationUiStore
          .getState()
          .prependMessages(scopeId, sceneId, resolvedAgentId, candidates, originRevision)
        if (prepended) {
          queryClient.removeQueries({ queryKey: queryPageKey })
          dispatch({
            type: "advance",
            nextCursor: pageData.nextBeforeSortOrder,
            upperSortOrder: effectiveUpper,
            yield: false,
            processedKey: queryKeyString,
          })
          return
        }
      }

      // 判定推进
      const { decision, nextState } = advanceConversationHistoryScan(
        {
          sessionId,
          scopeId,
          originRevision,
          hydrationGeneration: generation,
          cursor: scanState.cursor,
          upperSortOrder: effectiveUpper,
          exhausted: false,
          scannedPageCount: scanState.scannedPageCount,
          yielded: scanState.yielded,
        },
        pageData,
        candidates.length,
      )

      if (decision === "exhausted") {
        queryClient.removeQueries({ queryKey: queryPageKey })
        dispatch({ type: "exhausted", processedKey: queryKeyString })
      } else if (decision === "available") {
        // 保留该页 cache，供用户点击或滚动到顶时揭示
        dispatch({
          type: "available",
          upperSortOrder: effectiveUpper,
          candidateCount: candidates.length,
          processedKey: queryKeyString,
        })
      } else if (decision === "advance") {
        queryClient.removeQueries({ queryKey: queryPageKey })
        const shouldYield = nextState.scannedPageCount >= CONVERSATION_HISTORY_SCAN_YIELD_EVERY
        dispatch({
          type: "advance",
          nextCursor: nextState.cursor,
          upperSortOrder: effectiveUpper,
          yield: shouldYield,
          processedKey: queryKeyString,
        })
      }
    }
  }, [
    generation,
    isCommitting,
    originRevision,
    queryClient,
    queryKeyString,
    queryPageKey,
    queryResult.data,
    queryResult.error,
    queryResult.isError,
    queryResult.isSuccess,
    resolvedAgentId,
    scanState.cursor,
    scanState.lastProcessedKey,
    scanState.scannedPageCount,
    scanState.upperSortOrder,
    scanState.yielded,
    sceneId,
    scopeId,
    scopeReady,
    sessionId,
    sourceToken,
  ])

  // 卸载与切页清理 session cache
  useEffect(() => {
    const sessionKey = conversationHistoryKeys.session(
      sceneId,
      resolvedAgentId,
      originRevision,
      sessionId,
    )
    return () => {
      queryClient.cancelQueries({ queryKey: sessionKey })
      queryClient.removeQueries({ queryKey: sessionKey })
    }
  }, [originRevision, queryClient, resolvedAgentId, sceneId, sessionId])

  // 揭示操作
  const revealPrevious = useCallback(() => {
    if (commitLockRef.current) return
    commitLockRef.current = true

    try {
      const currentScope = useConversationUiStore.getState().scopes[scopeId]
      if (!currentScope || currentScope.historyOrigin.revision !== sourceTokenRef.current.originRevision) {
        return
      }

      // 1. 优先本地展开
      if (currentScope.hiddenConversationMessageCount > 0) {
        onBeforeReveal?.()
        useConversationUiStore
          .getState()
          .expandHistoryWindow(scopeId, 30, currentScope.historyOrigin.revision)
        return
      }

      // 2. 本地无隐藏，揭示服务端候选
      if (scanState.knowledge === "available") {
        const cachedPage = queryClient.getQueryData<ConversationHistoryPage>(queryPageKey)
        if (!cachedPage) return

        const freshCandidates = selectUnseenConversationHistoryMessages(
          currentScope.messages,
          cachedPage.messages,
          scanState.upperSortOrder,
        )

        // 若因实时流更新导致候选已全在本地，推进 cursor 续查
        if (freshCandidates.length === 0) {
          queryClient.removeQueries({ queryKey: queryPageKey })
          dispatch({
            type: "advance",
            nextCursor: cachedPage.nextBeforeSortOrder,
            upperSortOrder: scanState.upperSortOrder,
            yield: false,
            processedKey: queryKeyString,
          })
          return
        }

        setIsCommitting(true)
        onBeforeReveal?.()
        const ok = useConversationUiStore
          .getState()
          .prependMessages(
            scopeId,
            sceneId,
            resolvedAgentId,
            freshCandidates,
            currentScope.historyOrigin.revision,
          )

        queryClient.removeQueries({ queryKey: queryPageKey })
        if (ok) {
          dispatch({
            type: "advance",
            nextCursor: cachedPage.nextBeforeSortOrder,
            upperSortOrder: scanState.upperSortOrder,
            yield: false,
            processedKey: queryKeyString,
          })
        }
        setIsCommitting(false)
      }
    } finally {
      commitLockRef.current = false
    }
  }, [
    onBeforeReveal,
    queryClient,
    queryKeyString,
    queryPageKey,
    resolvedAgentId,
    scanState.knowledge,
    scanState.upperSortOrder,
    sceneId,
    scopeId,
  ])

  // 重试操作
  const retryHistory = useCallback(() => {
    dispatch({ type: "retry" })
    queryResult.refetch()
  }, [queryResult])

  const visibleCount = uiScope?.visibleMessages.length ?? 0
  const hiddenLocalCount = uiScope?.hiddenConversationMessageCount ?? 0

  const view = useMemo(
    () =>
      deriveConversationHistoryView({
        scopeReady,
        visibleCount,
        hiddenLocalCount,
        knowledge: scanState.knowledge,
        candidateCount: scanState.candidateCount,
        queryPending: queryResult.isLoading,
        queryError: Boolean(scanState.probeError),
        commitPending: isCommitting,
      }),
    [
      hiddenLocalCount,
      isCommitting,
      queryResult.isLoading,
      scanState.candidateCount,
      scanState.knowledge,
      scanState.probeError,
      scopeReady,
      visibleCount,
    ],
  )

  return {
    view,
    knowledge: scanState.knowledge,
    revealPrevious,
    retryHistory,
    isCommitting,
    probeError: scanState.probeError,
  }
}
