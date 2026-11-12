export type CompressionPromptTier = "t0" | "t1" | "t2"
export type T2PromptVariant = "developer" | "special_user"
export type PromptVariant = "default" | T2PromptVariant

export type InnerBrainPromptSection = {
  tier: CompressionPromptTier
  variant: PromptVariant
  promptText: string
}

export type InnerBrainPromptDetail = {
  promptVersion: string
  sections: InnerBrainPromptSection[]
}

export const COMPRESSION_PROMPT_TIERS = [
  {
    id: "t0",
    label: "T0 · 父系背景提取",
    agent: "context_extractor",
    description: "创建子 Agent 时，从父会话历史提取与子任务相关的背景。",
  },
  {
    id: "t1",
    label: "T1 · 问题段读写压缩",
    agent: "context_read_extractor",
    description: "问题段闭合后提取读信息，由 Runtime 合入文件修改净变化。",
  },
  {
    id: "t2",
    label: "T2 · 全局价值编辑",
    agent: "context_compactor",
    description: "上下文达到高水位时，按信息价值审阅历史，删除无用内容并保留必要细节。",
  },
] as const

export const T2_PROMPT_VARIANTS = [
  {
    id: "developer",
    label: "Developer 消息版",
    description: "适用于支持 developer 消息的模型；Agent 定义通过 developer 消息呈现。",
  },
  {
    id: "special_user",
    label: "特殊 User 消息版",
    description: "适用于不支持 developer 消息的模型；Agent 定义通过带专用标记的 user 消息呈现。",
  },
] as const

/** 精确选择一份模板；缺失时不得回退到合并全文或另一协议。 */
export function selectPromptSection(
  detail: InnerBrainPromptDetail | undefined,
  tier: CompressionPromptTier,
  t2Variant: T2PromptVariant,
): InnerBrainPromptSection | undefined {
  const variant = tier === "t2" ? t2Variant : "default"
  return detail?.sections.find((section) => section.tier === tier && section.variant === variant)
}
