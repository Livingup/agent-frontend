import type { ChatMessage } from "@/features/chat/model/chatTypes"
import { durableBubbleSortOrder } from "@/features/chat/model/chatStore"
import { conversationProjectionMessageAliases } from "@/features/chat/model/conversationProjection"

export type HistoryKnowledge = "unknown" | "available" | "exhausted"

export type ConversationHistoryOrigin = {
  revision: number
  hydrationGeneration: number
  beforeSortOrder: number | null // null 表示从服务端最新页检查，不等于 exhausted
  upperSortOrder: number | null  // latest重查时的历史快照上界，排除此后新增尾部
  knownEmpty: boolean           // 仅已验代数的原始 REST 空基线可以置 true
}

export type ConversationHistoryPage = {
  requestedBeforeSortOrder: number | null
  rawCount: number
  nextBeforeSortOrder: number | null // 非空原始页所有记录的最小 sort_order
  maxSortOrder: number | null        // 原始页最大 sort_order，用于首次 latest 检查锁定快照上界
  messages: ChatMessage[]            // 按已有规则过滤、排序后的左侧模型，最多 30 条
}

export type ConversationHistoryScanState = {
  sessionId: string
  scopeId: string
  originRevision: number
  hydrationGeneration: number
  cursor: number | null
  upperSortOrder: number | null
  exhausted: boolean
  scannedPageCount: number
  yielded: boolean
}

export type ConversationHistoryView = {
  header: "hidden" | "load_more" | "loading"
  canReveal: boolean
  hiddenLocalCount: number
  emptyState: "restoring" | "checking" | "failed" | "ready_empty" | null
  showProbeError: boolean
}

export type ConversationHistoryStatusPresentation = {
  title: string
  detail: string
  isFailure: boolean
  canRetry: boolean
}

export type ConversationHistorySourceToken = {
  sceneId: string
  resolvedAgentId: string
  scopeId: string
  originRevision: number
  generation: number
  sessionId: string
}

let nextHistoryRevision = 1

export function allocateConversationHistoryRevision(): number {
  return nextHistoryRevision++
}

export function createDefaultConversationHistoryOrigin(generation = 0): ConversationHistoryOrigin {
  return {
    revision: allocateConversationHistoryRevision(),
    hydrationGeneration: generation,
    beforeSortOrder: null,
    upperSortOrder: null,
    knownEmpty: false,
  }
}

export function isConversationHistoryTokenCurrent(
  expected: ConversationHistorySourceToken,
  actual: ConversationHistorySourceToken,
): boolean {
  return (
    expected.sceneId === actual.sceneId &&
    expected.resolvedAgentId === actual.resolvedAgentId &&
    expected.scopeId === actual.scopeId &&
    expected.originRevision === actual.originRevision &&
    expected.generation === actual.generation &&
    expected.sessionId === actual.sessionId
  )
}

export function deriveConversationHistoryView(params: {
  scopeReady: boolean
  visibleCount: number
  hiddenLocalCount: number
  knowledge: HistoryKnowledge
  candidateCount: number
  queryPending: boolean
  queryError: boolean
  commitPending: boolean
}): ConversationHistoryView {
  const {
    scopeReady,
    visibleCount,
    hiddenLocalCount,
    knowledge,
    candidateCount,
    queryError,
    commitPending,
  } = params

  // 1. scope 未恢复/恢复失败/身份无效
  if (!scopeReady) {
    return {
      header: "hidden",
      canReveal: false,
      hiddenLocalCount,
      emptyState: visibleCount === 0 ? "restoring" : null,
      showProbeError: false,
    }
  }

  // 2. visibleCount === 0（空列表：无 Header 节点/占高）
  if (visibleCount === 0) {
    let emptyState: ConversationHistoryView["emptyState"] = "checking"
    if (queryError) {
      emptyState = "failed"
    } else if (knowledge === "exhausted") {
      emptyState = "ready_empty"
    }
    return {
      header: "hidden",
      canReveal: false,
      hiddenLocalCount: 0,
      emptyState,
      showProbeError: queryError,
    }
  }

  // 3. visibleCount > 0 且 scopeReady
  // 用户揭示操作正在原子提交且仍有可揭示项
  if (commitPending && (hiddenLocalCount > 0 || (knowledge === "available" && candidateCount > 0))) {
    return {
      header: "loading",
      canReveal: false,
      hiddenLocalCount,
      emptyState: null,
      showProbeError: false,
    }
  }

  // 本地有隐藏历史：优先显示本地展开
  if (hiddenLocalCount > 0) {
    return {
      header: "load_more",
      canReveal: true,
      hiddenLocalCount,
      emptyState: null,
      showProbeError: queryError,
    }
  }

  // 本地无隐藏，服务端 available 且已获得有效候选
  if (knowledge === "available" && candidateCount > 0) {
    return {
      header: "load_more",
      canReveal: true,
      hiddenLocalCount: 0,
      emptyState: null,
      showProbeError: false,
    }
  }

  // 本地无隐藏，且处于 unknown / checking / error / exhausted
  return {
    header: "hidden",
    canReveal: false,
    hiddenLocalCount: 0,
    emptyState: null,
    showProbeError: queryError,
  }
}

export function selectUnseenConversationHistoryMessages(
  current: ChatMessage[],
  candidates: ChatMessage[],
  upperSortOrder: number | null,
): ChatMessage[] {
  const existingAliases = new Set<string>()
  for (const msg of current) {
    for (const alias of conversationProjectionMessageAliases(msg)) {
      existingAliases.add(alias)
    }
  }

  return candidates.filter((candidate) => {
    if (upperSortOrder !== null) {
      const so = durableBubbleSortOrder(candidate)
      if (so > 0 && so > upperSortOrder) {
        return false
      }
    }
    const candidateAliases = conversationProjectionMessageAliases(candidate)
    return !candidateAliases.some((alias) => existingAliases.has(alias))
  })
}

export function advanceConversationHistoryScan(
  state: ConversationHistoryScanState,
  page: ConversationHistoryPage,
  unseenCount: number,
): {
  decision: "exhausted" | "available" | "advance"
  nextState: ConversationHistoryScanState
} {
  if (page.rawCount === 0) {
    return {
      decision: "exhausted",
      nextState: {
        ...state,
        exhausted: true,
        cursor: null,
      },
    }
  }

  if (unseenCount > 0) {
    return {
      decision: "available",
      nextState: {
        ...state,
        cursor: page.nextBeforeSortOrder,
      },
    }
  }

  return {
    decision: "advance",
    nextState: {
      ...state,
      cursor: page.nextBeforeSortOrder,
      scannedPageCount: state.scannedPageCount + 1,
    },
  }
}
