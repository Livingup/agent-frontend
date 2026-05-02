import { useCallback, useEffect, useRef } from "react"

import { Composer } from "@/features/chat/components/Composer"
import { MessageList } from "@/features/chat/components/MessageList"
import { TerminalPanel } from "@/features/chat/components/TerminalPanel"
import { WorkspaceTree } from "@/features/chat/components/WorkspaceTree"
import { mockAgentEvents } from "@/features/chat/model/mockEvents"
import { useChatStore } from "@/features/chat/model/chatStore"

export function ChatPage() {
  const timerRef = useRef<number | null>(null)
  const messages = useChatStore((state) => state.messages)
  const activities = useChatStore((state) => state.activities)
  const terminalSessions = useChatStore((state) => state.terminalSessions)
  const pendingInteraction = useChatStore((state) => state.pendingInteraction)
  const runStatus = useChatStore((state) => state.runStatus)
  const appendEvent = useChatStore((state) => state.appendEvent)
  const reset = useChatStore((state) => state.reset)

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current)
      timerRef.current = null
    }
  }, [])

  useEffect(() => clearTimer, [clearTimer])

  const runMockStream = useCallback(() => {
    clearTimer()
    reset()
    let index = 0
    timerRef.current = window.setInterval(() => {
      const event = mockAgentEvents[index]
      if (!event) {
        clearTimer()
        return
      }
      appendEvent(event)
      index += 1
    }, 520)
  }, [appendEvent, clearTimer, reset])

  return (
    <div className="grid h-full min-h-0 grid-cols-[250px_minmax(0,1fr)_390px] bg-[#f5efe5]">
      <WorkspaceTree />

      <section className="flex min-h-0 flex-col border-r border-stone-300/80 bg-[#f7f1e8] text-stone-950">
        <header className="flex h-10 shrink-0 items-center justify-between border-b border-stone-300/70 px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold">research_assistant</span>
            <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
              <span className="size-1.5 rounded-full bg-emerald-600" />
              {runStatus === "running" ? "运行中" : runStatus === "paused" ? "等待中" : "就绪"}
            </span>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-stone-400">
            <span>消息 {messages.length}</span>
            <span>工具 {activities.length}</span>
            <span>终端 {terminalSessions.length}</span>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col px-5 py-3">
          <MessageList messages={messages} activities={activities} pendingInteraction={pendingInteraction} />
          <Composer onRunMock={runMockStream} onReset={() => { clearTimer(); reset() }} />
        </div>
      </section>

      <TerminalPanel sessions={terminalSessions} />
    </div>
  )
}
