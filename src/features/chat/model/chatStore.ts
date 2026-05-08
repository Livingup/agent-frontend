import { create } from "zustand"

import type {
  AgentEvent,
  AskUserRequestedPayload,
  LifecycleFrontendMessagePayload,
  LlmRequestCompletedPayload,
  LlmRequestFailedPayload,
  LlmRequestStartedPayload,
  TerminalOutputDeltaPayload,
  TerminalSessionCompletedPayload,
  TerminalSessionStartedPayload,
  ToolCallCompletedPayload,
  ToolCallFailedPayload,
  ToolCallProgressPayload,
  ToolCallStartedPayload,
  UserMessageAcceptedPayload,
} from "@/features/chat/model/agentEvents"
import type { ChatMessage, ExecutionBlock, ExecutionIteration, InteractionSelection, PendingInteraction, TerminalSession, TimelineItem, ToolActivity } from "@/features/chat/model/chatTypes"

export type ChatStore = {
  taskId: string
  runStatus: string
  rootAgentInstanceId: string | null
  timeline: TimelineItem[]
  messages: ChatMessage[]
  activities: ToolActivity[]
  terminalSessions: TerminalSession[]
  pendingInteraction: PendingInteraction | null
  rawEvents: AgentEvent[]
  streamId: string | null
  lastSeq: number
  appendUserMessage: (text: string, clientMessageId: string, interactionSelection?: InteractionSelection) => void
  appendAssistantMessage: (text: string) => void
  setStreamId: (streamId: string | null) => void
  setRootAgentInstanceId: (rootAgentInstanceId: string | null) => void
  appendEvent: (event: AgentEvent) => void
  reset: () => void
}

const initialState = {
  taskId: "",
  runStatus: "created",
  rootAgentInstanceId: null as string | null,
  timeline: [] as TimelineItem[],
  messages: [] as ChatMessage[],
  activities: [] as ToolActivity[],
  terminalSessions: [] as TerminalSession[],
  pendingInteraction: null as PendingInteraction | null,
  rawEvents: [] as AgentEvent[],
  streamId: null as string | null,
  lastSeq: 0,
}

export const useChatStore = create<ChatStore>((set) => ({
  ...initialState,
  appendUserMessage: (text, clientMessageId, interactionSelection) =>
    set((state) => {
      const appended = appendMessage(state, {
        id: `user-${clientMessageId}`,
        role: "user",
        createdAt: new Date().toISOString(),
        status: "sending",
        content: { text, text_format: "markdown", channel: "web" },
        clientMessageId,
        agentInstanceId: state.rootAgentInstanceId ?? undefined,
      })
      if (!interactionSelection) {
        return { ...state, ...appended, pendingInteraction: null }
      }
      const markSelected = (message: ChatMessage): ChatMessage =>
        message.id === interactionSelection.interactionMessageId
          ? { ...message, selectedOptionId: interactionSelection.optionId }
          : message
      return {
        ...state,
        ...appended,
        messages: appended.messages.map(markSelected),
        timeline: appended.timeline.map((item) =>
          item.kind === "message"
            ? { ...item, message: markSelected(item.message) }
            : item,
        ),
        pendingInteraction: null,
      }
    }),
  appendAssistantMessage: (text) =>
    set((state) => ({
      ...state,
      ...appendMessage(state, {
        id: `assistant-${crypto.randomUUID()}`,
        role: "assistant",
        createdAt: new Date().toISOString(),
        status: "completed",
        content: { text, text_format: "markdown", channel: "web" },
      }),
    })),
  setStreamId: (streamId) => set((state) => ({ ...state, streamId })),
  setRootAgentInstanceId: (rootAgentInstanceId) =>
    set((state) => ({ ...state, rootAgentInstanceId })),
  appendEvent: (event) =>
    set((state) => reduceAgentEvent(state, event)),
  reset: () => set({ ...initialState }),
}))

