import { useMemo, useState } from "react"

export type MobileChatDebugLogEntry = {
  id: number
  time: string
  label: string
  payload?: unknown
}

function formatPayload(payload: unknown): string {
  if (payload === undefined) return ""
  if (typeof payload === "string") return payload
  try {
    return JSON.stringify(payload)
  } catch {
    return String(payload)
  }
}

function formatEntry(entry: MobileChatDebugLogEntry): string {
  const payload = formatPayload(entry.payload)
  return payload ? `[${entry.time}] ${entry.label} ${payload}` : `[${entry.time}] ${entry.label}`
}

export function MobileChatDebugLogPanel({
  entries,
  onClear,
}: {
  entries: MobileChatDebugLogEntry[]
  onClear: () => void
}) {
  const [expanded, setExpanded] = useState(true)
  const [copyStatus, setCopyStatus] = useState<string | null>(null)
  const logText = useMemo(() => entries.map(formatEntry).join("\n"), [entries])
  const latestEntry = entries[entries.length - 1]
  const latestLine = latestEntry ? formatEntry(latestEntry) : "暂无日志"

  const copyLogs = async () => {
    if (!logText) {
      setCopyStatus("没有日志")
      return
    }
    try {
      await navigator.clipboard.writeText(logText)
      setCopyStatus("已复制")
    } catch {
      setCopyStatus("复制失败，请长按下方文本框全选复制")
    }
    window.setTimeout(() => setCopyStatus(null), 2200)
  }

  if (!expanded) {
    return (
      <div className="fixed bottom-24 left-2 z-[70] max-w-[calc(100vw-1rem)]">
        <button
          type="button"
          onClick={() => setExpanded(true)}
          className="rounded-full border border-slate-700/70 bg-slate-950/90 px-3 py-2 text-left text-[11px] font-medium text-white shadow-2xl"
        >
          <span className="mr-2 rounded-full bg-cyan-400 px-1.5 py-0.5 text-[10px] text-slate-950">LOG {entries.length}</span>
          <span>{latestLine.slice(0, 48)}</span>
        </button>
      </div>
    )
  }

  return (
    <section className="fixed bottom-2 left-2 right-2 z-[70] max-h-[52vh] rounded-2xl border border-slate-700/70 bg-slate-950/95 p-2 text-white shadow-2xl">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-cyan-200">手机日志浮层 · {entries.length}</div>
          <div className="truncate text-[10px] text-slate-300">{latestLine}</div>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" onClick={copyLogs} className="rounded-lg bg-cyan-400 px-2 py-1 text-[11px] font-semibold text-slate-950">复制</button>
          <button type="button" onClick={onClear} className="rounded-lg bg-slate-700 px-2 py-1 text-[11px] font-semibold text-white">清空</button>
          <button type="button" onClick={() => setExpanded(false)} className="rounded-lg bg-slate-700 px-2 py-1 text-[11px] font-semibold text-white">收起</button>
        </div>
      </div>
      {copyStatus ? <div className="mb-1 rounded-lg bg-amber-300 px-2 py-1 text-[11px] font-medium text-amber-950">{copyStatus}</div> : null}
      <textarea
        readOnly
        value={logText}
        className="h-44 max-h-[38vh] w-full resize-none rounded-xl border border-slate-700 bg-slate-900 p-2 font-mono text-[10px] leading-4 text-slate-100 outline-none"
        aria-label="手机诊断日志，可长按全选复制"
      />
    </section>
  )
}
