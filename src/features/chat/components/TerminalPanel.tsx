import { useEffect, useMemo, useRef } from "react"
import { Terminal } from "lucide-react"

import type { TerminalSession } from "@/features/chat/model/chatTypes"

const MAX_VISIBLE_TERMINAL_LINES = 1000

type TerminalLine = {
  id: string
  segments: Array<{
    text: string
    className: string
  }>
}

export function TerminalPanel({ sessions }: { sessions: TerminalSession[] }) {
  const outputRef = useRef<HTMLDivElement | null>(null)
  const latestSession = sessions[0]
  const terminalId = latestSession?.terminalId ?? latestSession?.id
  const visibleLines = useMemo(() => buildTerminalLines(sessions).slice(-MAX_VISIBLE_TERMINAL_LINES), [sessions])

  useEffect(() => {
    const outputElement = outputRef.current
    if (!outputElement) return
    outputElement.scrollTop = outputElement.scrollHeight
  }, [visibleLines])

  return (
    <aside className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0d0f10] text-slate-100">
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-white/10 px-4">
        <div className="flex min-w-0 items-center gap-2 font-mono text-xs font-semibold text-slate-100">
          <Terminal size={17} />
          <span className="truncate">{terminalId ?? "终端"}</span>
        </div>
        {latestSession ? <span className="text-xs text-slate-400">{latestSession.status}</span> : null}
      </div>

      {visibleLines.length > 0 ? (
        <div ref={outputRef} className="terminal-scrollbar min-h-0 flex-1 overflow-auto px-4 py-3 font-mono text-xs leading-5">
          {visibleLines.map((line, lineIndex) => (
            <div key={`${line.id}-${lineIndex}`} className="min-h-5 whitespace-pre-wrap break-words">
              {line.segments.map((segment, segmentIndex) => (
                <span key={`${line.id}-${segmentIndex}`} className={segment.className}>
                  {segment.text}
                </span>
              ))}
            </div>
          ))}
          {latestSession?.status === "running" ? <span className="inline-block h-4 w-2 animate-pulse bg-green-300 align-middle" /> : null}
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center px-6 text-center text-sm leading-6 text-slate-500">
          命令运行后在这里显示输出。
        </div>
      )}
    </aside>
  )
}

function buildTerminalLines(sessions: TerminalSession[]) {
  const lines: TerminalLine[] = []
  for (const session of [...sessions].reverse()) {
    if (session.commandVisible !== false) {
      lines.push({
        id: `${session.id}:command`,
        segments: [
          { text: terminalPrompt(session), className: "text-cyan-300" },
          { text: session.commandLine, className: "text-slate-100" },
        ],
      })
    }
    let hasOutputLine = false
    for (const chunk of session.output) {
      if (!hasOutputLine) {
        lines.push({ id: `${session.id}:output`, segments: [] })
        hasOutputLine = true
      }
      appendChunkLines(
        lines,
        `${session.id}:${chunk.chunk_index}`,
        chunk.chunk,
        chunk.stream === "stderr" ? "text-red-300" : "text-slate-200",
      )
    }
  }
  return lines
}

function appendChunkLines(lines: TerminalLine[], idPrefix: string, chunk: string, className: string) {
  const parts = chunk.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n")
  for (let index = 0; index < parts.length; index += 1) {
    if (index > 0 || lines.length === 0) lines.push({ id: `${idPrefix}:${index}`, segments: [] })
    if (parts[index]) {
      lines[lines.length - 1].segments.push({ text: parts[index], className })
    }
  }
}

function terminalPrompt(session: TerminalSession) {
  const shell = session.shell.toLowerCase()
  if (shell.includes("powershell") || shell.includes("pwsh")) return `PS ${session.cwd}> `
  if (shell.includes("cmd")) return `${session.cwd}> `
  return `${session.cwd} $ `
}