function reduceAgentEvent(state: ChatStore, event: AgentEvent): ChatStore {
  if (event.seq <= state.lastSeq) return state
  const rawEvents = [...state.rawEvents, event].slice(-300)
  const baseState = { ...state, rawEvents, lastSeq: event.seq, streamId: event.stream_id }
  const metadataAgentInstanceId = (event.metadata as Record<string, unknown>).agent_instance_id
  const eventAgentInstanceId =
    typeof metadataAgentInstanceId === "string" && metadataAgentInstanceId.length > 0
      ? metadataAgentInstanceId
      : state.rootAgentInstanceId ?? undefined

  if (event.metadata.task_id && event.metadata.task_id !== state.taskId) {
    baseState.taskId = event.metadata.task_id
  }

  if (event.type === "agent.task.started") {
    return { ...baseState, runStatus: "running" }
  }

  if (event.type === "agent.task.paused") {
    return { ...baseState, runStatus: "paused" }
  }

  if (event.type === "agent.task.completed") {
    return completeAllExecutionBlocks({ ...baseState, runStatus: "completed" })
  }

  if (event.type === "agent.task.failed") {
    return completeAllExecutionBlocks({ ...baseState, runStatus: "failed" }, "failed")
  }

  if (event.type === "agent.task.cancelled") {
    return completeAllExecutionBlocks({ ...baseState, runStatus: "cancelled" }, "failed")
  }

  if (event.type === "user.message.accepted") {
    const payload = event.payload as UserMessageAcceptedPayload
    return confirmUserMessage(baseState, payload, event)
  }

  if (event.type === "agent.lifecycle.message") {
    const payload = event.payload as LifecycleFrontendMessagePayload
    const message: ChatMessage = {
      id: event.message_id,
      role: "assistant",
      createdAt: event.created_at,
      status: payload.loop_control.decision === "fail" ? "failed" : "completed",
      content: payload.frontend_message,
      agentInstanceId: eventAgentInstanceId,
    }
    return appendMessage(closeAgentExecutionBlock(baseState, eventAgentInstanceId), message)
  }

  if (event.type === "agent.interaction.requested") {
    const payload = event.payload as AskUserRequestedPayload
    const pendingInteraction = { ...payload, eventId: event.message_id }
    const message: ChatMessage = {
      id: event.message_id,
      role: "assistant",
      createdAt: event.created_at,
      status: "completed",
      content: {
        text: payload.question.text,
        text_format: payload.question.text_format,
        channel: "web",
      },
      interactionOptions: payload.options,
      agentInstanceId: eventAgentInstanceId,
    }
    return { ...appendMessage(closeAgentExecutionBlock(baseState, eventAgentInstanceId), message), pendingInteraction, runStatus: "paused" }
  }

  if (event.type === "llm.request.started") {
    return updateCurrentIteration(baseState, eventAgentInstanceId, (iteration) => ({
      ...iteration,
      llm: {
        status: "waiting",
        label: "等待 LLM 回复...",
        modelAlias: (event.payload as LlmRequestStartedPayload).model_alias,
        startedAt: event.created_at,
      },
    }), "waiting_llm")
  }

  if (event.type === "llm.request.attempt.started") {
    return updateCurrentIteration(baseState, eventAgentInstanceId, (iteration) => {
      if (iteration.llm?.status === "completed" || iteration.llm?.status === "failed") {
        return iteration
      }
      return {
        ...iteration,
        llm: iteration.llm
          ? { ...iteration.llm, status: "thinking", label: "思考中..." }
          : { status: "thinking", label: "思考中...", startedAt: event.created_at },
      }
    }, "thinking")
  }

  if (event.type === "llm.thinking.received") {
    return updateCurrentIteration(baseState, eventAgentInstanceId, (iteration) => {
      if (iteration.llm?.status === "completed" || iteration.llm?.status === "failed") {
        return iteration
      }
      return {
        ...iteration,
        llm: iteration.llm
          ? { ...iteration.llm, status: "thinking", label: "思考中..." }
          : { status: "thinking", label: "思考中...", startedAt: event.created_at },
      }
    }, "thinking")
  }

  if (event.type === "llm.request.completed") {
    const payload = event.payload as LlmRequestCompletedPayload
    return updateCurrentIteration(baseState, eventAgentInstanceId, (iteration) => ({
      ...iteration,
      llm: {
        ...(iteration.llm ?? { label: "思考完成" }),
        status: "completed",
        label: "思考完成",
        completedAt: event.created_at,
        durationMs: payload.duration_ms,
        toolUseCount: payload.tool_use_part_count,
        modelAlias: payload.model_alias,
      },
    }), payload.tool_use_part_count > 0 ? "tool_running" : "completed")
  }

  if (event.type === "llm.request.failed") {
    const payload = event.payload as LlmRequestFailedPayload
    return updateCurrentIteration(baseState, eventAgentInstanceId, (iteration) => ({
      ...iteration,
      llm: {
        ...(iteration.llm ?? { label: "LLM 请求失败" }),
        status: "failed",
        label: "LLM 请求失败",
        completedAt: event.created_at,
        errorMessage: payload.error_message,
      },
    }), "failed")
  }

  if (event.type === "tool.call.started") {
    const payload = event.payload as ToolCallStartedPayload
    const activity: ToolActivity = {
      id: event.message_id,
      toolCallId: payload.tool_call_id,
      toolName: payload.tool_name,
      title: payload.title ?? payload.tool_name,
      status: "running",
      startedAt: event.created_at,
      argumentsPreview: payload.arguments_preview,
      terminalSessionId: payload.terminal_session_id,
      agentInstanceId: eventAgentInstanceId,
    }
    return appendToolActivity(baseState, activity, eventAgentInstanceId)
  }

  if (event.type === "tool.call.progress") {
    const payload = event.payload as ToolCallProgressPayload
    return updateToolActivity(baseState, payload.tool_call_id, { title: payload.message })
  }

  if (event.type === "tool.call.completed") {
    const payload = event.payload as ToolCallCompletedPayload
    return updateToolActivity(baseState, payload.tool_call_id, {
      status: payload.success ? "completed" : "failed",
      completedAt: event.created_at,
      durationMs: payload.duration_ms,
      resultPreview: payload.result_preview,
      errorMessage: payload.error_message ?? undefined,
    })
  }

  if (event.type === "tool.call.failed") {
    const payload = event.payload as ToolCallFailedPayload
    return updateToolActivity(baseState, payload.tool_call_id, {
      status: "failed",
      completedAt: event.created_at,
      durationMs: payload.duration_ms,
      errorMessage: payload.error_message,
    })
  }

  if (event.type === "terminal.session.started") {
    const payload = event.payload as TerminalSessionStartedPayload
    const session: TerminalSession = {
      id: payload.terminal_session_id,
      toolCallId: payload.tool_call_id,
      commandLine: payload.command_line,
      cwd: payload.cwd,
      shell: payload.shell,
      status: "running",
      output: [],
      agentInstanceId: eventAgentInstanceId,
    }
    return { ...baseState, terminalSessions: [session, ...state.terminalSessions] }
  }

  if (event.type === "terminal.output.delta") {
    const payload = event.payload as TerminalOutputDeltaPayload
    return {
      ...baseState,
      terminalSessions: state.terminalSessions.map((session) =>
        session.id === payload.terminal_session_id
          ? { ...session, output: [...session.output, payload].slice(-2000) }
          : session,
      ),
    }
  }

  if (event.type === "terminal.session.completed") {
    const payload = event.payload as TerminalSessionCompletedPayload
    return {
      ...baseState,
      terminalSessions: state.terminalSessions.map((session) =>
        session.id === payload.terminal_session_id
          ? { ...session, status: payload.exit_code === 0 ? "completed" : "failed", exitCode: payload.exit_code }
          : session,
      ),
    }
  }

  return baseState
}

