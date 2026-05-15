import type { TerminalSession } from "@/features/chat/model/chatTypes"

/** 每个 Agent 终端在前端最多保留和显示的输出行数，超出后丢弃最早历史。 */
export const TERMINAL_SCROLLBACK_LINE_LIMIT = 1000

const ANSI_RESET = "\x1b[0m"
const ANSI_DIM = "\x1b[2m"
const ANSI_BOLD = "\x1b[1m"
const ANSI_CYAN = "\x1b[36m"
const ANSI_YELLOW = "\x1b[33m"
const ANSI_BRIGHT_BLACK = "\x1b[90m"
const ANSI_BRIGHT_WHITE = "\x1b[97m"

export type TerminalPane = {
  /** 稳定业务终端 ID；缺失时使用 session id 兜底，保证 UI tab 有稳定业务键。 */
  terminalId: string
  /** 当前终端最近一次命令会话，用于 tab 状态、cwd、shell 和标题展示。 */
  latestSession: TerminalSession
  /** 同一终端内按时间从旧到新的命令会话列表。 */
  sessions: TerminalSession[]
  /** 当前终端是否仍有 Agent 命令在运行。 */
  isRunning: boolean
}

export type TerminalPlaybackChunk = {
  /** 同一终端内用于 xterm 增量回放去重的稳定片段 ID。 */
  id: string
  /** 写入 xterm 的内容，可能是命令头或 stdout/stderr/pty 输出。 */
  text: string
}

/**
 * 将 scene 内的命令 session 按后端 terminal_id 聚合为终端面板 tab。
 *
 * chatStore 中 terminalSessions 采用“最新 session 在前”的顺序保存；xterm 回放需要按时间
 * 从旧到新写入，因此这里会在每个 terminal 分组内恢复为旧→新的业务顺序。
 */
export function buildTerminalPanes(sessions: TerminalSession[]): TerminalPane[] {
  const paneByTerminalId = new Map<string, TerminalSession[]>()

  for (const session of sessions) {
    const terminalId = terminalSessionKey(session)
    const terminalSessions = paneByTerminalId.get(terminalId) ?? []
    terminalSessions.push(session)
    paneByTerminalId.set(terminalId, terminalSessions)
  }

  return Array.from(paneByTerminalId.entries()).map(([terminalId, terminalSessions]) => {
    const sessionsNewestFirst = [...terminalSessions]
    const latestSession = sessionsNewestFirst[0]
    const sessionsOldestFirst = [...sessionsNewestFirst].reverse()
    return {
      terminalId,
      latestSession,
      sessions: sessionsOldestFirst,
      isRunning: sessionsNewestFirst.some((session) => session.status === "running"),
    }
  })
}

/**
 * 将某个终端下的命令会话转换为可顺序写入 xterm 的片段。
 *
 * 这里不解析 ANSI，而是保留命令原始输出给 xterm 解释；PTY/ConPTY 输出已经包含真实
 * prompt 和命令回显，因此仅在非 PTY 输出时补充 Agent 命令行。
 */
export function buildTerminalPlaybackChunks(pane: TerminalPane): TerminalPlaybackChunk[] {
  const chunks: TerminalPlaybackChunk[] = []

  for (const session of pane.sessions) {
    let shouldStripLeadingCommandEcho = session.output.some((outputChunk) => outputChunk.stream === "pty")
    if (session.commandVisible !== false) {
      chunks.push({ id: `${session.id}:command`, text: formatAgentCommandBlock(session) })
    }

    for (const outputChunk of session.output) {
      let text = normalizeTerminalNewlines(outputChunk.chunk)
      if (shouldStripLeadingCommandEcho && outputChunk.stream === "pty") {
        const strippedText = stripLeadingCommandEcho(text, session.commandLine)
        shouldStripLeadingCommandEcho = strippedText === text
        text = strippedText
      }
      if (!text) continue
      chunks.push({
        id: `${session.id}:output:${outputChunk.chunk_index}`,
        text,
      })
    }
  }

  return chunks
}

