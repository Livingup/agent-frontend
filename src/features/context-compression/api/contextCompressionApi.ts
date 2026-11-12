import { requestJson } from "@/shared/api/httpClient"
import type {
  CompressionPromptTier,
  InnerBrainPromptDetail,
  PromptVariant,
} from "../model/innerBrainPrompt"

export const contextCompressionKeys = {
  settings: ["context-compression", "settings"] as const,
  innerBrainPrompt: ["context-compression", "inner-brain-prompt", "sections"] as const,
}

export type ContextCompressionSettings = {
  enabled: boolean
  llm_policy_group_id: string | null
  openai_responses_compaction_policy_group_id: string | null
  updated_at: string | null
}

export type ContextCompressionSettingsUpdateBody = {
  llm_policy_group_id?: string | null
  openai_responses_compaction_policy_group_id?: string | null
}

type InnerBrainPromptDetailDto = {
  prompt_version: string
  sections?: Array<{
    tier: CompressionPromptTier
    variant: PromptVariant
    prompt_text: string
  }>
}

export function toInnerBrainPromptDetail(dto: InnerBrainPromptDetailDto): InnerBrainPromptDetail {
  return {
    promptVersion: dto.prompt_version,
    sections: (dto.sections ?? []).map((section) => ({
      tier: section.tier,
      variant: section.variant,
      promptText: section.prompt_text,
    })),
  }
}

/** 获取上下文内脑策略设置 */
export function getContextCompressionSettings() {
  return requestJson<ContextCompressionSettings>("/api/context-compression/settings")
}

/** 更新上下文内脑绑定的 LLM 执行策略组 */
export function updateContextCompressionSettings(body: ContextCompressionSettingsUpdateBody) {
  return requestJson<ContextCompressionSettings>("/api/context-compression/settings", {
    method: "PUT",
    body,
  })
}

/** 获取按阶段/协议独立展示的只读模板。 */
export async function getInnerBrainPrompt(signal?: AbortSignal): Promise<InnerBrainPromptDetail> {
  const dto = await requestJson<InnerBrainPromptDetailDto>("/api/context-compression/inner-brain-prompt", { signal })
  return toInnerBrainPromptDetail(dto)
}
