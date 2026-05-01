import { Terminal } from "lucide-react"

import type { TerminalSession } from "@/features/chat/model/chatTypes"
import { Badge } from "@/shared/components/Badge"

export function TerminalPanel({ sessions }: { sessions: TerminalSession[] }) {
  const activeSession = sessions[0]

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-3xl border border-white/10 bg-black/55 shadow-glow">
      <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
          <Terminal size={17} />
          终端输出
        </div>
        {activeSession ? <Badge tone={activeSession.status === "running" ? "amber" : activeSession.status === "failed" ? "red" : "green"}>{activeSession.status}</Badge> : null}
      </div>

      {activeSession ? (
        <>
          <div className="border-b border-white/10 bg-white/[0.03] px-4 py-3">
            <div className="truncate font-mono text-xs text-green-200">{activeSession.commandLine}</div>
            <div className="mt-1 truncate font-mono text-[11px] text-slate-500">{activeSession.cwd} · {activeSession.shell}</div>
          </div>
          <div className="terminal-scrollbar min-h-0 flex-1 overflow-auto p-4 font-mono text-xs leading-5">
            {activeSession.output.map((chunk) => (
              <span key={`${chunk.terminal_session_id}-${chunk.chunk_index}`} className={chunk.stream === "stderr" ? "text-red-300" : "text-slate-200"}>
                {chunk.chunk}
              </span>
            ))}
            {activeSession.status === "running" ? <span className="ml-1 inline-block h-4 w-2 animate-pulse bg-green-300 align-middle" /> : null}
          </div>
        </>
      ) : (
        <div className="flex flex-1 items-center justify-center px-6 text-center text-sm leading-6 text-slate-500">
          命令工具启动后，右侧终端会通过 terminal_session_id 独立接收输出流。
        </div>
      )}
    </div>
  )
}