function appendMessage(state: ChatStore, message: ChatMessage): ChatStore {
  return {
    ...state,
    messages: [...state.messages, message],
    timeline: [...state.timeline, { id: message.id, kind: "message", message }],
  }
}

function confirmUserMessage(state: ChatStore, payload: UserMessageAcceptedPayload, event: AgentEvent): ChatStore {
  const clientMessageId = payload.client_message_id ?? undefined
  let matched = false
  const messages = state.messages.map((message) => {
    if (clientMessageId && message.clientMessageId === clientMessageId) {
      matched = true
      return { ...message, status: "accepted" as const, backendMessageId: payload.user_message_id ?? null }
    }
    return message
  })
  let nextState = {
    ...state,
    messages,
    timeline: state.timeline.map((item) =>
      item.kind === "message" && clientMessageId && item.message.clientMessageId === clientMessageId
        ? { ...item, message: { ...item.message, status: "accepted" as const, backendMessageId: payload.user_message_id ?? null } }
        : item,
    ),
  }
  if (!matched) {
    nextState = appendMessage(nextState, {
      id: event.message_id,
      role: "user",
      createdAt: event.created_at,
      status: "accepted",
      content: { text: payload.text, text_format: "markdown", channel: "web" },
      clientMessageId,
      backendMessageId: payload.user_message_id ?? null,
    })
  }
  return nextState
}

function closeAgentExecutionBlock(state: ChatStore, agentInstanceId: string | undefined): ChatStore {
  const index = findLastExecutionBlockIndex(state.timeline, agentInstanceId)
  if (index < 0) return state
  const timeline = [...state.timeline]
  const item = timeline[index]
  if (item.kind !== "execution_block") return state
  if (item.block.status === "completed" || item.block.status === "failed") return state
  timeline[index] = { ...item, block: { ...item.block, status: "completed" } }
  return { ...state, timeline }
}

function completeAllExecutionBlocks(state: ChatStore, status: ExecutionBlock["status"] = "completed"): ChatStore {
  const timeline = state.timeline.map((item) => {
    if (item.kind !== "execution_block") return item
    if (item.block.status === "completed" || item.block.status === "failed") return item
    return { ...item, block: { ...item.block, status } }
  })
  return { ...state, timeline }
}

