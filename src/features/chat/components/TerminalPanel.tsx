import { FitAddon } from "@xterm/addon-fit"
import { Terminal as XtermTerminal } from "@xterm/xterm"
import "@xterm/xterm/css/xterm.css"
import clsx from "clsx"
import { Terminal } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"

import type { TerminalSession } from "@/features/chat/model/chatTypes"
import {
  buildTerminalPanes,
  buildTerminalPlaybackChunks,
  TERMINAL_SCROLLBACK_LINE_LIMIT,
  terminalPaneStatusLabel,
  terminalPaneTitle,
  type TerminalPane,
} from "@/features/chat/components/terminalXtermPresentation"

const XTERM_THEME = {
  background: "#0d0f10",
  foreground: "#e2e8f0",
  cursor: "#86efac",
  black: "#0f172a",
  red: "#f87171",
  green: "#86efac",
  yellow: "#fde047",
  blue: "#60a5fa",
  magenta: "#c084fc",
  cyan: "#67e8f9",
  white: "#e2e8f0",
  brightBlack: "#64748b",
  brightRed: "#fca5a5",
  brightGreen: "#bbf7d0",
  brightYellow: "#fef08a",
  brightBlue: "#93c5fd",
  brightMagenta: "#d8b4fe",
  brightCyan: "#a5f3fc",
  brightWhite: "#f8fafc",
}

type XtermRuntime = {
  terminal: XtermTerminal
  fitAddon: FitAddon
  /** 已写入 xterm 的回放片段 ID，避免 terminal.output.delta 到达时重复写入历史。 */
  writtenChunkIds: Set<string>
}

/**
 * Agent 终端观察面板。
 *
 * 该组件只负责展示 Agent 通过后端终端工具执行命令后的实时输出：
 * - xterm.js 负责解析 ANSI 颜色、清行、回车覆盖等真实终端控制序列。
 * - UI 按 terminal_id 提供多终端 tab，避免多个 Agent 终端输出混在一起。
 * - disableStdin=true，明确不提供用户直接输入命令能力，终端输入仍只能由 Agent 工具链触发。
 */
export function TerminalPanel({ sessions }: { sessions: TerminalSession[] }) {
  const panes = useMemo(() => buildTerminalPanes(sessions), [sessions])
  const [activeTerminalId, setActiveTerminalId] = useState<string | null>(null)
  const [unreadTerminalIds, setUnreadTerminalIds] = useState<Set<string>>(() => new Set())
  const activeTerminalIdRef = useRef<string | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const activeTerminalHostRef = useRef<HTMLDivElement | null>(null)
  const runtimeByTerminalIdRef = useRef<Map<string, XtermRuntime>>(new Map())

  const activePane = useMemo(() => {
    if (panes.length === 0) return null
    return panes.find((pane) => pane.terminalId === activeTerminalId) ?? panes[0]
  }, [activeTerminalId, panes])

  const activeRuntime = activePane ? runtimeByTerminalIdRef.current.get(activePane.terminalId) ?? null : null

  useEffect(() => {
    activeTerminalIdRef.current = activePane?.terminalId ?? null
  }, [activePane?.terminalId])

  useEffect(() => {
    if (panes.length === 0) {
      setActiveTerminalId(null)
      return
    }
    if (activeTerminalId && panes.some((pane) => pane.terminalId === activeTerminalId)) return
    setActiveTerminalId(panes[0].terminalId)
  }, [activeTerminalId, panes])

  useEffect(() => {
    const paneIds = new Set(panes.map((pane) => pane.terminalId))
    const unreadTerminalIdsToAdd = new Set<string>()

    for (const pane of panes) {
      const runtime = ensureXtermRuntime(pane.terminalId, runtimeByTerminalIdRef.current)
      const chunks = buildTerminalPlaybackChunks(pane)
      const currentChunkIds = new Set(chunks.map((chunk) => chunk.id))
      pruneWrittenChunkIds(runtime.writtenChunkIds, currentChunkIds)
      let wroteNewChunk = false
      for (const chunk of chunks) {
        if (runtime.writtenChunkIds.has(chunk.id)) continue
        runtime.terminal.write(chunk.text)
        runtime.writtenChunkIds.add(chunk.id)
        wroteNewChunk = true
      }
      if (wroteNewChunk && pane.terminalId !== activeTerminalIdRef.current) {
        unreadTerminalIdsToAdd.add(pane.terminalId)
      }
    }

    const runtimeMap = runtimeByTerminalIdRef.current
    for (const terminalId of Array.from(runtimeMap.keys())) {
      if (paneIds.has(terminalId)) continue
      runtimeMap.get(terminalId)?.terminal.dispose()
      runtimeMap.delete(terminalId)
    }

    setUnreadTerminalIds((current) => {
      const next = new Set(Array.from(current).filter((terminalId) => paneIds.has(terminalId)))
      for (const terminalId of unreadTerminalIdsToAdd) {
        next.add(terminalId)
      }
      return setsAreEqual(current, next) ? current : next
    })
  }, [activeTerminalId, panes])

  useEffect(() => {
    const host = activeTerminalHostRef.current
    if (!host || !activePane) return
    const runtime = ensureXtermRuntime(activePane.terminalId, runtimeByTerminalIdRef.current)
    if (runtime.terminal.element) {
      host.replaceChildren(runtime.terminal.element)
    } else {
      host.replaceChildren()
      runtime.terminal.open(host)
    }
    requestAnimationFrame(() => fitAndScrollToBottom(runtime))
    setUnreadTerminalIds((current) => {
      if (!current.has(activePane.terminalId)) return current
      const next = new Set(current)
      next.delete(activePane.terminalId)
      return next
    })
  }, [activePane?.terminalId])

  useEffect(() => {
    if (!activeRuntime) return
    requestAnimationFrame(() => fitAndScrollToBottom(activeRuntime))
  }, [activeRuntime, sessions])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    const resizeObserver = new ResizeObserver(() => {
      const runtime = activeTerminalIdRef.current ? runtimeByTerminalIdRef.current.get(activeTerminalIdRef.current) : null
      if (runtime) fitAndScrollToBottom(runtime)
    })
    resizeObserver.observe(viewport)
    return () => resizeObserver.disconnect()
  }, [])

  useEffect(() => {
    return () => {
      for (const runtime of runtimeByTerminalIdRef.current.values()) {
        runtime.terminal.dispose()
      }
      runtimeByTerminalIdRef.current.clear()
    }
  }, [])

  const handleSelectPane = useCallback((pane: TerminalPane) => {
    setActiveTerminalId(pane.terminalId)
  }, [])

  return (
    <aside className="flex h-full min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-[#0d0f10] text-slate-100">
      <div className="flex shrink-0 flex-col border-b border-white/10">
        <div className="flex h-10 items-center justify-between px-4">
          <div className="flex min-w-0 items-center gap-2 font-mono text-xs font-semibold text-slate-100">
            <Terminal size={17} />
            <span className="truncate">Agent 终端</span>
          </div>
          {activePane ? <span className={statusClassName(activePane)}>{terminalPaneStatusLabel(activePane)}</span> : null}
        </div>

        {panes.length > 0 ? (
          <div className="terminal-scrollbar flex gap-1 overflow-x-auto px-2 pb-2">
            {panes.map((pane) => {
              const isActive = activePane?.terminalId === pane.terminalId
              const hasUnread = unreadTerminalIds.has(pane.terminalId)
              return (
                <button
                  key={pane.terminalId}
                  type="button"
                  onClick={() => handleSelectPane(pane)}
                  className={clsx(
                    "flex max-w-[220px] shrink-0 items-center gap-2 rounded-md border px-3 py-1.5 text-left font-mono text-[11px] transition",
                    isActive
                      ? "border-cyan-400/70 bg-cyan-400/12 text-cyan-100"
                      : "border-white/10 bg-white/[0.03] text-slate-400 hover:border-white/20 hover:bg-white/[0.06] hover:text-slate-200",
                    pane.hasFailure && !isActive ? "border-red-400/40 text-red-200" : null,
                  )}
                  title={`${terminalPaneTitle(pane)}\n${pane.latestSession.cwd}`}
                >
                  <span className={clsx("h-2 w-2 shrink-0 rounded-full", paneDotClassName(pane, hasUnread))} />
                  <span className="truncate">{terminalPaneTitle(pane)}</span>
                  <span className="shrink-0 rounded bg-white/10 px-1 text-[10px] text-slate-300">{pane.sessions.length}</span>
                </button>
              )
            })}
          </div>
        ) : null}
      </div>

      {activePane ? (
        <div ref={viewportRef} className="min-h-0 flex-1 overflow-hidden px-2 py-2">
          <div ref={activeTerminalHostRef} className="h-full min-h-0 overflow-hidden rounded-lg border border-white/10 bg-[#0d0f10] p-2" />
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center px-6 text-center text-sm leading-6 text-slate-500">
          Agent 执行命令后，会在这里以终端 UI 显示输出。
        </div>
      )}
    </aside>
  )
}