/** 生成终端 tab 的人类可读标题，优先显示后端真实 terminal_id。 */
export function terminalPaneTitle(pane: TerminalPane): string {
  return pane.terminalId
}

/** 生成终端 tab 的状态文案，表达该 terminal 最近业务状态。 */
export function terminalPaneStatusLabel(pane: TerminalPane): string {
  if (pane.isRunning) return "running"
  return pane.latestSession.status
}

function terminalSessionKey(session: TerminalSession): string {
  return session.terminalId ?? session.id
}

function normalizeTerminalNewlines(text: string): string {
  return text.replace(/\r?\n/g, "\r\n")
}

function stripLeadingCommandEcho(text: string, commandLine: string): string {
  const expectedCommandLine = escapeControlCharacters(commandLine).trim()
  if (!expectedCommandLine) return text
  const expectedCommandLineForCompare = normalizeCommandEchoForCompare(expectedCommandLine)
  let offset = 0
  let joinedLeadingText = ""

  for (let lineCount = 0; offset < text.length && lineCount < 20; lineCount += 1) {
    const rest = text.slice(offset)
    const newlineMatch = rest.match(/\r\n|\r|\n/)
    const nextOffset = newlineMatch ? offset + newlineMatch.index! + newlineMatch[0].length : text.length
    joinedLeadingText += text.slice(offset, nextOffset).replace(/\r\n|\r|\n/g, "")

    const leadingText = stripAnsi(joinedLeadingText).trim()
    const leadingTextForCompare = normalizeCommandEchoForCompare(leadingText)
    if (
      leadingText === expectedCommandLine ||
      leadingText.endsWith(expectedCommandLine) ||
      leadingTextForCompare === expectedCommandLineForCompare ||
      leadingTextForCompare.endsWith(expectedCommandLineForCompare)
    ) {
      return text.slice(nextOffset)
    }

    offset = nextOffset
    if (!newlineMatch) break
  }

  return text
}

function formatAgentCommandBlock(session: TerminalSession): string {
  const prompt = terminalPrompt(session)
  return `${ANSI_CYAN}${ANSI_BOLD}${prompt}${ANSI_RESET}${highlightCommandLine(session.commandLine)}\r\n`
}

function highlightCommandLine(commandLine: string): string {
  const safeCommandLine = escapeControlCharacters(commandLine)
  const tokens = safeCommandLine.match(/\s+|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|\S+/g) ?? [safeCommandLine]
  let commandTokenHighlighted = false

  return tokens
    .map((token) => {
      if (!token) return ""
      if (/^\s+$/.test(token)) return token
      if (/^['\"]/.test(token)) return `${ANSI_CYAN}${token}${ANSI_RESET}`
      if (/^\$[\w:]+/.test(token)) return `${ANSI_YELLOW}${token}${ANSI_RESET}`
      if (/^-{1,2}[\w-]+/.test(token)) return `${ANSI_DIM}${token}${ANSI_RESET}`
      if (!commandTokenHighlighted) {
        commandTokenHighlighted = true
        return `${ANSI_YELLOW}${ANSI_BOLD}${token}${ANSI_RESET}`
      }
      if (looksLikePath(token)) return `${ANSI_BRIGHT_WHITE}${token}${ANSI_RESET}`
      return `${ANSI_BRIGHT_WHITE}${token}${ANSI_RESET}`
    })
    .join("")
}

function looksLikePath(token: string): boolean {
  return /^[A-Za-z]:[\\/]/.test(token) || token.includes("/") || token.includes("\\\\") || token.startsWith(".")
}

function terminalPrompt(session: TerminalSession) {
  const shell = session.shell.toLowerCase()
  if (shell.includes("powershell") || shell.includes("pwsh")) return `PS ${session.cwd}> `
  if (shell.includes("cmd")) return `${session.cwd}> `
  return `${session.cwd} $ `
}

function escapeControlCharacters(text: string): string {
  return text.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "")
}

function stripAnsi(text: string): string {
  return text.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
}

function normalizeCommandEchoForCompare(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}
