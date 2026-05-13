import type { AgentEvent, AgentRuntimeStatus, AskUserRequestedPayload, FrontendMessage, TerminalOutputDeltaPayload, TextFormat, TokenUsage, ToolCallCompletedPayload, ToolCallStartedPayload } from "@/features/chat/model/agentEvents"

export type InteractionOption = {
  id: string
  label: string
  description?: string
}

export type InteractionSelection = {
  interactionMessageId: string
  optionId: string
}

export type ChatMessage = {
  id: string
  role: "user" | "assistant" | "system"
  createdAt: string
  status: "sending" | "accepted" | "completed" | "streaming" | "failed"
  content: FrontendMessage
  clientMessageId?: string
  backendMessageId?: string | null
  interactionOptions?: InteractionOption[]
  selectedOptionId?: string
  agentInstanceId?: string
}

export type QueuedUserMessage = {
  id: string
  clientMessageId: string
  pendingMessageId: string
  text: string
  createdAt: string
  status: "queued" | "failed"
  errorMessage?: string
  agentInstanceId?: string
}

export type ToolActivity = {
  id: string
  toolCallId: string
  toolName: string
  title: string
  status: "running" | "completed" | "failed"
  startedAt: string
  completedAt?: string
  durationMs?: number
  argumentsPreview?: Record<string, unknown>
  resultPreview?: Record<string, unknown> | null
  errorMessage?: string
  terminalSessionId?: string
  agentInstanceId?: string
}

export type TerminalSession = {
  id: string
  terminalId?: string
  commandVisible?: boolean
  toolCallId: string
  commandLine: string
  cwd: string
  shell: string
  status: "running" | "completed" | "failed"
  output: TerminalOutputDeltaPayload[]
  exitCode?: number | null
  agentInstanceId?: string
}

export type PendingInteraction = AskUserRequestedPayload & {
  eventId: string
}

export type LlmStage = {
  status: "waiting" | "thinking" | "completed" | "failed"
  label: string
  modelAlias?: string
  startedAt?: string
  completedAt?: string
  durationMs?: number
  toolUseCount?: number
  errorMessage?: string
  tokenUsage?: TokenUsage
  contextWindowMax?: number
}

export type ExecutionIteration = {
  id: string
  index: number
  llm?: LlmStage
  tools: ToolActivity[]
  agentInstanceId?: string
}

export type ExecutionBlock = {
  id: string
  createdAt: string
  status: "waiting_llm" | "thinking" | "tool_running" | "completed" | "failed"
  iterations: ExecutionIteration[]
  agentInstanceId?: string
}

export type TimelineItem =
  | {
      id: string
      kind: "message"
      message: ChatMessage
    }
  | {
      id: string
      kind: "execution_block"
      block: ExecutionBlock
    }

export type ChatStateSnapshot = {
  taskId: string
  runStatus: AgentRuntimeStatus
  timeline: TimelineItem[]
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
