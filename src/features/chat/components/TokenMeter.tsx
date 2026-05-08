import type { TokenUsage } from "@/features/chat/model/agentEvents"
import type { TokenUsageTotals } from "@/features/chat/model/chatStore"

const NUMBER_FORMATTER = new Intl.NumberFormat("en-US")

function formatNumber(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "-"
  return NUMBER_FORMATTER.format(Math.max(0, Math.round(value)))
}

function clampPercent(ratio: number): number {
  if (!Number.isFinite(ratio) || ratio < 0) return 0
  if (ratio > 1) return 1
  return ratio
}

/**
 * 紧凑型 token 用量表头组件。
 *
 * 展示：
 * - 本轮 input/output 用量；
 * - 累计 input/output/total 用量与轮次；
 * - 当前模型上下文窗口的占用进度条（基于本轮 total_tokens）。
 *
 * 数据来源于 LlmRequestService 在 `llm.request.completed` 事件中归一化后的 token_usage 与 context_window_max；
 * 缺失字段全部按 0 处理，缺失上下文窗口时进度条隐藏。
 */
export function TokenMeter({
  lastTokenUsage,
  totals,
  contextWindowMax,
}: {
  lastTokenUsage: TokenUsage | null
  totals: TokenUsageTotals
  contextWindowMax: number | null
}) {
  const lastInput = lastTokenUsage?.input_tokens ?? 0
  const lastOutput = lastTokenUsage?.output_tokens ?? 0
  const lastTotal = lastTokenUsage?.total_tokens ?? 0
  const lastCached = lastTokenUsage?.cached_tokens ?? 0
  const lastReasoning = lastTokenUsage?.reasoning_tokens ?? 0

  const showWindow = typeof contextWindowMax === "number" && contextWindowMax > 0
  const ratio = showWindow ? clampPercent(lastTotal / contextWindowMax!) : 0
  const ratioPercentLabel = `${(ratio * 100).toFixed(1)}%`

  return (
    <div
      className="flex flex-wrap items-center gap-3 text-[11px] text-stone-500"
      title={[
        `本轮 input ${formatNumber(lastInput)} · output ${formatNumber(lastOutput)} · cached ${formatNumber(lastCached)}${lastReasoning ? ` · reasoning ${formatNumber(lastReasoning)}` : ""}`,
        `累计 ${formatNumber(totals.total_tokens)} (${totals.rounds} 轮)`,
        showWindow ? `上下文窗口 ${formatNumber(contextWindowMax!)} · 当前占用 ${ratioPercentLabel}` : "未声明上下文窗口",
      ].join("\n")}
    >
      <span className="inline-flex items-center gap-1">
        <span className="text-stone-400">本轮</span>
        <span className="font-medium text-stone-700">{formatNumber(lastInput)}</span>
        <span className="text-stone-400">in</span>
        <span className="font-medium text-stone-700">{formatNumber(lastOutput)}</span>
        <span className="text-stone-400">out</span>
        {lastCached > 0 ? (
          <>
            <span className="text-stone-400">·</span>
            <span className="font-medium text-emerald-700">{formatNumber(lastCached)}</span>
            <span className="text-stone-400">cached</span>
          </>
        ) : null}
      </span>
      <span className="inline-flex items-center gap-1">
        <span className="text-stone-400">累计</span>
        <span className="font-medium text-stone-700">{formatNumber(totals.total_tokens)}</span>
        <span className="text-stone-400">·</span>
        <span className="text-stone-500">{totals.rounds} 轮</span>
      </span>
      {showWindow ? (
        <span className="inline-flex items-center gap-2">
          <span className="text-stone-400">上下文</span>
          <span className="relative h-1.5 w-24 overflow-hidden rounded-full bg-stone-200">
            <span
              className="absolute inset-y-0 left-0 rounded-full bg-stone-900 transition-[width] duration-300"
              style={{ width: `${ratio * 100}%` }}
            />
          </span>
          <span className="text-stone-500">
            {ratioPercentLabel} <span className="text-stone-400">/ {formatNumber(contextWindowMax!)}</span>
          </span>
        </span>
      ) : null}
    </div>
  )
}
