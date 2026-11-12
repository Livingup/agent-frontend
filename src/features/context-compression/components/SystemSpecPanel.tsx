import { useState } from "react"
import { Loader2 } from "lucide-react"

import { themeClassNames } from "@/shared/theme/classes"
import { useInnerBrainPrompt } from "../hooks/useInnerBrainPrompt"
import {
  COMPRESSION_PROMPT_TIERS,
  T2_PROMPT_VARIANTS,
  selectPromptSection,
  type CompressionPromptTier,
  type T2PromptVariant,
} from "../model/innerBrainPrompt"

const switchButtonClass = "whitespace-nowrap rounded px-3 py-2 text-sm font-medium transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-accent active:opacity-80"

/** 每次只展示一个阶段、一个协议版本的原始模板。 */
export function SystemSpecPanel() {
  const promptQuery = useInnerBrainPrompt()
  const [activeTier, setActiveTier] = useState<CompressionPromptTier>("t0")
  const [t2Variant, setT2Variant] = useState<T2PromptVariant>("developer")
  const tier = COMPRESSION_PROMPT_TIERS.find((item) => item.id === activeTier)!
  const variant = T2_PROMPT_VARIANTS.find((item) => item.id === t2Variant)!
  const section = selectPromptSection(promptQuery.data, activeTier, t2Variant)
  const promptText = section?.promptText
  const selectionKey = `${activeTier}-${t2Variant}`

  return (
    <section className="flex h-full min-h-0 flex-col gap-4 p-4 sm:p-6" aria-label="压缩系统提示词">
      <div className="flex shrink-0 flex-wrap gap-2" role="group" aria-label="压缩阶段">
        {COMPRESSION_PROMPT_TIERS.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={activeTier === item.id}
            onClick={() => setActiveTier(item.id)}
            className={[switchButtonClass, activeTier === item.id
              ? themeClassNames.resource.filterButtonActive
              : themeClassNames.resource.filterButtonInactive].join(" ")}
          >
            {item.label}
          </button>
        ))}
      </div>

      <div className="shrink-0 space-y-2">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <h2 className="text-sm font-semibold text-app-primary">{tier.label}</h2>
          <code className="text-xs text-app-muted">{tier.agent}</code>
          <span className="text-xs text-app-muted">只读模板</span>
        </div>
        <p className="text-sm text-app-secondary">{tier.description}</p>
        {activeTier === "t2" && (
          <div className="space-y-2 pt-1">
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label="T2 协议版本">
              <span className="text-xs text-app-muted">协议版本</span>
              {T2_PROMPT_VARIANTS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  aria-pressed={t2Variant === item.id}
                  onClick={() => setT2Variant(item.id)}
                  className={[switchButtonClass, t2Variant === item.id
                    ? themeClassNames.resource.filterButtonActive
                    : themeClassNames.resource.filterButtonInactive].join(" ")}
                >
                  {item.label}
                </button>
              ))}
            </div>
            <p className="text-xs leading-relaxed text-app-muted">
              同一套 T2 逻辑的两种协议适配，运行时按模型能力择一使用，不会同时执行。此处切换仅影响预览。
            </p>
            <p className="text-xs text-app-secondary">{variant.description}</p>
          </div>
        )}
        <p className="break-all text-xs text-app-muted">
          模板版本（全部阶段合计）：<span className="font-mono">{promptQuery.data?.promptVersion ?? "—"}</span>
        </p>
      </div>

      <div className="flex min-h-48 flex-1 flex-col overflow-hidden rounded-lg border border-app-border/80 bg-app-surface" aria-busy={promptQuery.isFetching}>
        {promptQuery.isPending ? (
          <div className="flex flex-1 items-center justify-center gap-2 p-6 text-sm text-app-muted" role="status">
            <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            正在加载系统提示词…
          </div>
        ) : promptQuery.isError ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6" role="alert">
            <p className="text-sm text-app-danger">无法加载系统提示词，请重试。</p>
            <button type="button" onClick={() => void promptQuery.refetch()} disabled={promptQuery.isFetching} className={themeClassNames.button.secondary}>
              重新加载
            </button>
          </div>
        ) : !promptText?.trim() ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-sm text-app-muted">当前模板暂无内容，请确认 Runtime 已更新后重新加载。</p>
            <button type="button" onClick={() => void promptQuery.refetch()} disabled={promptQuery.isFetching} className={themeClassNames.button.secondary}>
              重新加载
            </button>
          </div>
        ) : (
          <pre key={selectionKey} tabIndex={0} aria-label={`${tier.label}提示词正文`} className="min-h-0 flex-1 overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-xs leading-relaxed text-app-primary focus-visible:outline focus-visible:outline-2 focus-visible:outline-app-accent sm:p-6">
            {promptText}
          </pre>
        )}
      </div>
    </section>
  )
}
