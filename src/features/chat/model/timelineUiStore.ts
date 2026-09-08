import { create } from "zustand"

import type { SceneCacheTier } from "@/features/chat/model/chatStore"
import {
  type ExecutionProcessIterationView,
  type ExecutionProcessToolView,
  type TaskBoundaryView,
} from "@/features/chat/runtime/executionProcess"
import { MAX_EXECUTION_MONITOR_BLOCKS } from "@/features/chat/runtime/runtimeConfig"

export type ExecutionMonitorExecutionBlock = {
  kind: "execution"
  messageId: string
  sourceMessageId: string
  createdAt: string
  round: number
  iteration: ExecutionProcessIterationView
}

export type ExecutionMonitorTaskBoundaryBlock = {
  kind: "task_boundary"
  messageId: string
  createdAt: string
  boundary: TaskBoundaryView
}

export type ExecutionMonitorBlock = ExecutionMonitorExecutionBlock | ExecutionMonitorTaskBoundaryBlock

export type TimelineScopeUiState = {
  scopeId: string
  sceneId: string
  agentInstanceId: string
  allBlocks: ExecutionMonitorBlock[]
  blocks: ExecutionMonitorBlock[]
  hiddenBlockCount: number
  totalToolCallCount: number
  visibleToolCallCount: number
  latestFingerprint: string
}

function blockQuotaForTier(tier: SceneCacheTier): number {
  if (tier === "cold") return 0
  if (tier === "warm") return 20
  return 50 // Hot default confirmed by user
}

function isBlockRunning(block: ExecutionMonitorBlock): boolean {
  if (block.kind === "task_boundary") return false
  const iter = block.iteration
  if (iter.llm?.status === "thinking" || iter.llm?.status === "waiting") return true
  return iter.tools.some((t) => t.status === "running")
}

/**
 * 裁剪 retained blocks，并强制常驻运行中的 execution block（Running Execution Pinning）。
 */
function trimRetainedBlocks(blocks: ExecutionMonitorBlock[], quota: number): ExecutionMonitorBlock[] {
  if (quota <= 0) {
    // Cold 模式：如果仍有 running 状态的 block，必须将其 Pin 住
    return blocks.filter(isBlockRunning)
  }
  if (blocks.length <= quota) return blocks

  const runningBlocks = blocks.filter(isBlockRunning)
  const tailBlocks = blocks.slice(-quota)
  const tailKeys = new Set(tailBlocks.map((b) => b.messageId))

  const runningOutsideTail = runningBlocks.filter((b) => !tailKeys.has(b.messageId))
  if (runningOutsideTail.length === 0) return tailBlocks

  // 合并并保持原有顺序
  const preservedKeys = new Set([...runningOutsideTail.map((b) => b.messageId), ...tailKeys])
  return blocks.filter((b) => preservedKeys.has(b.messageId))
}

function countToolCalls(blocks: ExecutionMonitorBlock[]): number {
  return blocks.reduce((sum, block) => {
    if (block.kind === "task_boundary") return sum
    return sum + block.iteration.tools.length
  }, 0)
}

function latestTimelineFingerprint(blocks: ExecutionMonitorBlock[]): string {
  const block = blocks[blocks.length - 1]
  if (!block) return "empty"
  if (block.kind === "task_boundary") {
    return [block.messageId, block.boundary.status, block.boundary.completedAt].join(":")
  }
  const iteration = block.iteration
  const lastTool = iteration.tools[iteration.tools.length - 1]
  return [
    block.messageId,
    block.round,
    iteration.id,
    iteration.llm?.status ?? "no-llm",
    iteration.llm?.durationMs ?? "",
    lastTool?.toolCallId ?? "no-tool",
    lastTool?.status ?? "",
    lastTool?.durationMs ?? "",
  ].join(":")
}

function computeTimelineDerivations(
  scopeId: string,
  sceneId: string,
  agentInstanceId: string,
  rawBlocks: ExecutionMonitorBlock[],
  tier: SceneCacheTier = "hot",
): TimelineScopeUiState {
  const quota = blockQuotaForTier(tier)
  const allBlocks = trimRetainedBlocks(rawBlocks, quota)
  const hiddenBlockCount = Math.max(0, allBlocks.length - MAX_EXECUTION_MONITOR_BLOCKS)
  const blocks = hiddenBlockCount <= 0 ? allBlocks : allBlocks.slice(-MAX_EXECUTION_MONITOR_BLOCKS)

  return {
    scopeId,
    sceneId,
    agentInstanceId,
    allBlocks,
    blocks,
    hiddenBlockCount,
    totalToolCallCount: countToolCalls(allBlocks),
    visibleToolCallCount: countToolCalls(blocks),
    latestFingerprint: latestTimelineFingerprint(blocks),
  }
}

