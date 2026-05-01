import { useCallback, useEffect, useRef } from "react"

import { ActivityTimeline } from "@/features/chat/components/ActivityTimeline"
import { Composer } from "@/features/chat/components/Composer"
import { MessageList } from "@/features/chat/components/MessageList"
import { TerminalPanel } from "@/features/chat/components/TerminalPanel"
import { mockAgentEvents } from "@/features/chat/model/mockEvents"
import { useChatStore } from "@/features/chat/model/chatStore"
import { Badge } from "@/shared/components/Badge"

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
    <div className="flex h-full min-h-0 flex-col gap-5 px-6 py-5">
      <header className="flex shrink-0 items-start justify-between gap-5">
        <div>
          <div className="mb-3 flex items-center gap-2">
            <Badge tone="blue">Tool-centric Chat</Badge>
            <Badge tone={runStatus === "paused" ? "amber" : runStatus === "running" ? "green" : "slate"}>{runStatus}</Badge>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">AI 对话工作台</h1>
          <p className="mt-2 max-w-4xl text-sm leading-6 text-slate-400">
            主链路以完整工具调用事件、生命周期消息和独立终端流为中心；不会渲染半个 tool_use，也不会把命令输出塞入 Markdown 聊天气泡。
          </p>
        </div>
        <div className="grid grid-cols-3 gap-3 text-center text-xs text-slate-400">
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
            <div className="text-lg font-semibold text-slate-100">{messages.length}</div>
            消息
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
            <div className="text-lg font-semibold text-slate-100">{activities.length}</div>
            工具
          </div>
          <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3">
            <div className="text-lg font-semibold text-slate-100">{terminalSessions.length}</div>
            终端
          </div>
        </div>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1.3fr)_390px_520px] gap-5">
        <section className="flex min-h-0 flex-col gap-4">
          <MessageList messages={messages} pendingInteraction={pendingInteraction} />
          <Composer onRunMock={runMockStream} onReset={() => { clearTimer(); reset() }} />
        </section>
        <ActivityTimeline activities={activities} />
        <TerminalPanel sessions={terminalSessions} />
      </div>
    </div>
  )
}
