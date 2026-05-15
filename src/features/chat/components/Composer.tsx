import { AtSign, Paperclip, RotateCcw, Send } from "lucide-react"
import { memo, type KeyboardEvent } from "react"

import { useChatStore } from "@/features/chat/model/chatStore"

export const Composer = memo(function Composer({
  sceneId,
  disabled,
  placeholder = "输入消息，或使用 / 触发指令",
  onReset,
  onSubmit,
}: {
  sceneId: string
  disabled?: boolean
  placeholder?: string
  onReset: () => void
  onSubmit: (message: string) => void
}) {
  const value = useChatStore((state) => state.scenes[sceneId]?.composerDraft ?? "")
  const setComposerDraft = useChatStore((state) => state.setComposerDraft)

  const submit = () => {
    const text = value.trim()
    if (!text || disabled) return
    onSubmit(text)
    setComposerDraft(sceneId, "")
  }

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Escape") {
      event.currentTarget.blur()
      return
    }
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key !== "Enter") return
    if (event.shiftKey) return
    event.preventDefault()
    submit()
  }

  return (
    <div className="shrink-0 border-t border-stone-300/70 pt-4">
      <div className="rounded-xl border border-stone-300 bg-white/80 p-3 shadow-sm">
        <textarea
          value={value}
          onChange={(event) => setComposerDraft(sceneId, event.target.value)}
          onKeyDown={handleKeyDown}
          disabled={disabled}
          className="h-20 w-full resize-none bg-transparent px-1 text-sm leading-6 text-stone-900 outline-none placeholder:text-stone-400"
          placeholder={placeholder}
        />
        <div className="mt-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-stone-500">
            <button className="rounded-md p-1.5 hover:bg-stone-100"><AtSign size={16} /></button>
            <button className="rounded-md p-1.5 hover:bg-stone-100"><Paperclip size={16} /></button>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={onReset} className="inline-flex items-center gap-2 rounded-lg border border-stone-300 px-3 py-2 text-xs text-stone-600 hover:bg-stone-100">
              <RotateCcw size={16} />
              重置
            </button>
            <button
              onClick={submit}
              disabled={disabled || !value.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-300"
            >
              <Send size={16} />
              发送
            </button>
          </div>
        </div>
      </div>
    </div>
  )
})
