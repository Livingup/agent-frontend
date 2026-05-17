import { useShallow } from "zustand/react/shallow"

import { TokenMeter } from "@/features/chat/components/TokenMeter"
import { useChatStore } from "@/features/chat/model/chatStore"

/**
 * 把 chatStore 中当前 scene 的 token usage 数据 wrap 给 TokenMeter。
 * 单独成文件目的：avoid 在 ChatPage 内部直接订阅 store 字段以减少 ChatPage rerender。
 */
export function TokenMeterContainer({ sceneId }: { sceneId: string }) {
  const { lastTokenUsage, contextWindowMax } = useChatStore(useShallow((state) => {
    const slice = state.scenes[sceneId]
    return {
      lastTokenUsage: slice?.lastTokenUsage ?? null,
      contextWindowMax: slice?.contextWindowMax ?? null,
    }
  }))
  return (
    <TokenMeter
      lastTokenUsage={lastTokenUsage}
      contextWindowMax={contextWindowMax}
    />
  )
}
