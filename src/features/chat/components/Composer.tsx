import { AtSign, Paperclip, Play, RotateCcw, Send } from "lucide-react"
import { useState } from "react"

export function Composer({ onRunMock, onReset }: { onRunMock: () => void; onReset: () => void }) {
  const [value, setValue] = useState("请检查当前项目，并在需要时通过生命周期工具向我确认。")

  return (
    <div className="shrink-0 border-t border-stone-300/70 pt-4">
      <div className="rounded-xl border border-stone-300 bg-white/80 p-3 shadow-sm">
        <textarea
          value={value}
          onChange={(event) => setValue(event.target.value)}
          className="h-20 w-full resize-none bg-transparent px-1 text-sm leading-6 text-stone-900 outline-none placeholder:text-stone-400"
          placeholder="输入消息，或使用 / 触发指令"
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
            <button onClick={onRunMock} className="inline-flex items-center gap-2 rounded-lg border border-stone-300 px-3 py-2 text-xs text-stone-700 hover:bg-stone-100">
              <Play size={16} />
              演示
            </button>
            <button onClick={onRunMock} className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-xs font-medium text-white hover:bg-stone-800">
              <Send size={16} />
              发送
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}