export type TimelineUiStore = {
  scopes: Record<string, TimelineScopeUiState>
  setScopeState: (scopeId: string, state: TimelineScopeUiState) => void
  hydrateBlocks: (
    scopeId: string,
    sceneId: string,
    agentInstanceId: string,
    blocks: ExecutionMonitorBlock[],
    tier?: SceneCacheTier,
  ) => void
  appendTaskBoundaryBlock: (
    scopeId: string,
    sceneId: string,
    agentInstanceId: string,
    messageId: string,
    createdAt: string,
    boundary: TaskBoundaryView,
    tier?: SceneCacheTier,
  ) => void
  upsertExecutionIterations: (
    scopeId: string,
    sceneId: string,
    agentInstanceId: string,
    sourceMessageId: string,
    createdAt: string,
    iterations: ExecutionProcessIterationView[],
    persistedRound?: number,
    tier?: SceneCacheTier,
  ) => void
  clearScope: (scopeId: string) => void
  clearScene: (sceneId: string) => void
  clearAll: () => void
}

export const useTimelineUiStore = create<TimelineUiStore>((set) => ({
  scopes: {},

  setScopeState: (scopeId, scopeState) =>
    set((state) => ({
      scopes: {
        ...state.scopes,
        [scopeId]: scopeState,
      },
    })),

  hydrateBlocks: (scopeId, sceneId, agentInstanceId, blocks, tier = "hot") =>
    set((state) => {
      const nextScope = computeTimelineDerivations(scopeId, sceneId, agentInstanceId, blocks, tier)
      return {
        scopes: {
          ...state.scopes,
          [scopeId]: nextScope,
        },
      }
    }),

  appendTaskBoundaryBlock: (scopeId, sceneId, agentInstanceId, messageId, createdAt, boundary, tier = "hot") =>
    set((state) => {
      const existing = state.scopes[scopeId]
      const currentBlocks = existing?.allBlocks ?? []
      // 避免重复追加同一 messageId 的 task_boundary
      const filtered = currentBlocks.filter((b) => b.messageId !== messageId)
      const newBlock: ExecutionMonitorTaskBoundaryBlock = {
        kind: "task_boundary",
        messageId,
        createdAt,
        boundary,
      }
      const nextScope = computeTimelineDerivations(
        scopeId,
        sceneId,
        agentInstanceId,
        [...filtered, newBlock],
        tier,
      )
      return {
        scopes: {
          ...state.scopes,
          [scopeId]: nextScope,
        },
      }
    }),

  upsertExecutionIterations: (
    scopeId,
    sceneId,
    agentInstanceId,
    sourceMessageId,
    createdAt,
    iterations,
    persistedRound,
    tier = "hot",
  ) =>
    set((state) => {
      const existing = state.scopes[scopeId]
      const currentBlocks = existing?.allBlocks ? [...existing.allBlocks] : []

      // 计算当前已有的最大 round
      let previousExecutionRound = 0
      for (const block of currentBlocks) {
        if (block.kind === "task_boundary") {
          previousExecutionRound = 0
        } else {
          previousExecutionRound = Math.max(previousExecutionRound, block.round)
        }
      }

      // 对每个 iteration 进行稳定定位或追加
      for (let i = 0; i < iterations.length; i++) {
        const iteration = iterations[i]
        const blockMessageId = `${sourceMessageId}:${iteration.id}`
        const existingIndex = currentBlocks.findIndex((b) => b.messageId === blockMessageId)

        if (existingIndex >= 0) {
          // 原位增量更新
          const oldBlock = currentBlocks[existingIndex] as ExecutionMonitorExecutionBlock
          currentBlocks[existingIndex] = {
            ...oldBlock,
            iteration,
          }
        } else {
          // 追加新 iteration block
          const round = i === 0 && persistedRound !== undefined
            ? persistedRound
            : previousExecutionRound + 1
          const newBlock: ExecutionMonitorExecutionBlock = {
            kind: "execution",
            messageId: blockMessageId,
            sourceMessageId,
            createdAt,
            round,
            iteration,
          }
          currentBlocks.push(newBlock)
          previousExecutionRound = round
        }
      }

      const nextScope = computeTimelineDerivations(
        scopeId,
        sceneId,
        agentInstanceId,
        currentBlocks,
        tier,
      )
      return {
        scopes: {
          ...state.scopes,
          [scopeId]: nextScope,
        },
      }
    }),

  clearScope: (scopeId) =>
    set((state) => {
      if (!state.scopes[scopeId]) return state
      const { [scopeId]: _removed, ...rest } = state.scopes
      return { scopes: rest }
    }),

  clearScene: (sceneId) =>
    set((state) => {
      let changed = false
      const nextScopes: Record<string, TimelineScopeUiState> = {}
      for (const [scopeId, scope] of Object.entries(state.scopes)) {
        if (scope.sceneId === sceneId) {
          changed = true
        } else {
          nextScopes[scopeId] = scope
        }
      }
      return changed ? { scopes: nextScopes } : state
    }),

  clearAll: () => set({ scopes: {} }),
}))