function ensureXtermRuntime(terminalId: string, runtimeByTerminalId: Map<string, XtermRuntime>): XtermRuntime {
  const existingRuntime = runtimeByTerminalId.get(terminalId)
  if (existingRuntime) return existingRuntime

  const terminal = new XtermTerminal({
    allowProposedApi: false,
    convertEol: true,
    cursorBlink: false,
    disableStdin: true,
    fontFamily: "JetBrains Mono, Cascadia Code, Consolas, ui-monospace, SFMono-Regular, Menlo, Monaco, monospace",
    fontSize: 12,
    lineHeight: 1.45,
    scrollback: TERMINAL_SCROLLBACK_LINE_LIMIT,
    theme: XTERM_THEME,
  })
  const fitAddon = new FitAddon()
  terminal.loadAddon(fitAddon)

  const runtime: XtermRuntime = { terminal, fitAddon, writtenChunkIds: new Set() }
  runtimeByTerminalId.set(terminalId, runtime)
  return runtime
}

function fitAndScrollToBottom(runtime: XtermRuntime) {
  try {
    runtime.fitAddon.fit()
  } catch {
    // xterm 在 DOM 尚未完成布局时 fit 可能失败；下一次 resize / session 更新会再次触发 fit。
  }
  runtime.terminal.scrollToBottom()
}

function statusClassName(pane: TerminalPane): string {
  if (pane.isRunning) return "text-xs font-medium text-emerald-300"
  if (pane.hasFailure) return "text-xs font-medium text-red-300"
  return "text-xs font-medium text-slate-400"
}

function paneDotClassName(pane: TerminalPane, hasUnread: boolean): string {
  if (hasUnread) return "bg-cyan-300 shadow-[0_0_8px_rgba(103,232,249,0.9)]"
  if (pane.isRunning) return "animate-pulse bg-emerald-300"
  if (pane.hasFailure) return "bg-red-400"
  return "bg-slate-500"
}

function setsAreEqual(left: Set<string>, right: Set<string>): boolean {
  if (left.size !== right.size) return false
  for (const item of left) {
    if (!right.has(item)) return false
  }
  return true
}

function pruneWrittenChunkIds(writtenChunkIds: Set<string>, currentChunkIds: Set<string>) {
  for (const chunkId of Array.from(writtenChunkIds)) {
    if (!currentChunkIds.has(chunkId)) writtenChunkIds.delete(chunkId)
  }
}
