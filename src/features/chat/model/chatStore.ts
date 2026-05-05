import { create } from "zustand"

import type { AgentEvent, AskUserRequestedPayload, LifecycleFrontendMessagePayload, TerminalOutputDeltaPayload, TerminalSessionCompletedPayload, TerminalSessionStartedPayload, ToolCallCompletedPayload, ToolCallStartedPayload } from "@/features/chat/model/agentEvents"
import type { ChatMessage, PendingInteraction, TerminalSession, ToolActivity } from "@/features/chat/model/chatTypes"

export type ChatStore = {
  taskId: string
  runStatus: string
  messages: ChatMessage[]
  activities: ToolActivity[]
  terminalSessions: TerminalSession[]
  pendingInteraction: PendingInteraction | null
  rawEvents: AgentEvent[]
  appendUserMessage: (text: string) => void
  appendAssistantMessage: (text: string) => void
  appendEvent: (event: AgentEvent) => void
  reset: () => void
}

const initialState = {
  taskId: "demo-task",
  runStatus: "created",
  messages: [] as ChatMessage[],
  activities: [] as ToolActivity[],
  terminalSessions: [] as TerminalSession[],
  pendingInteraction: null as PendingInteraction | null,
  rawEvents: [] as AgentEvent[],
}

export const useChatStore = create<ChatStore>((set) => ({
  ...initialState,
  appendUserMessage: (text) =>
    set((state) => ({
      ...state,
      messages: [
        ...state.messages,
        {
          id: `user-${crypto.randomUUID()}`,
          role: "user",
          createdAt: new Date().toISOString(),
          status: "completed",
          content: { text, text_format: "markdown", channel: "web" },
        },
      ],
    })),
  appendAssistantMessage: (text) =>
    set((state) => ({
      ...state,
      messages: [
        ...state.messages,
        {
          id: `assistant-${crypto.randomUUID()}`,
          role: "assistant",
          createdAt: new Date().toISOString(),
          status: "completed",
          content: { text, text_format: "markdown", channel: "web" },
        },
      ],
    })),
  appendEvent: (event) =>
    set((state) => reduceAgentEvent(state, event)),
  reset: () => set({ ...initialState }),
}))

function reduceAgentEvent(state: ChatStore, event: AgentEvent): ChatStore {
  const rawEvents = [...state.rawEvents, event].slice(-300)

  if (event.type === "run_status_changed") {
    const payload = event.payload as { status?: string }
    return { ...state, rawEvents, runStatus: payload.status ?? state.runStatus }
  }

  if (event.type === "lifecycle_frontend_message") {
    const payload = event.payload as LifecycleFrontendMessagePayload
    const message: ChatMessage = {
      id: event.event_id,
      role: "assistant",
      createdAt: event.created_at,
      status: payload.loop_control.decision === "fail" ? "failed" : "completed",
      content: payload.frontend_message,
    }
    return { ...state, rawEvents, messages: [...state.messages, message], runStatus: event.run_status ?? state.runStatus }
  }

  if (event.type === "ask_user_requested") {
    const payload = event.payload as AskUserRequestedPayload
    const pendingInteraction = { ...payload, eventId: event.event_id }
    const message: ChatMessage = {
      id: event.event_id,
      role: "assistant",
      createdAt: event.created_at,
      status: "completed",
      content: {
        text: payload.question.text,
        text_format: payload.question.text_format,
        channel: "web",
      },
    }
    return {
      ...state,
      rawEvents,
      pendingInteraction,
      messages: [...state.messages, message],
      runStatus: "paused",
    }
  }

  if (event.type === "tool_call_started") {
    const payload = event.payload as ToolCallStartedPayload
    const activity: ToolActivity = {
      id: event.event_id,
      toolCallId: payload.tool_call_id,
      toolName: payload.tool_name,
      title: payload.title,
      status: "running",
      startedAt: payload.started_at,
      argumentsPreview: payload.arguments_preview,
      terminalSessionId: payload.terminal_session_id,
    }
    return { ...state, rawEvents, activities: [activity, ...state.activities] }
  }

  if (event.type === "tool_call_completed") {
    const payload = event.payload as ToolCallCompletedPayload
    return {
      ...state,
      rawEvents,
      activities: state.activities.map((activity) =>
        activity.toolCallId === payload.tool_call_id
          ? {
              ...activity,
              status: payload.success ? "completed" : "failed",
              completedAt: event.created_at,
              resultPreview: payload.result_preview,
              errorMessage: payload.error?.message,
            }
          : activity,
      ),
    }
  }

  if (event.type === "terminal_session_started") {
    const payload = event.payload as TerminalSessionStartedPayload
    const session: TerminalSession = {
      id: payload.terminal_session_id,
      toolCallId: payload.tool_call_id,
      commandLine: payload.command_line,
      cwd: payload.cwd,
      shell: payload.shell,
      status: "running",
      output: [],
    }
    return { ...state, rawEvents, terminalSessions: [session, ...state.terminalSessions] }
  }

  if (event.type === "terminal_output_delta") {
    const payload = event.payload as TerminalOutputDeltaPayload
    return {
      ...state,
      rawEvents,
      terminalSessions: state.terminalSessions.map((session) =>
        session.id === payload.terminal_session_id
          ? { ...session, output: [...session.output, payload].slice(-2000) }
          : session,
      ),
    }
  }

  if (event.type === "terminal_session_completed") {
    const payload = event.payload as TerminalSessionCompletedPayload
    return {
      ...state,
      rawEvents,
      terminalSessions: state.terminalSessions.map((session) =>
        session.id === payload.terminal_session_id
          ? { ...session, status: payload.exit_code === 0 ? "completed" : "failed", exitCode: payload.exit_code }
          : session,
      ),
    }
  }

  return { ...state, rawEvents }
}