function updateCurrentIteration(
  state: ChatStore,
  agentInstanceId: string | undefined,
  updater: (iteration: ExecutionIteration) => ExecutionIteration,
  blockStatus: ExecutionBlock["status"],
): ChatStore {
  const { state: ensuredState, blockIndex, iterationIndex } = ensureCurrentIteration(state, agentInstanceId)
  const timeline = [...ensuredState.timeline]
  const item = timeline[blockIndex]
  if (item.kind !== "execution_block") return ensuredState
  const iterations = [...item.block.iterations]
  iterations[iterationIndex] = updater(iterations[iterationIndex])
  timeline[blockIndex] = { ...item, block: { ...item.block, status: blockStatus, iterations } }
  return { ...ensuredState, timeline }
}

function appendToolActivity(state: ChatStore, activity: ToolActivity, agentInstanceId: string | undefined): ChatStore {
  const { state: ensuredState, blockIndex, iterationIndex } = ensureCurrentIteration(state, agentInstanceId)
  const timeline = [...ensuredState.timeline]
  const item = timeline[blockIndex]
  if (item.kind !== "execution_block") return ensuredState
  const iterations = [...item.block.iterations]
  const iteration = iterations[iterationIndex]
  if (iteration.tools.some((tool) => tool.toolCallId === activity.toolCallId)) return ensuredState
  iterations[iterationIndex] = { ...iteration, tools: [...iteration.tools, activity] }
  timeline[blockIndex] = { ...item, block: { ...item.block, status: "tool_running", iterations } }
  return { ...ensuredState, activities: [activity, ...ensuredState.activities], timeline }
}

function updateToolActivity(state: ChatStore, toolCallId: string, patch: Partial<ToolActivity>): ChatStore {
  const timeline = state.timeline.map((item) => {
    if (item.kind !== "execution_block") return item
    return {
      ...item,
      block: {
        ...item.block,
        iterations: item.block.iterations.map((iteration) => ({
          ...iteration,
          tools: iteration.tools.map((tool) => (tool.toolCallId === toolCallId ? { ...tool, ...patch } : tool)),
        })),
      },
    }
  })
  return {
    ...state,
    timeline,
    activities: state.activities.map((activity) => (activity.toolCallId === toolCallId ? { ...activity, ...patch } : activity)),
  }
}

function ensureCurrentIteration(state: ChatStore, agentInstanceId: string | undefined): { state: ChatStore; blockIndex: number; iterationIndex: number } {
  let blockIndex = findLastExecutionBlockIndex(state.timeline, agentInstanceId)
  let nextState = state
  const existingItem = blockIndex >= 0 ? state.timeline[blockIndex] : null
  const blockClosed =
    existingItem?.kind === "execution_block" &&
    (existingItem.block.status === "completed" || existingItem.block.status === "failed")
  if (
    blockIndex < 0 ||
    blockClosed ||
    hasLastTimelineMessageAfterBlock(state.timeline, blockIndex, agentInstanceId)
  ) {
    const block: ExecutionBlock = {
      id: `execution-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
      status: "waiting_llm",
      iterations: [],
      agentInstanceId,
    }
    nextState = { ...state, timeline: [...state.timeline, { id: block.id, kind: "execution_block", block }] }
    blockIndex = nextState.timeline.length - 1
  }
  const item = nextState.timeline[blockIndex]
  if (item.kind !== "execution_block") return { state: nextState, blockIndex, iterationIndex: 0 }
  const lastIteration = item.block.iterations[item.block.iterations.length - 1]
  const needsNextIteration = lastIteration?.llm?.status === "completed" && lastIteration.tools.length > 0 && lastIteration.tools.every((tool) => tool.status !== "running")
  if (!lastIteration || needsNextIteration) {
    const iteration: ExecutionIteration = {
      id: `iteration-${crypto.randomUUID()}`,
      index: item.block.iterations.length + 1,
      tools: [],
      agentInstanceId,
    }
    const timeline = [...nextState.timeline]
    timeline[blockIndex] = {
      ...item,
      block: { ...item.block, iterations: [...item.block.iterations, iteration] },
    }
    nextState = { ...nextState, timeline }
  }
  const updatedItem = nextState.timeline[blockIndex]
  return {
    state: nextState,
    blockIndex,
    iterationIndex: updatedItem.kind === "execution_block" ? updatedItem.block.iterations.length - 1 : 0,
  }
}

function findLastExecutionBlockIndex(timeline: TimelineItem[], agentInstanceId?: string): number {
  for (let index = timeline.length - 1; index >= 0; index -= 1) {
    const item = timeline[index]
    if (item.kind !== "execution_block") continue
    if (agentInstanceId && item.block.agentInstanceId !== agentInstanceId) continue
    return index
  }
  return -1
}

function hasLastTimelineMessageAfterBlock(timeline: TimelineItem[], blockIndex: number, agentInstanceId?: string): boolean {
  return timeline.slice(blockIndex + 1).some(
    (item) => item.kind === "message" && (!agentInstanceId || item.message.agentInstanceId === agentInstanceId),
  )
}
