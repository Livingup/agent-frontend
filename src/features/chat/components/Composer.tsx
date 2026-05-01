import { Play, RotateCcw } from "lucide-react"
import { useState } from "react"

export function Composer({ onRunMock, onReset }: { onRunMock: () => void; onReset: () => void }) {
  const [value, setValue] = useState("请检查当前项目，并在需要时通过生命周期工具向我确认。")

  return (
    <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-3">
      <textarea
        value={value}
        onChange={(event) => setValue(event.target.value)}
        className="h-24 w-full resize-none rounded-2xl border border-white/10 bg-slate-950/70 px-4 py-3 text-sm leading-6 text-slate-100 outline-none transition placeholder:text-slate-600 focus:border-blue-400/40"
        placeholder="输入任务目标..."
      />
      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="text-xs text-slate-500">第一版使用 mock AgentEvent 演示工具事件主链路。</div>
        <div className="flex items-center gap-2">
          <button onClick={onReset} className="inline-flex items-center gap-2 rounded-2xl border border-white/10 px-3 py-2 text-sm text-slate-300 transition hover:bg-white/8">
            <RotateCcw size={16} />
            重置
          </button>
          <button onClick={onRunMock} className="inline-flex items-center gap-2 rounded-2xl bg-blue-500 px-4 py-2 text-sm font-medium text-white transition hover:bg-blue-400">
            <Play size={16} />
            播放事件流
          </button>
        </div>
      </div>
    </div>
  )
}
