import type { AgentEvent, AskUserRequestedPayload, FrontendMessage, RunStatus, TerminalOutputDeltaPayload, TextFormat, ToolCallCompletedPayload, ToolCallStartedPayload } from "@/features/chat/model/agentEvents"

export type ChatMessage = {
  id: string
  role: "user" | "assistant" | "system"
  createdAt: string
  status: "completed" | "streaming" | "failed"
  content: FrontendMessage
}

export type ToolActivity = {
  id: string
  toolCallId: string
  toolName: string
  title: string
  status: "running" | "completed" | "failed"
  startedAt: string
  completedAt?: string
  argumentsPreview?: Record<string, unknown>
  resultPreview?: Record<string, unknown> | null
  errorMessage?: string
  terminalSessionId?: string
}

export type TerminalSession = {
  id: string
  toolCallId: string
  commandLine: string
  cwd: string
  shell: string
  status: "running" | "completed" | "failed"
  output: TerminalOutputDeltaPayload[]
  exitCode?: number | null
}

export type PendingInteraction = AskUserRequestedPayload & {
  eventId: string
}

export type ChatStateSnapshot = {
  taskId: string
  runStatus: RunStatus
  messages: ChatMessage[]
  activities: ToolActivity[]
  terminalSessions: TerminalSession[]
  pendingInteraction: PendingInteraction | null
  rawEvents: AgentEvent[]
}

export function makeTextMessage(id: string, text: string, text_format: TextFormat = "markdown"): ChatMessage {
  return {
    id,
    role: "assistant",
    createdAt: new Date().toISOString(),
    status: "completed",
    content: {
      text,
      text_format,
      channel: "web",
    },
  }
}

export type ToolStartedEventPayload = ToolCallStartedPayload
export type ToolCompletedEventPayload = ToolCallCompletedPayload
