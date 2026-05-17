import { useMutation, useQuery } from "@tanstack/react-query"
import { ChevronDown, Cpu, FolderOpen, Loader2, Plus, RefreshCcw, Wifi, WifiOff, X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react"
import { createPortal } from "react-dom"
import { useNavigate } from "react-router-dom"

import {
  attachScene,
  createAgentCommunicationClient,
  createSceneChatBubble,
  deleteSceneTerminal,
  listSceneChatBubbles,
  listSceneTerminals,
  patchSceneChatBubble,
  readSceneTerminalOutput,
  sceneHeartbeat,
  SCENE_HEARTBEAT_INTERVAL_MS,
  SCENE_HEARTBEAT_STALE_TIMEOUT_SECONDS,
  sendAgentInstanceMessage,
  switchAgentInstanceLlmPolicy,
  type AgentRuntimeInstance,
  type ChatBubbleMessageDto,
  type CreateChatBubbleMessageRequest,
  type HeartbeatResult,
  type PatchChatBubbleMessageRequest,
  type SceneTerminal,
} from "@/features/chat/api/agentRuntimeApi"
import { listCommunicationMessages } from "@/features/chat/api/communicationApi"
import type {
  AgentEvent,
  AskUserRequestedPayload,
  LifecycleFrontendMessagePayload,
  LlmRequestCompletedPayload,
  LlmRequestFailedPayload,
  LlmRequestStartedPayload,
  ToolCallCompletedPayload,
  ToolCallFailedPayload,
  ToolCallProgressPayload,
  ToolCallStartedPayload,
  UserMessageAcceptedPayload,
} from "@/features/chat/model/agentEvents"
import type { InteractionSelection, QueuedUserMessage, TerminalSession } from "@/features/chat/model/chatTypes"
import { loadWorkspaceTree, type WorkspaceTreeResponse } from "@/features/chat/api/workspacesApi"
import { openOrCreateProject, type Scene } from "@/features/chat/api/sceneApi"
import { Composer } from "@/features/chat/components/Composer"
import { MessageList } from "@/features/chat/components/MessageList"
import { SceneSelector, type SceneFallbackLlm } from "@/features/chat/components/SceneSelector"
import { TerminalPanel } from "@/features/chat/components/TerminalPanel"
import { TokenMeter } from "@/features/chat/components/TokenMeter"
import { WorkspaceTree, type WorkspaceTreeStatus } from "@/features/chat/components/WorkspaceTree"
import { useChatStore, type SceneRestoreReason, type SceneSlice } from "@/features/chat/model/chatStore"
import { useSceneUiStore } from "@/features/chat/model/sceneStore"
import { useWorkspaceUiStore } from "@/features/chat/model/workspaceStore"
import {
  claimScene,
  isClaimedByOther,
  releaseScene,
  subscribeOccupiedKeys,
  verifyClaimAlive,
} from "@/features/chat/sceneClaimRegistry"
import { listLlmExecutionPolicies, type LlmExecutionPolicy } from "@/features/settings/settingsApi"
import { listAgents, type AgentDefinition } from "@/features/studio/studioApi"
import type { SseClient } from "@/shared/api/sseClient"
import { usePageLifecycleState } from "@/shared/hooks/usePageLifecycleState"
import { usePanelVisibilityStore } from "@/shared/layout/panelVisibilityStore"
import { useShallow } from "zustand/react/shallow"

// 稳定引用的空集合：避免每次 selector 返回新数组造成 React re-render。
const EMPTY_TIMELINE: SceneSlice["timeline"] = []
const EMPTY_MESSAGES: SceneSlice["messages"] = []
const EMPTY_QUEUED_USER_MESSAGES: SceneSlice["queuedUserMessages"] = []
const EMPTY_ACTIVITIES: SceneSlice["activities"] = []
const EMPTY_TERMINAL_SESSIONS: SceneSlice["terminalSessions"] = []
const DEFAULT_WORKSPACE_PANEL_WIDTH_PX = 250
const MIN_WORKSPACE_PANEL_WIDTH_PX = 180
const MAX_WORKSPACE_PANEL_WIDTH_PX = 520
const SPLIT_SEPARATOR_WIDTH_PX = 8
const MIN_CHAT_PANEL_WIDTH_PX = 420
const DEFAULT_TERMINAL_PANEL_WIDTH_PX = 560
const MIN_TERMINAL_PANEL_WIDTH_PX = 320
const MAX_TERMINAL_PANEL_WIDTH_PX = 900
const FOREGROUND_EVENT_FLUSH_DELAY_MS = 16
const BACKGROUND_EVENT_FLUSH_DELAY_MS = 250
const MAX_PENDING_EVENTS_PER_SCENE = 200
const CHAT_BUBBLE_PERSISTENCE_TIMEOUT_MS = 12000
const CHAT_BUBBLE_PERSISTENCE_RETRY_LIMIT = 2
const LATEST_COMMUNICATION_CURSOR_EVENT_LIMIT = 1
const LATEST_TERMINAL_OUTPUT_LINE_LIMIT = 1000
const LATEST_TERMINAL_OUTPUT_CHAR_LIMIT = 50000
const CHAT_BUBBLE_PERSISTENCE_RETRY_DELAY_MS = 500
const COMMUNICATION_GAP_REPLAY_LIMIT = 5000
const HEARTBEAT_MIN_INTERVAL_MS = Math.min(10_000, SCENE_HEARTBEAT_INTERVAL_MS)
const HEARTBEAT_STALE_TIMEOUT_MS = SCENE_HEARTBEAT_STALE_TIMEOUT_SECONDS * 1000
const HEARTBEAT_STALE_WATCHDOG_INTERVAL_MS = 5000
// re-attach 退避阶梯（毋秒）。多次失败后退避到 30s；超过阶梯取末尾。
// 策略：后端重启通常 5-30s，退避节奏要能跨过重启窗口但不能太慢让用户等不住。
const COMMUNICATION_RECOVERY_RETRY_BACKOFF_MS = [2_000, 5_000, 10_000, 20_000, 30_000] as const
// re-attach 总时长上限 2min；超过后停止自动重试、进入 failed 终态等待用户手动。
const COMMUNICATION_RECOVERY_TOTAL_TIMEOUT_MS = 2 * 60 * 1000
// heartbeat 首次 error 后 5s 快重试，不等 setInterval 的 40s 节拍。
const HEARTBEAT_ERROR_QUICK_RETRY_DELAY_MS = 5_000
// 连续 N 次 heartbeat error 后升级为 re-attach（类似 expired者2 次 ≈ ~5-50s 累计）。
const HEARTBEAT_ERROR_REATTACH_THRESHOLD = 2
const SCENE_CACHE_POLICY_INTERVAL_MS = 30_000
const CHAT_DEBUG_STORAGE_KEY = "chat.debug"

function isChatDebugEnabled(): boolean {
  if (typeof window === "undefined") return false
  const value = window.localStorage.getItem(CHAT_DEBUG_STORAGE_KEY)
  if (value === "0" || value === "false" || value === "no") return false
  if (value === "1" || value === "true" || value === "yes") return true
  return ["localhost", "127.0.0.1", "::1"].includes(window.location.hostname)
}

function chatDebug(label: string, payload?: unknown) {
  if (!isChatDebugEnabled()) return
  if (payload === undefined) {
    console.debug(`[chat] ${label}`)
    return
  }
  console.debug(`[chat] ${label}`, payload)
}

function payloadValue(payload: unknown, key: string): unknown {
  if (!payload || typeof payload !== "object") return undefined
  return (payload as Record<string, unknown>)[key]
}

function summarizeAgentEvents(events: AgentEvent[]) {
  const typeCounts: Record<string, number> = {}
  for (const event of events) {
    typeCounts[event.type] = (typeCounts[event.type] ?? 0) + 1
  }
  return {
    count: events.length,
    firstSeq: events[0]?.seq ?? 0,
    lastSeq: events[events.length - 1]?.seq ?? 0,
    typeCounts,
    recentToolEvents: events
      .filter((event) => event.type.startsWith("tool.call"))
      .slice(-20)
      .map((event) => ({
        seq: event.seq,
        type: event.type,
        toolCallId: payloadValue(event.payload, "tool_call_id"),
        toolName: payloadValue(event.payload, "tool_name"),
      })),
  }
}

function summarizeSceneRuntime(scene: SceneSlice | undefined) {
  if (!scene) return null
  const executionBlocks = scene.timeline.filter((item) => item.kind === "execution_block")
  const toolCount = executionBlocks.reduce((sum, item) => {
    if (item.kind !== "execution_block") return sum
    return sum + item.block.iterations.reduce((iterationSum, iteration) => iterationSum + iteration.tools.length, 0)
  }, 0)
  return {
    cacheTier: scene.cacheTier,
    isDirty: scene.isDirty,
    isRestoring: scene.isRestoring,
    lastSeq: scene.lastSeq,
    timelineItems: scene.timeline.length,
    messages: scene.messages.length,
    executionBlocks: executionBlocks.length,
    tools: toolCount,
    runStatus: scene.runStatus,
  }
}

function textValue(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null
}

function numberValue(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined
}

function recordValue(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined
}

type ExecutionProcessToolMetadata = {
  tool_call_id: string
  tool_name: string
  title: string
  status: "running" | "completed" | "failed"
  started_at?: string
  completed_at?: string
  duration_ms?: number
  error_message?: string | null
  arguments_preview?: Record<string, unknown> | null
  result_preview?: Record<string, unknown> | null
  terminal_session_id?: string | null
  source?: string | null
  communication_message_id?: string
  communication_seq?: number
}

type ExecutionProcessLlmMetadata = {
  id: string
  status: "waiting" | "thinking" | "completed" | "failed"
  label: string
  model_alias?: string
  started_at?: string
  completed_at?: string
  duration_ms?: number
  tool_use_count?: number
  error_message?: string
  token_usage?: unknown
  context_window_max?: number
  communication_message_id: string
  communication_seq: number
}

type ExecutionProcessIterationMetadata = {
  id: string
  index: number
  llm?: ExecutionProcessLlmMetadata
  tools: ExecutionProcessToolMetadata[]
}

type ExecutionProcessMetadata = Record<string, unknown> & {
  bubble_kind: "execution_process"
  process_status: "streaming" | "completed" | "failed"
  iterations: ExecutionProcessIterationMetadata[]
}

function isExecutionProcessEvent(event: AgentEvent): boolean {
  return event.type === "llm.request.started" ||
    event.type === "llm.request.attempt.started" ||
    event.type === "llm.thinking.received" ||
    event.type === "llm.request.completed" ||
    event.type === "llm.request.failed" ||
    event.type === "tool.call.started" ||
    event.type === "tool.call.progress" ||
    event.type === "tool.call.completed" ||
    event.type === "tool.call.failed"
}

function buildExecutionProcessBubbleBody(
  sceneId: string,
  event: AgentEvent,
  agentInstanceId: string | null,
  taskId: string | null,
  conversationId: string | null,
): CreateChatBubbleMessageRequest | null {
  if (!isExecutionProcessEvent(event)) return null
  const current = findOpenExecutionProcessMessage(sceneId, agentInstanceId)
  const bubbleId = current?.id ?? `execution-process-${event.message_id}`
  const metadata = reduceExecutionProcessMetadata(
    normalizeExecutionProcessMetadata(current?.content.metadata),
    event,
  )
  const status = executionProcessStatus(metadata)
  metadata.process_status = status
  metadata.communication_message_id = event.message_id
  metadata.communication_seq = event.seq
  metadata.updated_at = event.created_at
  if (agentInstanceId) metadata.agent_instance_id = agentInstanceId
  if (taskId) metadata.task_id = taskId
  if (conversationId) metadata.conversation_id = conversationId
  return {
    bubble_id: bubbleId,
    agent_instance_id: agentInstanceId,
    task_id: taskId,
    conversation_id: conversationId,
    role: "assistant",
    status,
    text: executionProcessText(metadata),
    text_format: "plain_text",
    channel: "tool",
    backend_message_id: event.message_id,
    metadata,
  }
}

function findOpenExecutionProcessMessage(sceneId: string, agentInstanceId: string | null) {
  const messages = useChatStore.getState().scenes[sceneId]?.messages ?? []
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]
    const kind = message.content.metadata?.bubble_kind
    if (kind === "execution_process") {
      if (!agentInstanceId || !message.agentInstanceId || message.agentInstanceId === agentInstanceId) return message
      continue
    }
    return null
  }
  return null
}

function normalizeExecutionProcessMetadata(metadata: unknown): ExecutionProcessMetadata {
  const source = recordValue(metadata) ?? {}
  const rawIterations = Array.isArray(source.iterations) ? source.iterations : []
  const iterations = rawIterations.flatMap((item, index) => {
    const iteration = recordValue(item)
    if (!iteration) return []
    const tools = Array.isArray(iteration.tools)
      ? iteration.tools.flatMap((tool) => normalizeExecutionProcessTool(tool))
      : []
    const llm = normalizeExecutionProcessLlm(iteration.llm)
    return [{
      id: textValue(iteration.id) ?? `iteration-${index + 1}`,
      index: numberValue(iteration.index) ?? index + 1,
      ...(llm ? { llm } : {}),
      tools,
    }]
  })
  return {
    ...source,
    bubble_kind: "execution_process",
    process_status: source.process_status === "failed" ? "failed" : source.process_status === "completed" ? "completed" : "streaming",
    iterations,
  }
}

function normalizeExecutionProcessLlm(value: unknown): ExecutionProcessLlmMetadata | undefined {
  const llm = recordValue(value)
  if (!llm) return undefined
  const id = textValue(llm.id)
  const communicationMessageId = textValue(llm.communication_message_id)
  const communicationSeq = numberValue(llm.communication_seq)
  const status = llm.status === "failed"
    ? "failed"
    : llm.status === "completed"
      ? "completed"
      : llm.status === "thinking"
        ? "thinking"
        : "waiting"
  if (!id || !communicationMessageId || communicationSeq === undefined) return undefined
  return {
    id,
    status,
    label: textValue(llm.label) ?? (
      status === "failed"
        ? "LLM 请求失败"
        : status === "completed"
          ? "思考完成"
          : status === "thinking"
            ? "思考中..."
            : "等待 LLM 回复..."
    ),
    model_alias: textValue(llm.model_alias) ?? undefined,
    started_at: textValue(llm.started_at) ?? undefined,
    completed_at: textValue(llm.completed_at) ?? undefined,
    duration_ms: numberValue(llm.duration_ms),
    tool_use_count: numberValue(llm.tool_use_count),
    error_message: textValue(llm.error_message) ?? undefined,
    token_usage: llm.token_usage,
    context_window_max: numberValue(llm.context_window_max),
    communication_message_id: communicationMessageId,
    communication_seq: communicationSeq,
  }
}

function normalizeExecutionProcessTool(value: unknown): ExecutionProcessToolMetadata[] {
  const tool = recordValue(value)
  if (!tool) return []
  const toolCallId = textValue(tool.tool_call_id)
  const toolName = textValue(tool.tool_name)
  if (!toolCallId || !toolName) return []
  return [{
    tool_call_id: toolCallId,
    tool_name: toolName,
    title: textValue(tool.title) ?? toolName,
    status: tool.status === "failed" ? "failed" : tool.status === "completed" ? "completed" : "running",
    started_at: textValue(tool.started_at) ?? undefined,
    completed_at: textValue(tool.completed_at) ?? undefined,
    duration_ms: numberValue(tool.duration_ms),
    error_message: textValue(tool.error_message),
    arguments_preview: recordValue(tool.arguments_preview) ?? null,
    result_preview: recordValue(tool.result_preview) ?? null,
    terminal_session_id: textValue(tool.terminal_session_id),
    source: textValue(tool.source),
    communication_message_id: textValue(tool.communication_message_id) ?? undefined,
    communication_seq: numberValue(tool.communication_seq),
  }]
}

function reduceExecutionProcessMetadata(metadata: ExecutionProcessMetadata, event: AgentEvent): ExecutionProcessMetadata {
  if (event.type === "llm.request.started") {
    const payload = event.payload as LlmRequestStartedPayload
    return upsertExecutionProcessLlm(metadata, {
      id: `llm-${event.message_id}`,
      status: "waiting",
      label: "等待 LLM 回复...",
      model_alias: payload.model_alias,
      started_at: event.created_at,
      communication_message_id: event.message_id,
      communication_seq: event.seq,
    })
  }
  if (event.type === "llm.request.attempt.started") {
    const payload = recordValue(event.payload) ?? {}
    return upsertExecutionProcessLlm(metadata, {
      id: `llm-${event.message_id}`,
      status: "thinking",
      label: "思考中...",
      model_alias: textValue(payload.model_alias) ?? undefined,
      communication_message_id: event.message_id,
      communication_seq: event.seq,
    })
  }
  if (event.type === "llm.thinking.received") {
    const payload = recordValue(event.payload) ?? {}
    return upsertExecutionProcessLlm(metadata, {
      id: `llm-${event.message_id}`,
      status: "thinking",
      label: "思考中...",
      model_alias: textValue(payload.model_alias) ?? undefined,
      communication_message_id: event.message_id,
      communication_seq: event.seq,
    })
  }
  if (event.type === "llm.request.completed") {
    const payload = event.payload as LlmRequestCompletedPayload
    return upsertExecutionProcessLlm(metadata, {
      id: `llm-${event.message_id}`,
      status: "completed",
      label: "思考完成",
      model_alias: payload.model_alias,
      completed_at: event.created_at,
      duration_ms: payload.duration_ms,
      tool_use_count: payload.tool_use_part_count,
      token_usage: payload.token_usage,
      context_window_max: payload.context_window_max,
      communication_message_id: event.message_id,
      communication_seq: event.seq,
    })
  }
  if (event.type === "llm.request.failed") {
    const payload = event.payload as LlmRequestFailedPayload
    return upsertExecutionProcessLlm(metadata, {
      id: `llm-${event.message_id}`,
      status: "failed",
      label: "LLM 请求失败",
      model_alias: payload.model_alias,
      completed_at: event.created_at,
      error_message: payload.error_message,
      communication_message_id: event.message_id,
      communication_seq: event.seq,
    })
  }
  if (event.type === "tool.call.started") {
    const payload = event.payload as ToolCallStartedPayload
    return upsertExecutionProcessTool(metadata, {
      tool_call_id: payload.tool_call_id,
      tool_name: payload.tool_name,
      title: payload.title ?? payload.tool_name,
      status: "running",
      started_at: event.created_at,
      arguments_preview: payload.arguments_preview ?? null,
      terminal_session_id: payload.terminal_session_id ?? null,
      source: payload.source ?? payload.tool_source ?? null,
      communication_message_id: event.message_id,
      communication_seq: event.seq,
    })
  }
  if (event.type === "tool.call.progress") {
    const payload = event.payload as ToolCallProgressPayload
    return upsertExecutionProcessTool(metadata, {
      tool_call_id: payload.tool_call_id,
      tool_name: payload.tool_call_id,
      title: payload.message || payload.tool_call_id,
      status: "running",
      communication_message_id: event.message_id,
      communication_seq: event.seq,
    })
  }
  if (event.type === "tool.call.completed") {
    const payload = event.payload as ToolCallCompletedPayload
    return upsertExecutionProcessTool(metadata, {
      tool_call_id: payload.tool_call_id,
      tool_name: payload.tool_name,
      title: payload.tool_name,
      status: payload.success ? "completed" : "failed",
      completed_at: event.created_at,
      duration_ms: payload.duration_ms,
      result_preview: payload.result_preview ?? null,
      error_message: payload.error_message ?? null,
      source: payload.source ?? payload.tool_source ?? null,
      communication_message_id: event.message_id,
      communication_seq: event.seq,
    })
  }
  if (event.type === "tool.call.failed") {
    const payload = event.payload as ToolCallFailedPayload
    return upsertExecutionProcessTool(metadata, {
      tool_call_id: payload.tool_call_id,
      tool_name: payload.tool_name,
      title: payload.tool_name,
      status: "failed",
      completed_at: event.created_at,
      duration_ms: payload.duration_ms,
      error_message: payload.error_message,
      source: payload.source ?? payload.tool_source ?? null,
      communication_message_id: event.message_id,
      communication_seq: event.seq,
    })
  }
  return metadata
}

function upsertExecutionProcessLlm(metadata: ExecutionProcessMetadata, llm: ExecutionProcessLlmMetadata): ExecutionProcessMetadata {
  let updated = false
  const iterations = metadata.iterations.map((iteration) => {
    if (iteration.llm?.communication_message_id !== llm.communication_message_id) return iteration
    updated = true
    return { ...iteration, llm: mergeExecutionProcessLlm(iteration.llm, llm) }
  })
  if (updated) return { ...metadata, iterations }
  const openIterationIndex = iterations.findIndex((iteration) => iteration.llm?.status === "waiting" || iteration.llm?.status === "thinking")
  if (openIterationIndex >= 0) {
    const target = iterations[openIterationIndex]
    iterations[openIterationIndex] = {
      ...target,
      llm: mergeExecutionProcessLlm(target.llm, llm),
    }
    return { ...metadata, iterations }
  }
  const lastIteration = iterations[iterations.length - 1]
  if (lastIteration && !lastIteration.llm) {
    iterations[iterations.length - 1] = { ...lastIteration, llm }
    return { ...metadata, iterations }
  }
  const iteration: ExecutionProcessIterationMetadata = {
    id: `iteration-${llm.communication_message_id}`,
    index: iterations.length + 1,
    llm,
    tools: [],
  }
  iterations.push(iteration)
  return { ...metadata, iterations }
}

function mergeExecutionProcessLlm(
  current: ExecutionProcessLlmMetadata | undefined,
  patch: ExecutionProcessLlmMetadata,
): ExecutionProcessLlmMetadata {
  if (!current) return patch
  return {
    ...current,
    ...patch,
    id: current.id,
    model_alias: patch.model_alias ?? current.model_alias,
    started_at: current.started_at ?? patch.started_at,
    completed_at: patch.completed_at ?? current.completed_at,
    duration_ms: patch.duration_ms ?? current.duration_ms,
    tool_use_count: patch.tool_use_count ?? current.tool_use_count,
    token_usage: patch.token_usage ?? current.token_usage,
    context_window_max: patch.context_window_max ?? current.context_window_max,
    error_message: patch.error_message ?? current.error_message,
  }
}

function upsertExecutionProcessTool(metadata: ExecutionProcessMetadata, patch: ExecutionProcessToolMetadata): ExecutionProcessMetadata {
  let updated = false
  const iterations = metadata.iterations.map((iteration) => {
    const toolIndex = iteration.tools.findIndex((tool) => tool.tool_call_id === patch.tool_call_id)
    if (toolIndex < 0) return iteration
    const tools = [...iteration.tools]
    const current = tools[toolIndex]
    tools[toolIndex] = {
      ...current,
      ...patch,
      tool_name: patch.tool_name === patch.tool_call_id ? current.tool_name : patch.tool_name,
      title: patch.title === patch.tool_call_id ? current.title : patch.title,
      started_at: patch.started_at ?? current.started_at,
      arguments_preview: patch.arguments_preview ?? current.arguments_preview,
      terminal_session_id: patch.terminal_session_id ?? current.terminal_session_id,
      source: patch.source ?? current.source,
    }
    updated = true
    return { ...iteration, tools }
  })
  if (updated) return { ...metadata, iterations }
  const targetIterations = iterations.length > 0
    ? iterations
    : [{ id: `iteration-${patch.tool_call_id}`, index: 1, tools: [] }]
  const lastIndex = targetIterations.length - 1
  targetIterations[lastIndex] = {
    ...targetIterations[lastIndex],
    tools: [...targetIterations[lastIndex].tools, patch],
  }
  return { ...metadata, iterations: targetIterations }
}

function executionProcessStatus(metadata: ExecutionProcessMetadata): "streaming" | "completed" | "failed" {
  const tools = metadata.iterations.flatMap((iteration) => iteration.tools)
  if (tools.some((tool) => tool.status === "running")) return "streaming"
  const llms = metadata.iterations.flatMap((iteration) => iteration.llm ? [iteration.llm] : [])
  if (llms.some((llm) => llm.status === "waiting" || llm.status === "thinking")) return "streaming"
  if (llms.length > 0 && llms.every((llm) => llm.status === "failed")) return "failed"
  return "completed"
}

function executionProcessText(metadata: ExecutionProcessMetadata): string {
  const iterationCount = metadata.iterations.length
  const toolCount = metadata.iterations.reduce((sum, iteration) => sum + iteration.tools.length, 0)
  if (iterationCount > 0 && toolCount > 0) return `Agent 执行过程：${iterationCount} 轮思考，${toolCount} 个工具调用`
  if (iterationCount > 0) return `Agent 执行过程：${iterationCount} 轮思考`
  return "Agent 执行过程"
}

function localChatBubbleFromRequest(sceneId: string, body: CreateChatBubbleMessageRequest, createdAt: string): ChatBubbleMessageDto {
  return {
    bubble_id: body.bubble_id ?? `chat-bubble-${crypto.randomUUID()}`,
    scene_id: sceneId,
    agent_instance_id: body.agent_instance_id ?? null,
    task_id: body.task_id ?? null,
    conversation_id: body.conversation_id ?? null,
    role: body.role,
    status: body.status ?? "completed",
    text: body.text,
    text_format: body.text_format ?? "markdown",
    channel: body.channel ?? "web",
    client_message_id: body.client_message_id ?? null,
    backend_message_id: body.backend_message_id ?? null,
    pending_message_id: body.pending_message_id ?? null,
    interaction_options: body.interaction_options ?? [],
    selected_option_id: body.selected_option_id ?? null,
    sort_order: body.sort_order ?? 0,
    created_at: createdAt,
    updated_at: createdAt,
    metadata: body.metadata ?? {},
  }
}

function chatBubbleCommunicationSeq(bubble: ChatBubbleMessageDto): number {
  return numberValue(bubble.metadata?.communication_seq) ?? 0
}

function shouldHydratePersistedBubble(sceneId: string, bubble: ChatBubbleMessageDto): boolean {
  const current = useChatStore.getState().scenes[sceneId]?.messages.find((message) => message.id === bubble.bubble_id)
  if (!current) return true
  const localSeq = numberValue(current.content.metadata?.communication_seq) ?? 0
  return chatBubbleCommunicationSeq(bubble) >= localSeq
}

type SceneTabViewModel = {
  sceneId: string
  sceneName: string
  messageCount: number
  runStatus: string
}

const ACTIVE_SCENE_TAB_CLASS = "relative z-10 h-8 rounded-t-lg bg-[#f7f1e8] font-semibold text-stone-900 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] before:pointer-events-none before:absolute before:-left-[10px] before:bottom-0 before:size-[10px] before:bg-[radial-gradient(circle_at_top_left,transparent_9.5px,#f7f1e8_10.5px)] before:content-[''] after:pointer-events-none after:absolute after:-right-[10px] after:bottom-0 after:size-[10px] after:bg-[radial-gradient(circle_at_top_right,transparent_9.5px,#f7f1e8_10.5px)] after:content-['']"
const INACTIVE_SCENE_TAB_CLASS = "h-7 rounded-md text-slate-400 hover:bg-white/8 hover:text-white"
const ACTIVE_SCENE_TAB_CLOSE_CLASS = "text-stone-500 opacity-70 hover:bg-stone-900/10 hover:text-stone-900 group-hover:opacity-100"
const INACTIVE_SCENE_TAB_CLOSE_CLASS = "text-slate-500 opacity-80 hover:bg-white/8 hover:text-white group-hover:opacity-100"

type ChatBubblePersistenceTask = {
  id: string
  sceneId: string
  label: string
  run: (signal: AbortSignal) => Promise<void>
}

type CommunicationHealthState = {
  sseStatus: "idle" | "connecting" | "connected" | "reconnecting" | "error" | "stale"
  heartbeatStatus: "idle" | "ok" | "error" | "expired"
  restoreStatus: "idle" | "reattaching" | "failed"
  lastEventAt?: string
  lastHeartbeatAt?: string
  lastErrorAt?: string
  errorMessage?: string
  reconnectAttempt: number
  // 连续 heartbeat error 计数；ok 时重置。达到阈值升级为 re-attach。
  consecutiveHeartbeatErrors: number
  // attach 成功时间戳；供 stale watchdog 在 lastHeartbeatAt 缺失时作 fallback。
  attachedAt?: string
}

type StatusTone = "ok" | "pending" | "warning" | "danger" | "neutral"

type StatusViewModel = {
  label: string
  detail: string
  tone: StatusTone
  bannerText?: string
  isBusy?: boolean
  canRetry?: boolean
}

type AgentInstanceStatusViewModel = {
  label: string
  tone: StatusTone
}

const IDLE_COMMUNICATION_HEALTH_STATE: CommunicationHealthState = {
  sseStatus: "idle",
  heartbeatStatus: "idle",
  restoreStatus: "idle",
  reconnectAttempt: 0,
  consecutiveHeartbeatErrors: 0,
}

/**
 * Scene 级前后端通信健康度统一视图。
 *
 * 底层维护 sseStatus / heartbeatStatus / restoreStatus 三个独立子状态，分别表示
 * SSE 长连接、HTTP heartbeat 保活、re-attach 流程的进度。它们对应的是同一条
 * 前后端通信链路，对前端用户来说就是「与后端的通信是否健康」一件事，因此
 * 这里按事件严重度自上而下的优先级折叠为单个 ViewModel，避免出现多个相互
 * 重叠的状态浮层。
 */
function getCommunicationView(state: CommunicationHealthState): StatusViewModel {
  // 1. 自动恢复失败：需要用户介入手动「重新连接」
  if (state.restoreStatus === "failed") {
    return {
      label: "连接失败",
      detail: state.errorMessage ?? "前后端通信恢复失败，请手动重新连接。",
      tone: "danger",
      bannerText: state.errorMessage ?? "前后端通信恢复失败，请手动重新连接。",
      canRetry: true,
    }
  }
  // 2. 正在恢复：用户手动重连或 heartbeat 过期触发的自动重连
  if (state.restoreStatus === "reattaching") {
    return {
      label: "恢复中",
      detail: "前后端通信会话恢复中，正在重新连接并同步消息。",
      tone: "pending",
      bannerText: "前后端通信会话恢复中，正在重新连接并同步消息。",
      isBusy: true,
    }
  }
  // 3. heartbeat 已过期但 reattach 尚未启动的短暂窗口期
  if (state.heartbeatStatus === "expired") {
    return {
      label: "会话过期",
      detail: state.errorMessage ?? "Scene 会话已过期，正在尝试重新连接。",
      tone: "warning",
      bannerText: state.errorMessage ?? "Scene 会话已过期，正在尝试重新连接。",
      isBusy: true,
    }
  }
  // 4. heartbeat 通信失败：后端不可达或返回非 404 错误
  if (state.heartbeatStatus === "error") {
    return {
      label: "通信异常",
      detail: state.errorMessage ?? "前后端通信保活失败，连接已判定为异常。",
      tone: "danger",
      bannerText: state.errorMessage ?? "前后端通信保活失败，请重新连接。",
      canRetry: true,
    }
  }
  // 5. SSE 连接错误（首次 attach 失败、heartbeat 尚未启动的场景最常见）
  if (state.sseStatus === "error") {
    return {
      label: "连接失败",
      detail: state.errorMessage ?? "SSE 实时事件流连接失败。",
      tone: "danger",
      bannerText: state.errorMessage ?? "SSE 实时事件流连接失败，请重新连接。",
      canRetry: true,
    }
  }
  // 6. SSE 状态不可信（heartbeat 短暂报错或 SSE gap 回放失败）
  if (state.sseStatus === "stale") {
    return {
      label: "待恢复",
      detail: state.errorMessage ?? "SSE 实时事件流状态不再可信，请重新连接。",
      tone: "warning",
      bannerText: state.errorMessage ?? "SSE 实时事件流状态不再可信，请重新连接。",
      canRetry: true,
    }
  }
  // 7. SSE 长连接自动重连中
  if (state.sseStatus === "reconnecting") {
    return {
      label: "重连中",
      detail: `SSE 实时事件流连接异常，正在第 ${state.reconnectAttempt} 次重连。`,
      tone: "warning",
      bannerText: "SSE 实时事件流中断，正在重连。Agent 可能仍在后端运行，恢复后会自动同步消息。",
      isBusy: true,
    }
  }
  // 8. SSE 连接中（attach 成功后首次连接尚未建立完成）
  if (state.sseStatus === "connecting") {
    return {
      label: "连接中",
      detail: "正在建立前后端通信连接。",
      tone: "pending",
      isBusy: true,
    }
  }
  // 9. SSE 尚未连接（scene 已打开但还未 attach）
  if (state.sseStatus === "idle") {
    return {
      label: "未连接",
      detail: "前后端通信尚未建立。",
      tone: "neutral",
    }
  }
  // 10. 正常
  return {
    label: "正常",
    detail: state.lastEventAt
      ? `前后端通信正常，最近事件 ${formatConnectionTime(state.lastEventAt)}。`
      : "前后端通信正常。",
    tone: "ok",
  }
}

function shouldRecoverStaleHeartbeat(state: CommunicationHealthState, now: number): boolean {
  if (state.restoreStatus !== "idle") return false
  if (state.heartbeatStatus !== "ok" && state.heartbeatStatus !== "error") return false
  // 依次退避取 lastHeartbeatAt → lastErrorAt → attachedAt；任一有值即可作为准。
  // 修复点：attach 后首次 heartbeat 就失败场景，原实现因 lastHeartbeatAt 为空导致 watchdog 永远不触发。
  const referenceText = state.lastHeartbeatAt ?? state.lastErrorAt ?? state.attachedAt
  if (!referenceText) return false
  const referenceAt = Date.parse(referenceText)
  return Number.isFinite(referenceAt) && now - referenceAt > HEARTBEAT_STALE_TIMEOUT_MS
}

function formatConnectionTime(value: string): string {
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
}

export function ChatPage() {
  const navigate = useNavigate()
  const currentWorkspace = useWorkspaceUiStore((state) => state.currentWorkspace)
  const selectedPath = useWorkspaceUiStore((state) => state.selectedPath)
  const setCurrentWorkspace = useWorkspaceUiStore((state) => state.setCurrentWorkspace)
  const setSelectedPath = useWorkspaceUiStore((state) => state.setSelectedPath)
  const currentProject = useSceneUiStore((state) => state.currentProject)
  const currentWorkspacePath = useSceneUiStore((state) => state.currentWorkspacePath)
  const setCurrentProject = useSceneUiStore((state) => state.setCurrentProject)
  const resetProject = useSceneUiStore((state) => state.resetProject)
  const [workspacePathInput, setWorkspacePathInput] = useState(currentWorkspace?.path ?? "")
  const [workspace, setWorkspace] = useState<WorkspaceTreeResponse | null>(null)
  const eventClientsRef = useRef<Map<string, SseClient<AgentEvent>>>(new Map())
  const autoLoadedWorkspacePathRef = useRef<string | null>(null)
  // 心跳定时器：sceneId → intervalId。attach 成功后启动，close tab / workspace 切换时清除。
  const heartbeatIntervalsRef = useRef<Map<string, ReturnType<typeof setInterval>>>(new Map())
  const heartbeatInFlightRef = useRef<Set<string>>(new Set())
  const heartbeatGenerationRef = useRef<Map<string, number>>(new Map())
  const lastHeartbeatAttemptAtRef = useRef<Map<string, number>>(new Map())
  const heartbeatExpiredHandlerRef = useRef<(sceneId: string) => void>(() => undefined)
  const eventFlushTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  const pendingEventsBySceneRef = useRef<Map<string, AgentEvent[]>>(new Map())
  const claimedSceneKeysRef = useRef<Set<string>>(new Set())
  const chatBubblePersistenceQueuesRef = useRef<Map<string, ChatBubblePersistenceTask[]>>(new Map())
  const chatBubblePersistenceTaskIdsRef = useRef<Map<string, Set<string>>>(new Map())
  const activeChatBubblePersistenceControllersRef = useRef<Map<string, AbortController>>(new Map())
  const runningChatBubblePersistenceScenesRef = useRef<Set<string>>(new Set())
  const chatBubblePersistenceGenerationsRef = useRef<Map<string, number>>(new Map())
  const lifecycleState = usePageLifecycleState()
  const lifecycleStateRef = useRef(lifecycleState)
  // 记录每个打开 scene 的 workspacePath，用于 re-attach 请求。
  const sceneWorkspaceRef = useRef<Map<string, string>>(new Map())
  // 防止同一 scene 并发 re-attach（heartbeat 404 可能连续触发多次）。
  const isReattachingRef = useRef<Set<string>>(new Set())
  const communicationRecoveryRetryTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  // re-attach 退避计数 + 首次启动时间。退避使用阶梯 COMMUNICATION_RECOVERY_RETRY_BACKOFF_MS；累计超过
  // COMMUNICATION_RECOVERY_TOTAL_TIMEOUT_MS 后停止重试、进入 failed 终态等待用户手动。
  const reattachAttemptRef = useRef<Map<string, { attempt: number; startedAt: number }>>(new Map())
  // heartbeat error 首次快重试定时器：scene 级隔离，5s 后触发一次 force heartbeat
  // 探测后端是否恢复，不用等 40s setInterval 节拍。
  const heartbeatErrorQuickRetryTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map())
  // communication 事件日志只作为 SSE 续传游标使用，不再作为历史气泡列表数据源。
  const communicationSeqCursorRef = useRef<Map<string, number>>(new Map())
  const replayingCommunicationScenesRef = useRef<Set<string>>(new Set())
  const bufferedCommunicationEventsRef = useRef<Map<string, Map<number, AgentEvent>>>(new Map())
  // chatStore actions (per-scene)
  const openSceneInChatStore = useChatStore((state) => state.openScene)
  const closeSceneInChatStore = useChatStore((state) => state.closeScene)
  const setActiveScene = useChatStore((state) => state.setActiveScene)
  const applySceneCachePolicy = useChatStore((state) => state.applySceneCachePolicy)
  const markSceneDirty = useChatStore((state) => state.markSceneDirty)
  const markSceneRestoring = useChatStore((state) => state.markSceneRestoring)
  const setAgentInstance = useChatStore((state) => state.setAgentInstance)
  const setStreamId = useChatStore((state) => state.setStreamId)
  const appendUserMessage = useChatStore((state) => state.appendUserMessage)
  const enqueueUserMessage = useChatStore((state) => state.enqueueUserMessage)
  const markQueuedUserMessageFailed = useChatStore((state) => state.markQueuedUserMessageFailed)
  const appendAssistantMessage = useChatStore((state) => state.appendAssistantMessage)
  const appendEvents = useChatStore((state) => state.appendEvents)
  const hydrateSceneFromBubbles = useChatStore((state) => state.hydrateSceneFromBubbles)
  const hydrateTerminalSessions = useChatStore((state) => state.hydrateTerminalSessions)
  const restoreQueuedUserMessages = useChatStore((state) => state.restoreQueuedUserMessages)
  const clearAllScenes = useChatStore((state) => state.clearAllScenes)
  // chatStore selectors (active slice + opened scenes)
  const activeSceneId = useChatStore((state) => state.activeSceneId)
  const activeSceneSummary = useChatStore(useShallow((state) => {
    const slice = state.activeSceneId ? state.scenes[state.activeSceneId] ?? null : null
    return {
      agentInstance: slice?.agentInstance ?? null,
      runStatus: slice?.runStatus ?? "created",
      streamId: slice?.streamId ?? null,
      terminalCount: slice?.terminalSessions.length ?? 0,
    }
  }))
  const openedSceneIds = useChatStore(useShallow((state) => Object.keys(state.scenes)))
  const openedSceneTabKeys = useChatStore(useShallow((state) =>
    Object.values(state.scenes).map((slice) => JSON.stringify([
      slice.sceneId,
      slice.sceneName,
      slice.messageCount || slice.messages.length,
      slice.runStatus,
    ])),
  ))
  const sceneCacheStateKeys = useChatStore(useShallow((state) =>
    Object.values(state.scenes).map((slice) => JSON.stringify([
      slice.sceneId,
      slice.cacheTier,
      slice.isDirty,
      slice.isRestoring,
    ])),
  ))
  const openedSceneTabs = useMemo<SceneTabViewModel[]>(
    () => openedSceneTabKeys.map((key) => {
      const [sceneId, sceneName, messageCount, runStatus] = JSON.parse(key) as [string, string, number, string]
      return { sceneId, sceneName, messageCount, runStatus }
    }),
    [openedSceneTabKeys],
  )
  const agentInstance = activeSceneSummary.agentInstance
  const runStatus = activeSceneSummary.runStatus
  const streamId = activeSceneSummary.streamId
  const workspaceSplitContainerRef = useRef<HTMLDivElement | null>(null)
  const splitDragCleanupRef = useRef<(() => void) | null>(null)
  const [workspacePanelWidth, setWorkspacePanelWidth] = useState(DEFAULT_WORKSPACE_PANEL_WIDTH_PX)
  const [terminalPanelWidth, setTerminalPanelWidth] = useState(DEFAULT_TERMINAL_PANEL_WIDTH_PX)
  const [communicationHealthStates, setCommunicationHealthStates] = useState<Record<string, CommunicationHealthState>>({})
  const [sceneTabsPortalElement, setSceneTabsPortalElement] = useState<HTMLElement | null>(null)
  const communicationHealthStatesRef = useRef(communicationHealthStates)
  // header 上的 toggle 控制用户偏好；终端面板还要求至少有一个终端会话才会真的渲染。
  const workspacePanelVisible = usePanelVisibilityStore((state) => state.workspacePanelVisible)
  const terminalPanelVisible = usePanelVisibilityStore((state) => state.terminalPanelVisible)
  const showWorkspacePanel = workspacePanelVisible
  const showTerminalPanel = activeSceneSummary.terminalCount > 0 && terminalPanelVisible
  const activeCommunicationHealthState = activeSceneId
    ? communicationHealthStates[activeSceneId] ?? IDLE_COMMUNICATION_HEALTH_STATE
    : null
  const activeCommunicationView = useMemo(
    () => activeCommunicationHealthState ? getCommunicationView(activeCommunicationHealthState) : null,
    [activeCommunicationHealthState],
  )

  const updateCommunicationHealthState = useCallback((
    sceneId: string,
    updater: (current: CommunicationHealthState) => CommunicationHealthState,
  ) => {
    setCommunicationHealthStates((currentStates) => {
      const current = currentStates[sceneId] ?? IDLE_COMMUNICATION_HEALTH_STATE
      const next = updater(current)
      if (next === current) return currentStates
      return { ...currentStates, [sceneId]: next }
    })
  }, [])

  const removeCommunicationHealthState = useCallback((sceneId: string) => {
    setCommunicationHealthStates((currentStates) => {
      if (!currentStates[sceneId]) return currentStates
      const { [sceneId]: _removed, ...rest } = currentStates
      return rest
    })
  }, [])

  // 同浏览器多 Tab 重复打开同 scene 的拦截信息。仅在 SceneSelector 上点击被占用 scene 时设置。
  const [sceneOccupiedError, setSceneOccupiedError] = useState<string | null>(null)
  // 当前被其他 Tab 占用的 claim key 集合（全部 workspace）。由 sceneClaimRegistry 订阅推送。
  const [occupiedClaimKeys, setOccupiedClaimKeys] = useState<Set<string>>(() => new Set())
  // 推导出"在当前 workspace 下被其他 Tab 占用的 scene_id 集合"，供 SceneSelector 置灰占用卡片。
  const occupiedSceneIds = useMemo<Set<string>>(() => {
    if (!currentWorkspacePath) return new Set()
    const prefix = `${currentWorkspacePath}::`
    const result = new Set<string>()
    for (const key of occupiedClaimKeys) {
      if (key.startsWith(prefix)) result.add(key.slice(prefix.length))
    }
    return result
  }, [occupiedClaimKeys, currentWorkspacePath])

  const agentsQuery = useQuery({ queryKey: ["chat", "agents"], queryFn: listAgents })
  const policiesQuery = useQuery({ queryKey: ["chat", "llm-execution-policies"], queryFn: listLlmExecutionPolicies })
  const availableAgents = useMemo(
    () => (agentsQuery.data ?? []).filter((agent) => !agent.disabled && !agent.builtin_background_agent),
    [agentsQuery.data],
  )
  const availablePolicies = useMemo(
    () => (policiesQuery.data ?? []).filter((policy) => policy.enabled && (policy.candidates ?? []).some((candidate) => candidate.enabled)),
    [policiesQuery.data],
  )

  const workspaceMutation = useMutation({
    mutationFn: (directoryPath: string) =>
      loadWorkspaceTree({
        directory_path: directoryPath,
        max_depth: 2,
        max_entries_per_directory: 80,
      }),
    onSuccess: (data) => {
      // workspace 切换 → 关闭所有场景 SSE + 停止心跳，清空 chat 各 Tab。
      // 不主动 detach：后端 session 过期后会自动清理（can_expire 等待 running agent 完成）。
      closeAllEventClients(eventClientsRef)
      stopAllHeartbeats()
      clearAllPendingEvents()
      clearAllChatBubblePersistenceTasks()
      clearAllCommunicationRecoveryRetries()
      clearAllHeartbeatErrorQuickRetries()
      sceneWorkspaceRef.current.clear()
      isReattachingRef.current.clear()
      communicationSeqCursorRef.current.clear()
      setCommunicationHealthStates({})
      clearAllScenes()
      setWorkspace(data)
      setWorkspacePathInput(data.path)
      setCurrentWorkspace({ name: data.name, path: data.path })
      resetProject()
    },
  })

  const projectMutation = useMutation({
    mutationFn: (workspaceArgs: { workspace_path: string; name: string }) =>
      openOrCreateProject({ workspace_path: workspaceArgs.workspace_path, name: workspaceArgs.name }),
    onSuccess: (project, variables) => setCurrentProject(project, variables.workspace_path),
  })

  // workspace 加载成功后自动 open-or-create-project，保证 P1 后端 scene_id 透传链路可用。
  useEffect(() => {
    if (!workspace) return
    if (currentWorkspacePath === workspace.path) return
    if (projectMutation.isPending) return
    projectMutation.mutate({ workspace_path: workspace.path, name: workspace.name })
  }, [workspace, currentWorkspacePath])

  /**
   * 进入 scene 的统一入口：自动恢复活跃 root instance，并从 Chat Bubble 持久化表恢复前端消息气泡。
   * Communication Event Log 只用于 SSE 实时续写、审计和调试，不再作为历史气泡列表的数据源。
   */
  const attachSceneMutation = useMutation({
    mutationFn: async (args: {
      sceneId: string
      workspacePath: string
      fallbackLlm: SceneFallbackLlm | null
      restoreReason?: SceneRestoreReason
    }) => {
      const response = await attachScene(args.sceneId, {
        workspace_path: args.workspacePath,
        llm_policy_group_id: args.fallbackLlm?.llm_policy_group_id ?? null,
      })
      try {
        const chatBubbles = await listSceneChatBubbles(args.sceneId, { limit: 100 })
        let latestSeq = 0
        try {
          const latestEvents = await listCommunicationMessages(response.communication_stream_id, {
            limit: LATEST_COMMUNICATION_CURSOR_EVENT_LIMIT,
            latest: true,
          })
          latestSeq = latestEvents[latestEvents.length - 1]?.seq ?? 0
          chatDebug("attach latest communication cursor", {
            sceneId: args.sceneId,
            streamId: response.communication_stream_id,
            restoreReason: args.restoreReason ?? null,
            ...summarizeAgentEvents(latestEvents),
          })
        } catch (error) {
          console.warn("[chat] load communication seq cursor failed:", error)
        }
        let terminalSessions: TerminalSession[] = []
        try {
          terminalSessions = await loadSceneTerminalSessions(
            args.sceneId,
            args.workspacePath,
            response.root_agent_instance.instance_id,
          )
        } catch (error) {
          console.warn("[chat] hydrate terminal output failed:", error)
        }
        return { sceneId: args.sceneId, response, chatBubbles: chatBubbles.messages, latestSeq, terminalSessions }
      } catch (error) {
        // 历史气泡拉取失败不应阻塞 Scene 打开；实时 SSE 和新消息发送仍然可用。
        console.warn("[chat] hydrate chat bubbles failed:", error)
        return { sceneId: args.sceneId, response, chatBubbles: [], latestSeq: 0, terminalSessions: [] }
      }
    },
    onMutate: (args) => {
      const isReattach = isReattachingRef.current.has(args.sceneId)
      const isRestoring = isReattach || Boolean(args.restoreReason)
      if (args.restoreReason || isReattach) {
        markSceneRestoring(args.sceneId, true, args.restoreReason ?? "heartbeat_expired")
      }
      // 重连开始：清理 heartbeat error 快重试定时器（如果还有）。
      clearHeartbeatErrorQuickRetry(args.sceneId)
      // 用户手动 retry / sse_gap / 初始 attach 都是新一轮尝试，重置 re-attach 退避预算；
      // 只有 heartbeat_expired 自动重试链需要保留累计 attempt 让退避能逐步增大、总时长能正确判定。
      if (args.restoreReason !== "heartbeat_expired") {
        reattachAttemptRef.current.delete(args.sceneId)
      }
      updateCommunicationHealthState(args.sceneId, (current) => ({
        ...current,
        sseStatus: "connecting",
        restoreStatus: isRestoring ? "reattaching" : "idle",
        // 重连开始则重置连续错误计数，避免累计旧值干扰后续判定。
        consecutiveHeartbeatErrors: 0,
        errorMessage: undefined,
      }))
    },
    onSuccess: ({ sceneId, response, chatBubbles, latestSeq, terminalSessions }) => {
      clearCommunicationRecoveryRetry(sceneId)
      clearHeartbeatErrorQuickRetry(sceneId)
      // 重连成功：清空退避计数，后续如果又遇到 expired 从第 1 阶重新调度。
      reattachAttemptRef.current.delete(sceneId)
      markSceneDirty(sceneId, false)
      markSceneRestoring(sceneId, false)
      const now = new Date().toISOString()
      updateCommunicationHealthState(sceneId, (current) => ({
        ...current,
        sseStatus: "connecting",
        heartbeatStatus: current.heartbeatStatus === "expired" || current.heartbeatStatus === "error" ? "idle" : current.heartbeatStatus,
        restoreStatus: "idle",
        // attach 成功不等于 heartbeat 成功；setting attachedAt 给 stale watchdog 做 fallback，
        // 首次 heartbeat 成功后才写 lastHeartbeatAt（recordHeartbeatResult 管）。
        attachedAt: now,
        consecutiveHeartbeatErrors: 0,
        errorMessage: undefined,
      }))
      setAgentInstance(sceneId, response.root_agent_instance)
      setStreamId(sceneId, response.communication_stream_id)
      hydrateSceneFromBubbles(sceneId, chatBubbles)
      const previousSeq = communicationSeqCursorRef.current.get(sceneId) ?? 0
      const hydratedSeq = Math.max(previousSeq, latestSeq)
      communicationSeqCursorRef.current.set(sceneId, hydratedSeq)
      chatDebug("attach hydrated chat bubbles", {
        sceneId,
        streamId: response.communication_stream_id,
        latestSeq,
        hydratedSeq,
        chatBubbles: chatBubbles.length,
        scene: summarizeSceneRuntime(useChatStore.getState().scenes[sceneId]),
      })
      hydrateTerminalSessions(sceneId, terminalSessions)
      restoreQueuedUserMessages(
        sceneId,
        response.root_agent_instance.pending_user_messages ?? [],
        response.root_agent_instance.instance_id,
      )
      connectEventStream(sceneId, response.event_stream_url)
      // 启动心跳定时器，维持后端 scene session 活跃。
      startHeartbeat(sceneId)
    },
    onError: (error, variables) => {
      const errorMessage = error instanceof Error ? error.message : "前后端通信连接失败"
      markSceneRestoring(variables.sceneId, false)
      // 仅 heartbeat_expired 路径才自动重试：handleHeartbeatExpired 调起的 re-attach 采用 scheduleCommunicationRecoveryRetry
      // 取退避。初始 attach 和用户手动 retry 都走 failed 终态，由用户下一次点击决定。
      const shouldAutoRetry = variables.restoreReason === "heartbeat_expired"
      updateCommunicationHealthState(variables.sceneId, (current) => ({
        ...current,
        sseStatus: "error",
        // attach 失败时把 heartbeat 的过渡态（expired/ok）折叠为明确的 error，
        // 避免同时命中 expired/error/failed 多个分支造成多浮层。
        heartbeatStatus: current.heartbeatStatus === "expired" || current.heartbeatStatus === "ok"
          ? "error"
          : current.heartbeatStatus,
        // 自动重试路径保持 "reattaching"，让 scheduleCommunicationRecoveryRetry 决定下一步（重试 / failed）。
        restoreStatus: shouldAutoRetry
          ? "reattaching"
          : current.restoreStatus === "reattaching" ? "failed" : current.restoreStatus,
        lastErrorAt: new Date().toISOString(),
        errorMessage,
      }))
      if (shouldAutoRetry) {
        scheduleCommunicationRecoveryRetry(variables.sceneId)
      }
    },
  })

  const sendMessageMutation = useMutation({
    mutationFn: (args: { sceneId: string; instanceId: string; streamId: string | null; message: string; clientMessageId: string; interactionSelection?: InteractionSelection }) =>
      sendAgentInstanceMessage(args.instanceId, {
        user_message: args.message,
        client_message_id: args.clientMessageId,
        communication_stream_id: args.streamId,
        render_options: {
          channel: "web",
          preferred_text_format: "markdown",
          supported_text_formats: ["markdown", "plain_text", "json"],
        },
      }),
    onSuccess: (data, variables) => {
      if (variables.interactionSelection) {
        enqueueChatBubblePersistenceTask({
          id: `patch-selection:${variables.interactionSelection.interactionMessageId}:${variables.interactionSelection.optionId}`,
          sceneId: variables.sceneId,
          label: "interaction selection",
          run: (signal) => patchSceneChatBubble(
            variables.sceneId,
            variables.interactionSelection!.interactionMessageId,
            { selected_option_id: variables.interactionSelection!.optionId },
            { signal },
          ).then(() => undefined),
        })
      }
      if (data.root_agent_instance) {
        setAgentInstance(variables.sceneId, data.root_agent_instance, { syncRunStatus: false })
      }
      setStreamId(variables.sceneId, data.communication_stream_id)
      if (data.queued_for_later) {
        const queuedMessage: QueuedUserMessage = {
          id: data.pending_message_id,
          pendingMessageId: data.pending_message_id,
          clientMessageId: data.client_message_id ?? variables.clientMessageId,
          text: variables.message,
          createdAt: new Date().toISOString(),
          status: "queued",
          agentInstanceId: data.agent_instance_id,
        }
        enqueueUserMessage(variables.sceneId, queuedMessage, variables.interactionSelection)
        return
      }
      appendUserMessage(
        variables.sceneId,
        variables.message,
        data.client_message_id ?? variables.clientMessageId,
        variables.interactionSelection,
      )
    },
    onError: (error, variables) => {
      const errorMessage = error instanceof Error ? error.message : "Send failed."
      markQueuedUserMessageFailed(variables.sceneId, variables.clientMessageId, errorMessage)
      appendAssistantMessage(
        variables.sceneId,
        errorMessage,
      )
    },
  })

  const switchPolicyMutation = useMutation({
    mutationFn: (args: { sceneId: string; instanceId: string; llmPolicyGroupId: string }) =>
      switchAgentInstanceLlmPolicy(args.instanceId, { llm_policy_group_id: args.llmPolicyGroupId }),
    onSuccess: (instance, variables) => setAgentInstance(variables.sceneId, instance),
    onError: (error, variables) => {
      appendAssistantMessage(
        variables.sceneId,
        error instanceof Error ? error.message : "Switch execution policy failed.",
      )
    },
  })

  const workspaceTreeStatus: WorkspaceTreeStatus = workspace
    ? "ready"
    : workspaceMutation.isPending
      ? "loading"
      : workspaceMutation.isError
        ? "error"
        : "empty"

  /** 当前活动场景：重置它的在线运行作业、SSE、Agent 实例；Tab 本身保留。 */
  const resetChat = () => {
    if (!activeSceneId) return
    closeEventClient(eventClientsRef, activeSceneId)
    updateCommunicationHealthState(activeSceneId, (current) => ({ ...current, sseStatus: "idle" }))
    setAgentInstance(activeSceneId, null)
    useChatStore.getState().resetScene(activeSceneId)
  }

  const retryActiveCommunication = () => {
    if (!activeSceneId) return
    const wsPath = sceneWorkspaceRef.current.get(activeSceneId) ?? currentWorkspacePath
    if (!wsPath) return
    closeEventClient(eventClientsRef, activeSceneId)
    updateCommunicationHealthState(activeSceneId, (current) => ({
      ...current,
      sseStatus: "connecting",
      restoreStatus: "reattaching",
      errorMessage: undefined,
    }))
    attachSceneMutation.mutate({ sceneId: activeSceneId, workspacePath: wsPath, fallbackLlm: null, restoreReason: "manual" })
  }

  const restoreSceneCommunication = (sceneId: string, reason: Exclude<SceneRestoreReason, null>) => {
    if (isReattachingRef.current.has(sceneId)) return
    const scene = useChatStore.getState().scenes[sceneId]
    if (!scene?.agentInstance) return
    const wsPath = sceneWorkspaceRef.current.get(sceneId) ?? currentWorkspacePath
    if (!wsPath) return
    isReattachingRef.current.add(sceneId)
    clearCommunicationRecoveryRetry(sceneId)
    closeEventClient(eventClientsRef, sceneId)
    stopHeartbeat(sceneId)
    markSceneRestoring(sceneId, true, reason)
    updateCommunicationHealthState(sceneId, (current) => ({
      ...current,
      sseStatus: "connecting",
      restoreStatus: "reattaching",
      errorMessage: undefined,
    }))
    attachSceneMutation.mutate(
      { sceneId, workspacePath: wsPath, fallbackLlm: null, restoreReason: reason },
      { onSettled: () => isReattachingRef.current.delete(sceneId) },
    )
  }

  const activateScene = (sceneId: string | null) => {
    if (!sceneId) {
      setActiveScene(null)
      navigate("/chat")
      return
    }
    const scene = useChatStore.getState().scenes[sceneId]
    const shouldResync = Boolean(scene?.isDirty)
    const shouldRestore = Boolean(
      scene?.agentInstance &&
      (
        !eventClientsRef.current.has(sceneId) ||
        !heartbeatIntervalsRef.current.has(sceneId)
      ),
    )
    setActiveScene(sceneId)
    navigate("/chat")
    if (shouldRestore) {
      restoreSceneCommunication(sceneId, "manual")
    } else if (shouldResync) {
      restoreSceneCommunication(sceneId, "sse_gap")
    }
  }

  const handleSceneSelected = async (scene: Scene, fallbackLlm: SceneFallbackLlm | null) => {
    if (!currentWorkspacePath) return
    const claimKey = `${currentWorkspacePath}::${scene.scene_id}`
    if (openedSceneIds.includes(scene.scene_id) || claimedSceneKeysRef.current.has(claimKey)) {
      setSceneOccupiedError(null)
      activateScene(scene.scene_id)
      return
    }
    const occupied = isClaimedByOther(claimKey)
    if (occupied.claimed) {
      // BroadcastChannel ping-pong 验证 owner 是否存活（500ms 超时）。
      // 若 owner 无响应（crash / HMR 残留）→ 自动清理 → 继续打开。
      const alive = await verifyClaimAlive(claimKey)
      if (alive) {
        setSceneOccupiedError(`场景"${scene.name}"已在另一个标签页打开，请先关闭原标签页再继续。`)
        return
      }
    }
    setSceneOccupiedError(null)
    claimScene(claimKey)
    claimedSceneKeysRef.current.add(claimKey)
    openSceneInChatStore(scene.scene_id, scene.name)
    attachSceneMutation.mutate({
      sceneId: scene.scene_id,
      workspacePath: currentWorkspacePath,
      fallbackLlm,
    })
  }

  const handleCloseTab = (sceneId: string) => {
    const claimWorkspacePath = sceneWorkspaceRef.current.get(sceneId) ?? currentWorkspacePath
    if (claimWorkspacePath) {
      const claimKey = `${claimWorkspacePath}::${sceneId}`
      releaseScene(claimKey)
      claimedSceneKeysRef.current.delete(claimKey)
    }
    closeEventClient(eventClientsRef, sceneId)
    stopHeartbeat(sceneId)
    clearPendingEvents(sceneId)
    clearChatBubblePersistenceTasks(sceneId)
    clearCommunicationRecoveryRetry(sceneId)
    // 不主动 detach：后端 session 过期后自动清理（can_expire 等待 running agent 完成）。
    sceneWorkspaceRef.current.delete(sceneId)
    isReattachingRef.current.delete(sceneId)
    communicationSeqCursorRef.current.delete(sceneId)
    heartbeatInFlightRef.current.delete(sceneId)
    heartbeatGenerationRef.current.delete(sceneId)
    lastHeartbeatAttemptAtRef.current.delete(sceneId)
    removeCommunicationHealthState(sceneId)
    closeSceneInChatStore(sceneId)
  }

  const submitUserMessage = (message: string, interactionSelection?: InteractionSelection) => {
    const trimmed = message.trim()
    if (!trimmed) return
    if (!activeSceneId || !agentInstance) return
    const clientMessageId = `client-msg-${crypto.randomUUID()}`
    sendMessageMutation.mutate({
      sceneId: activeSceneId,
      instanceId: agentInstance.instance_id,
      streamId,
      message: trimmed,
      clientMessageId,
      interactionSelection,
    })
  }

  const openWorkspace = (directoryPath: string) => {
    const path = directoryPath.trim()
    if (!path) return
    autoLoadedWorkspacePathRef.current = path
    workspaceMutation.mutate(path)
  }

  /**
   * 处理 heartbeat 探测结果。三分支：
   * - ok：重置连续错误计数 + 清除快重试定时器，sseStatus 从 stale/error 提升回 connected。
   * - expired (404)：后端认为 session 已过期，走 re-attach（由 sendSceneHeartbeat 调用 heartbeatExpiredHandlerRef）。
   * - error：递增连续错误计数。
   *   * 首次 (counter=1)：不升级 sseStatus 为 error，仅记录 heartbeatStatus=error，5s 后快重试（A1）。
   *   * 达到阈值 (counter>=HEARTBEAT_ERROR_REATTACH_THRESHOLD)：升级为 sseStatus=error，触发 re-attach（A2）。
   * 索引思路：ok ok ok error(轻微抓包失败) ok ok → 性能拖抽不报火签。只有多次连续失败才是真的后端不可达。
   */
  const recordHeartbeatResult = useCallback((sceneId: string, result: HeartbeatResult) => {
    const now = new Date().toISOString()
    if (result === "ok") {
      clearHeartbeatErrorQuickRetry(sceneId)
      updateCommunicationHealthState(sceneId, (current) => ({
        ...current,
        sseStatus: current.sseStatus === "stale" || (current.sseStatus === "error" && current.heartbeatStatus === "error")
          ? "connected"
          : current.sseStatus,
        heartbeatStatus: "ok",
        lastHeartbeatAt: now,
        consecutiveHeartbeatErrors: 0,
        errorMessage: current.restoreStatus === "failed" ? current.errorMessage : undefined,
      }))
      return
    }
    if (result === "expired") {
      clearHeartbeatErrorQuickRetry(sceneId)
      updateCommunicationHealthState(sceneId, (current) => ({
        ...current,
        sseStatus: "stale",
        heartbeatStatus: "expired",
        lastErrorAt: now,
        consecutiveHeartbeatErrors: 0,
        errorMessage: "前后端通信会话已过期，正在重新连接。",
      }))
      return
    }
    // result === "error"：计算新的连续错误计数，决定是快重试还是升级 re-attach。
    const previousErrors = communicationHealthStatesRef.current[sceneId]?.consecutiveHeartbeatErrors ?? 0
    const consecutive = previousErrors + 1
    const shouldEscalate = consecutive >= HEARTBEAT_ERROR_REATTACH_THRESHOLD
    updateCommunicationHealthState(sceneId, (current) => ({
      ...current,
      // 首次 error 不马上报 sseStatus=error，避免一个偶发超时就点亮财产错误浮层。
      sseStatus: shouldEscalate ? "error" : current.sseStatus,
      heartbeatStatus: "error",
      lastErrorAt: now,
      consecutiveHeartbeatErrors: consecutive,
      errorMessage: shouldEscalate
        ? "前后端 heartbeat 连续失败，正在尝试重新连接会话。"
        : "前后端 heartbeat 保活异常，正在自动重试。",
    }))
    if (shouldEscalate) {
      // 达阈值后调用 heartbeatExpiredHandlerRef 走 re-attach 流程。
      // 使用 ref 避免 useCallback 循环依赖。
      clearHeartbeatErrorQuickRetry(sceneId)
      heartbeatExpiredHandlerRef.current(sceneId)
    } else {
      scheduleHeartbeatErrorQuickRetry(sceneId)
    }
  }, [updateCommunicationHealthState])

  const sendSceneHeartbeat = useCallback(async (
    sceneId: string,
    options: { force?: boolean; generation?: number } = {},
  ) => {
    const currentGeneration = heartbeatGenerationRef.current.get(sceneId) ?? 0
    const generation = options.generation ?? currentGeneration
    if (generation !== currentGeneration) return
    const now = Date.now()
    const lastAttemptAt = lastHeartbeatAttemptAtRef.current.get(sceneId) ?? 0
    if (!options.force && now - lastAttemptAt < HEARTBEAT_MIN_INTERVAL_MS) return
    if (heartbeatInFlightRef.current.has(sceneId)) return
    heartbeatInFlightRef.current.add(sceneId)
    lastHeartbeatAttemptAtRef.current.set(sceneId, now)
    try {
      const result: HeartbeatResult = await sceneHeartbeat(sceneId)
      if ((heartbeatGenerationRef.current.get(sceneId) ?? 0) !== generation) return
      recordHeartbeatResult(sceneId, result)
      if (result === "expired") {
        heartbeatExpiredHandlerRef.current(sceneId)
      }
    } finally {
      heartbeatInFlightRef.current.delete(sceneId)
      if (!heartbeatIntervalsRef.current.has(sceneId)) {
        lastHeartbeatAttemptAtRef.current.delete(sceneId)
        heartbeatGenerationRef.current.delete(sceneId)
      }
    }
  }, [recordHeartbeatResult])

  const handleHeartbeatExpired = useCallback((sceneId: string) => {
    if (isReattachingRef.current.has(sceneId)) return
    const wsPath = sceneWorkspaceRef.current.get(sceneId) ?? currentWorkspacePath
    clearCommunicationRecoveryRetry(sceneId)
    closeEventClient(eventClientsRef, sceneId)
    markSceneDirty(sceneId, true)
    if (!wsPath) {
      stopHeartbeat(sceneId)
      updateCommunicationHealthState(sceneId, (current) => ({
        ...current,
        sseStatus: "stale",
        heartbeatStatus: "expired",
        lastErrorAt: new Date().toISOString(),
        errorMessage: "前后端通信会话已过期，但缺少 workspacePath，无法自动重新连接。",
      }))
      return
    }
    isReattachingRef.current.add(sceneId)
    stopHeartbeat(sceneId)
    clearHeartbeatErrorQuickRetry(sceneId)
    updateCommunicationHealthState(sceneId, (current) => ({
      ...current,
      sseStatus: "stale",
      heartbeatStatus: "expired",
      restoreStatus: "reattaching",
      consecutiveHeartbeatErrors: 0,
      lastErrorAt: new Date().toISOString(),
      errorMessage: "前后端通信会话已过期，正在重新连接并同步消息。",
    }))
    console.info("[chat] heartbeat 404 → re-attach scene:", sceneId)
    // attachSceneMutation 全局 onError 会根据 variables.restoreReason === "heartbeat_expired"
    // 调用 scheduleCommunicationRecoveryRetry，这里仅负责启动 mutate 与释放 isReattachingRef。
    attachSceneMutation.mutate(
      { sceneId, workspacePath: wsPath, fallbackLlm: null, restoreReason: "heartbeat_expired" },
      {
        onSettled: () => isReattachingRef.current.delete(sceneId),
      },
    )
  }, [attachSceneMutation, currentWorkspacePath, updateCommunicationHealthState])

  useEffect(() => {
    heartbeatExpiredHandlerRef.current = handleHeartbeatExpired
  }, [handleHeartbeatExpired])

  useEffect(() => {
    communicationHealthStatesRef.current = communicationHealthStates
  }, [communicationHealthStates])

  const startHeartbeat = useCallback((sceneId: string) => {
    stopHeartbeat(sceneId)
    isReattachingRef.current.delete(sceneId)
    clearCommunicationRecoveryRetry(sceneId)
    const generation = (heartbeatGenerationRef.current.get(sceneId) ?? 0) + 1
    heartbeatGenerationRef.current.set(sceneId, generation)
    lastHeartbeatAttemptAtRef.current.delete(sceneId)
    const tick = () => void sendSceneHeartbeat(sceneId, { generation })
    void sendSceneHeartbeat(sceneId, { force: true, generation })
    const intervalId = setInterval(tick, SCENE_HEARTBEAT_INTERVAL_MS)
    heartbeatIntervalsRef.current.set(sceneId, intervalId)
    if (currentWorkspacePath) {
      sceneWorkspaceRef.current.set(sceneId, currentWorkspacePath)
    }
  }, [currentWorkspacePath, sendSceneHeartbeat])

  const stopHeartbeat = (sceneId: string) => {
    const existing = heartbeatIntervalsRef.current.get(sceneId)
    if (existing) {
      clearInterval(existing)
      heartbeatIntervalsRef.current.delete(sceneId)
    }
    // 心跳停止同时需清除快重试 timer，避免它在 scene 关闭后反复打 force heartbeat。
    clearHeartbeatErrorQuickRetry(sceneId)
    heartbeatGenerationRef.current.set(sceneId, (heartbeatGenerationRef.current.get(sceneId) ?? 0) + 1)
    lastHeartbeatAttemptAtRef.current.delete(sceneId)
    if (!heartbeatInFlightRef.current.has(sceneId)) {
      heartbeatGenerationRef.current.delete(sceneId)
    }
  }

  const stopAllHeartbeats = () => {
    for (const [sceneId, intervalId] of heartbeatIntervalsRef.current.entries()) {
      clearInterval(intervalId)
      heartbeatGenerationRef.current.set(sceneId, (heartbeatGenerationRef.current.get(sceneId) ?? 0) + 1)
    }
    heartbeatIntervalsRef.current.clear()
    lastHeartbeatAttemptAtRef.current.clear()
    // 一并清除所有 heartbeat error 快重试定时器，避免 unmount / workspace 切换后还打请求。
    clearAllHeartbeatErrorQuickRetries()
    for (const sceneId of Array.from(heartbeatGenerationRef.current.keys())) {
      if (!heartbeatInFlightRef.current.has(sceneId)) {
        heartbeatGenerationRef.current.delete(sceneId)
      }
    }
    heartbeatInFlightRef.current.clear()
  }

  function clearCommunicationRecoveryRetry(sceneId: string) {
    const timer = communicationRecoveryRetryTimersRef.current.get(sceneId)
    if (!timer) return
    clearTimeout(timer)
    communicationRecoveryRetryTimersRef.current.delete(sceneId)
  }

  function clearAllCommunicationRecoveryRetries() {
    for (const timer of communicationRecoveryRetryTimersRef.current.values()) {
      clearTimeout(timer)
    }
    communicationRecoveryRetryTimersRef.current.clear()
    reattachAttemptRef.current.clear()
  }

  /**
   * 调度 re-attach 退避重试。阶梯 COMMUNICATION_RECOVERY_RETRY_BACKOFF_MS（后端重启通常 5-30s），
   * 总时长超过 COMMUNICATION_RECOVERY_TOTAL_TIMEOUT_MS 进入 failed 终态等待用户手动。
   * 每次调用递增 attempt 计数；使用阶梯上限 30s 包容后端启动较慢场景。
   * 成功重连（attachSceneMutation.onSuccess）会重置 reattachAttemptRef。
   */
  function scheduleCommunicationRecoveryRetry(sceneId: string) {
    if (communicationRecoveryRetryTimersRef.current.has(sceneId)) return
    if (!useChatStore.getState().scenes[sceneId]) return
    const previous = reattachAttemptRef.current.get(sceneId)
    const nowMs = Date.now()
    const startedAt = previous?.startedAt ?? nowMs
    // 总时长超限 → 不再重试，将状态定在 failed 等待用户手动点击重连。
    if (nowMs - startedAt > COMMUNICATION_RECOVERY_TOTAL_TIMEOUT_MS) {
      reattachAttemptRef.current.delete(sceneId)
      updateCommunicationHealthState(sceneId, (current) => ({
        ...current,
        sseStatus: "error",
        restoreStatus: "failed",
        lastErrorAt: new Date().toISOString(),
        errorMessage: "前后端通信多次重连失败，请手动重新连接。",
      }))
      console.warn("[chat] re-attach 总时长超限，进入 failed 终态：", sceneId)
      return
    }
    const nextAttempt = (previous?.attempt ?? 0) + 1
    const stepIndex = Math.min(nextAttempt - 1, COMMUNICATION_RECOVERY_RETRY_BACKOFF_MS.length - 1)
    const delay = COMMUNICATION_RECOVERY_RETRY_BACKOFF_MS[stepIndex]
    reattachAttemptRef.current.set(sceneId, { attempt: nextAttempt, startedAt })
    console.info(`[chat] schedule re-attach retry #${nextAttempt} in ${delay}ms for scene:`, sceneId)
    const timer = setTimeout(() => {
      communicationRecoveryRetryTimersRef.current.delete(sceneId)
      if (!useChatStore.getState().scenes[sceneId]) return
      heartbeatExpiredHandlerRef.current(sceneId)
    }, delay)
    communicationRecoveryRetryTimersRef.current.set(sceneId, timer)
  }

  function clearHeartbeatErrorQuickRetry(sceneId: string) {
    const timer = heartbeatErrorQuickRetryTimersRef.current.get(sceneId)
    if (!timer) return
    clearTimeout(timer)
    heartbeatErrorQuickRetryTimersRef.current.delete(sceneId)
  }

  function clearAllHeartbeatErrorQuickRetries() {
    for (const timer of heartbeatErrorQuickRetryTimersRef.current.values()) {
      clearTimeout(timer)
    }
    heartbeatErrorQuickRetryTimersRef.current.clear()
  }

  /**
   * heartbeat 首次 error 后 5s 快重试，不等 setInterval 节拍（SCENE_HEARTBEAT_INTERVAL_MS 通常 40s）。
   * 幂等：同一 sceneId 已有 timer 则跳过；ok / expired / 升级 re-attach 都会清除。
   * 通过闭包访问 sendSceneHeartbeat（useCallback 引用稳定），timer 触发时函数已就绪。
   */
  function scheduleHeartbeatErrorQuickRetry(sceneId: string) {
    if (heartbeatErrorQuickRetryTimersRef.current.has(sceneId)) return
    if (!useChatStore.getState().scenes[sceneId]) return
    const timer = setTimeout(() => {
      heartbeatErrorQuickRetryTimersRef.current.delete(sceneId)
      if (!useChatStore.getState().scenes[sceneId]) return
      // 心跳已被 stopHeartbeat 清除（如 scene 关闭 / workspace 切换）则不重试。
      if (!heartbeatIntervalsRef.current.has(sceneId)) return
      void sendSceneHeartbeat(sceneId, { force: true })
    }, HEARTBEAT_ERROR_QUICK_RETRY_DELAY_MS)
    heartbeatErrorQuickRetryTimersRef.current.set(sceneId, timer)
  }

  function clearPendingEvents(sceneId: string) {
    const timer = eventFlushTimersRef.current.get(sceneId)
    if (timer) clearTimeout(timer)
    eventFlushTimersRef.current.delete(sceneId)
    pendingEventsBySceneRef.current.delete(sceneId)
    bufferedCommunicationEventsRef.current.delete(sceneId)
    replayingCommunicationScenesRef.current.delete(sceneId)
  }

  function clearAllPendingEvents() {
    for (const timer of eventFlushTimersRef.current.values()) {
      clearTimeout(timer)
    }
    eventFlushTimersRef.current.clear()
    pendingEventsBySceneRef.current.clear()
    bufferedCommunicationEventsRef.current.clear()
    replayingCommunicationScenesRef.current.clear()
  }

  function flushPendingEvents(sceneId: string) {
    const timer = eventFlushTimersRef.current.get(sceneId)
    if (timer) clearTimeout(timer)
    eventFlushTimersRef.current.delete(sceneId)

    const events = pendingEventsBySceneRef.current.get(sceneId)
    if (!events || events.length === 0) return
    pendingEventsBySceneRef.current.delete(sceneId)
    chatDebug("flush pending events", { sceneId, ...summarizeAgentEvents(events) })
    appendEvents(sceneId, events)
    chatDebug("after pending event flush", {
      sceneId,
      scene: summarizeSceneRuntime(useChatStore.getState().scenes[sceneId]),
    })
  }

  function schedulePendingEventFlush(sceneId: string) {
    if (eventFlushTimersRef.current.has(sceneId)) return
    const delay = lifecycleStateRef.current.isBackground
      ? BACKGROUND_EVENT_FLUSH_DELAY_MS
      : FOREGROUND_EVENT_FLUSH_DELAY_MS
    const timer = setTimeout(() => flushPendingEvents(sceneId), delay)
    eventFlushTimersRef.current.set(sceneId, timer)
  }

  function enqueueAgentEvent(sceneId: string, event: AgentEvent) {
    const existingEvents = pendingEventsBySceneRef.current.get(sceneId) ?? []
    existingEvents.push(event)
    pendingEventsBySceneRef.current.set(sceneId, existingEvents)
    if (existingEvents.length >= MAX_PENDING_EVENTS_PER_SCENE) {
      flushPendingEvents(sceneId)
      return
    }
    schedulePendingEventFlush(sceneId)
  }

  function applyCommunicationEvent(sceneId: string, event: AgentEvent) {
    const lastAppliedSeq = communicationSeqCursorRef.current.get(sceneId) ?? 0
    if (event.seq <= lastAppliedSeq) return
    enqueueAgentEvent(sceneId, event)
    persistChatBubbleFromEvent(sceneId, event)
    communicationSeqCursorRef.current.set(sceneId, event.seq)
  }

  function bufferCommunicationEvent(sceneId: string, event: AgentEvent) {
    const lastAppliedSeq = communicationSeqCursorRef.current.get(sceneId) ?? 0
    if (event.seq <= lastAppliedSeq) return
    const buffered = bufferedCommunicationEventsRef.current.get(sceneId) ?? new Map<number, AgentEvent>()
    buffered.set(event.seq, event)
    bufferedCommunicationEventsRef.current.set(sceneId, buffered)
  }

  function drainBufferedCommunicationEvents(sceneId: string) {
    const buffered = bufferedCommunicationEventsRef.current.get(sceneId)
    if (!buffered || buffered.size === 0) return
    let lastAppliedSeq = communicationSeqCursorRef.current.get(sceneId) ?? 0
    for (const seq of Array.from(buffered.keys())) {
      if (seq <= lastAppliedSeq) buffered.delete(seq)
    }
    while (buffered.has(lastAppliedSeq + 1)) {
      const next = buffered.get(lastAppliedSeq + 1)!
      buffered.delete(lastAppliedSeq + 1)
      applyCommunicationEvent(sceneId, next)
      lastAppliedSeq = communicationSeqCursorRef.current.get(sceneId) ?? lastAppliedSeq
    }
    if (buffered.size === 0) {
      bufferedCommunicationEventsRef.current.delete(sceneId)
    }
  }

  function handleCommunicationEvent(sceneId: string, event: AgentEvent) {
    const lastAppliedSeq = communicationSeqCursorRef.current.get(sceneId) ?? 0
    if (event.seq <= lastAppliedSeq) return
    if (replayingCommunicationScenesRef.current.has(sceneId)) {
      bufferCommunicationEvent(sceneId, event)
      return
    }
    if (lastAppliedSeq > 0 && event.seq > lastAppliedSeq + 1) {
      bufferCommunicationEvent(sceneId, event)
      void replayCommunicationGap(sceneId, lastAppliedSeq)
      return
    }
    applyCommunicationEvent(sceneId, event)
    drainBufferedCommunicationEvents(sceneId)
  }

  async function replayCommunicationGap(sceneId: string, afterSeq: number) {
    if (replayingCommunicationScenesRef.current.has(sceneId)) return
    const streamId = useChatStore.getState().scenes[sceneId]?.streamId
    if (!streamId) {
      markSceneDirty(sceneId, true)
      restoreSceneCommunication(sceneId, "sse_gap")
      return
    }
    replayingCommunicationScenesRef.current.add(sceneId)
    updateCommunicationHealthState(sceneId, (current) => ({
      ...current,
      sseStatus: "reconnecting",
      reconnectAttempt: current.reconnectAttempt + 1,
      lastErrorAt: new Date().toISOString(),
      errorMessage: "SSE 实时事件流检测到缺失消息，正在从 communication 日志补齐。",
    }))
    try {
      const replayEvents = await listCommunicationMessages(streamId, {
        after_seq: afterSeq,
        limit: COMMUNICATION_GAP_REPLAY_LIMIT,
      })
      const orderedEvents = replayEvents
        .filter((event) => event.seq > (communicationSeqCursorRef.current.get(sceneId) ?? afterSeq))
        .sort((left, right) => left.seq - right.seq)
      for (const replayEvent of orderedEvents) {
        const lastAppliedSeq = communicationSeqCursorRef.current.get(sceneId) ?? afterSeq
        if (replayEvent.seq <= lastAppliedSeq) continue
        if (replayEvent.seq !== lastAppliedSeq + 1) {
          throw new Error(`communication replay gap remains: expected ${lastAppliedSeq + 1}, got ${replayEvent.seq}`)
        }
        applyCommunicationEvent(sceneId, replayEvent)
      }
      drainBufferedCommunicationEvents(sceneId)
      const buffered = bufferedCommunicationEventsRef.current.get(sceneId)
      if (buffered && buffered.size > 0) {
        const lastAppliedSeq = communicationSeqCursorRef.current.get(sceneId) ?? afterSeq
        const nextBufferedSeq = Math.min(...buffered.keys())
        if (nextBufferedSeq > lastAppliedSeq + 1) {
          throw new Error(`communication replay incomplete: expected ${lastAppliedSeq + 1}, buffered ${nextBufferedSeq}`)
        }
      }
      markSceneDirty(sceneId, false)
      updateCommunicationHealthState(sceneId, (current) => ({
        ...current,
        sseStatus: "connected",
        errorMessage: current.restoreStatus === "failed" ? current.errorMessage : undefined,
      }))
    } catch (error) {
      console.warn("[chat] communication gap replay failed:", error)
      markSceneDirty(sceneId, true)
      updateCommunicationHealthState(sceneId, (current) => ({
        ...current,
        sseStatus: "stale",
        lastErrorAt: new Date().toISOString(),
        errorMessage: "SSE 实时事件流缺失消息无法自动补齐，正在重新连接 Scene。",
      }))
      restoreSceneCommunication(sceneId, "sse_gap")
    } finally {
      replayingCommunicationScenesRef.current.delete(sceneId)
    }
  }

  function clearChatBubblePersistenceTasks(sceneId: string) {
    chatBubblePersistenceQueuesRef.current.delete(sceneId)
    chatBubblePersistenceTaskIdsRef.current.delete(sceneId)
    activeChatBubblePersistenceControllersRef.current.get(sceneId)?.abort()
    activeChatBubblePersistenceControllersRef.current.delete(sceneId)
    runningChatBubblePersistenceScenesRef.current.delete(sceneId)
    chatBubblePersistenceGenerationsRef.current.set(
      sceneId,
      (chatBubblePersistenceGenerationsRef.current.get(sceneId) ?? 0) + 1,
    )
  }

  function clearAllChatBubblePersistenceTasks() {
    const sceneIds = new Set([
      ...chatBubblePersistenceQueuesRef.current.keys(),
      ...activeChatBubblePersistenceControllersRef.current.keys(),
      ...runningChatBubblePersistenceScenesRef.current,
    ])
    for (const sceneId of sceneIds) {
      clearChatBubblePersistenceTasks(sceneId)
    }
    chatBubblePersistenceQueuesRef.current.clear()
    chatBubblePersistenceTaskIdsRef.current.clear()
    activeChatBubblePersistenceControllersRef.current.clear()
    runningChatBubblePersistenceScenesRef.current.clear()
  }

  function enqueueChatBubblePersistenceTask(task: ChatBubblePersistenceTask) {
    const queue = chatBubblePersistenceQueuesRef.current.get(task.sceneId) ?? []
    const taskIds = chatBubblePersistenceTaskIdsRef.current.get(task.sceneId) ?? new Set<string>()
    if (taskIds.has(task.id)) return
    taskIds.add(task.id)
    chatBubblePersistenceTaskIdsRef.current.set(task.sceneId, taskIds)
    queue.push(task)
    chatBubblePersistenceQueuesRef.current.set(task.sceneId, queue)
    drainChatBubblePersistenceQueue(task.sceneId)
  }


  function hydratePersistedBubbleAck(sceneId: string, bubble: ChatBubbleMessageDto) {
    if (!shouldHydratePersistedBubble(sceneId, bubble)) return
    hydrateSceneFromBubbles(sceneId, [bubble])
  }

  async function drainChatBubblePersistenceQueue(sceneId: string) {
    if (runningChatBubblePersistenceScenesRef.current.has(sceneId)) return
    runningChatBubblePersistenceScenesRef.current.add(sceneId)
    const generation = chatBubblePersistenceGenerationsRef.current.get(sceneId) ?? 0
    try {
      while (generation === (chatBubblePersistenceGenerationsRef.current.get(sceneId) ?? 0)) {
        const queue = chatBubblePersistenceQueuesRef.current.get(sceneId)
        if (!queue || queue.length === 0) {
          chatBubblePersistenceQueuesRef.current.delete(sceneId)
          break
        }
        const task = queue.shift()!
        if (queue.length === 0) {
          chatBubblePersistenceQueuesRef.current.delete(sceneId)
        }
        await runChatBubblePersistenceTask(task, generation)
        if (generation === (chatBubblePersistenceGenerationsRef.current.get(sceneId) ?? 0)) {
          chatBubblePersistenceTaskIdsRef.current.get(sceneId)?.delete(task.id)
        }
      }
    } finally {
      const isCurrentGeneration = generation === (chatBubblePersistenceGenerationsRef.current.get(sceneId) ?? 0)
      if (!isCurrentGeneration) return
      runningChatBubblePersistenceScenesRef.current.delete(sceneId)
      const queue = chatBubblePersistenceQueuesRef.current.get(sceneId)
      if (isCurrentGeneration && queue && queue.length > 0) {
        drainChatBubblePersistenceQueue(sceneId)
      }
    }
  }

  async function runChatBubblePersistenceTask(task: ChatBubblePersistenceTask, generation: number) {
    for (let attempt = 0; attempt <= CHAT_BUBBLE_PERSISTENCE_RETRY_LIMIT; attempt += 1) {
      if (generation !== (chatBubblePersistenceGenerationsRef.current.get(task.sceneId) ?? 0)) return
      const controller = new AbortController()
      activeChatBubblePersistenceControllersRef.current.set(task.sceneId, controller)
      const timeoutId = setTimeout(() => controller.abort(), CHAT_BUBBLE_PERSISTENCE_TIMEOUT_MS)
      try {
        await task.run(controller.signal)
        return
      } catch (error) {
        if (generation !== (chatBubblePersistenceGenerationsRef.current.get(task.sceneId) ?? 0)) return
        if (attempt >= CHAT_BUBBLE_PERSISTENCE_RETRY_LIMIT) {
          console.warn(`[chat] persist ${task.label} failed:`, error)
          return
        }
        await sleep(CHAT_BUBBLE_PERSISTENCE_RETRY_DELAY_MS * (attempt + 1))
      } finally {
        clearTimeout(timeoutId)
        if (activeChatBubblePersistenceControllersRef.current.get(task.sceneId) === controller) {
          activeChatBubblePersistenceControllersRef.current.delete(task.sceneId)
        }
      }
    }
  }

  const connectEventStream = (sceneId: string, eventStreamUrl: string) => {
    const existing = eventClientsRef.current.get(sceneId)
    if (existing) existing.close()
    updateCommunicationHealthState(sceneId, (current) => ({
      ...current,
      sseStatus: "connecting",
      errorMessage: current.restoreStatus === "failed" ? current.errorMessage : undefined,
    }))
    const client = createAgentCommunicationClient(
      eventStreamUrl,
      (event) => {
        const previousSeq = communicationSeqCursorRef.current.get(sceneId) ?? 0
        const hasSeqGap = previousSeq > 0 && event.seq > previousSeq + 1
        updateCommunicationHealthState(sceneId, (current) => ({
          ...current,
          sseStatus: hasSeqGap ? "reconnecting" : "connected",
          lastEventAt: event.created_at,
          reconnectAttempt: hasSeqGap ? current.reconnectAttempt + 1 : 0,
          errorMessage: hasSeqGap
            ? "SSE 实时事件流检测到缺失消息，正在从 communication 日志补齐。"
            : current.restoreStatus === "failed"
              ? current.errorMessage
              : undefined,
        }))
        chatDebug("sse event", {
          sceneId,
          seq: event.seq,
          type: event.type,
          previousSeq,
          hasSeqGap,
          cacheTier: useChatStore.getState().scenes[sceneId]?.cacheTier,
          toolCallId: payloadValue(event.payload, "tool_call_id"),
          toolName: payloadValue(event.payload, "tool_name"),
        })
        handleCommunicationEvent(sceneId, event)
      },
      {
        getAfterSeq: () => communicationSeqCursorRef.current.get(sceneId) ?? 0,
        onOpen: () => {
          updateCommunicationHealthState(sceneId, (current) => ({
            ...current,
            sseStatus: "connected",
            reconnectAttempt: 0,
            errorMessage: current.restoreStatus === "failed" ? current.errorMessage : undefined,
          }))
          // C: SSE 重连成功后立即发一次 force heartbeat 验证后端 session 是否有效。
          // 场景：SSE 重接连成功不等于 session 仍在（后端可能重启、连接是新进程上的，session 在新进程
          // 里从未创建）。不等 SCENE_HEARTBEAT_INTERVAL_MS 节拍，立刻跟一次 heartbeat 探测。
          if (heartbeatIntervalsRef.current.has(sceneId)) {
            void sendSceneHeartbeat(sceneId, { force: true })
          }
        },
        onError: () => {
          updateCommunicationHealthState(sceneId, (current) => ({
            ...current,
            sseStatus: "reconnecting",
            reconnectAttempt: current.reconnectAttempt + 1,
            lastErrorAt: new Date().toISOString(),
            errorMessage: "前后端实时事件流连接异常，正在重连。",
          }))
        },
      },
    )
    client.connect()
    eventClientsRef.current.set(sceneId, client)
  }


  const persistChatBubbleFromEvent = (sceneId: string, event: AgentEvent) => {
    const metadata = event.metadata ?? {}
    const agentInstanceId = typeof metadata.agent_instance_id === "string"
      ? metadata.agent_instance_id
      : useChatStore.getState().scenes[sceneId]?.rootAgentInstanceId ?? null
    const taskId = typeof metadata.task_id === "string" ? metadata.task_id : null
    const conversationId = typeof metadata.conversation_id === "string" ? metadata.conversation_id : null
    let label: string | null = null
    let body: CreateChatBubbleMessageRequest | null = null
    let hydrateLocalBubble = false

    if (event.type === "user.message.accepted") {
      const payload = event.payload as UserMessageAcceptedPayload
      label = "accepted user bubble"
      hydrateLocalBubble = true
      body = {
        bubble_id: event.message_id,
        agent_instance_id: agentInstanceId,
        task_id: taskId,
        conversation_id: conversationId,
        role: "user",
        status: "accepted",
        text: payload.text,
        text_format: "markdown",
        channel: "web",
        client_message_id: payload.client_message_id ?? null,
        backend_message_id: payload.user_message_id ?? null,
        pending_message_id: payload.pending_message_id ?? null,
        metadata: { communication_message_id: event.message_id, communication_seq: event.seq },
      }
    }

    if (event.type === "agent.lifecycle.message") {
      const payload = event.payload as LifecycleFrontendMessagePayload
      label = "lifecycle bubble"
      hydrateLocalBubble = true
      body = {
        bubble_id: event.message_id,
        agent_instance_id: agentInstanceId,
        task_id: taskId,
        conversation_id: conversationId,
        role: "assistant",
        status: payload.loop_control.decision === "fail" ? "failed" : "completed",
        text: payload.frontend_message.text,
        text_format: payload.frontend_message.text_format,
        channel: payload.frontend_message.channel ?? "web",
        backend_message_id: event.message_id,
        metadata: {
          ...(payload.frontend_message.metadata ?? {}),
          communication_message_id: event.message_id,
          communication_seq: event.seq,
          lifecycle_action: payload.lifecycle_action ?? null,
          loop_decision: payload.loop_control.decision,
        },
      }
    }

    if (event.type === "agent.interaction.requested") {
      const payload = event.payload as AskUserRequestedPayload
      label = "interaction bubble"
      hydrateLocalBubble = true
      body = {
        bubble_id: event.message_id,
        agent_instance_id: agentInstanceId,
        task_id: taskId,
        conversation_id: conversationId,
        role: "assistant",
        status: "completed",
        text: payload.question.text,
        text_format: payload.question.text_format,
        channel: "web",
        backend_message_id: event.message_id,
        interaction_options: payload.options,
        metadata: {
          communication_message_id: event.message_id,
          communication_seq: event.seq,
          interaction_id: payload.interaction_id,
          allow_free_text: payload.allow_free_text,
        },
      }
    }

    if (isExecutionProcessEvent(event)) {
      label = "execution process bubble"
      hydrateLocalBubble = true
      body = buildExecutionProcessBubbleBody(sceneId, event, agentInstanceId, taskId, conversationId)
    }

    if (!label || !body) return
    if (hydrateLocalBubble) {
      flushPendingEvents(sceneId)
      hydrateSceneFromBubbles(sceneId, [localChatBubbleFromRequest(sceneId, body, event.created_at)])
    }
    enqueueChatBubblePersistenceTask({
      id: `upsert:${body.bubble_id ?? event.message_id}:${event.seq}`,
      sceneId,
      label,
      run: (signal) => createSceneChatBubble(sceneId, body, { signal })
        .then((bubble) => hydratePersistedBubbleAck(sceneId, bubble)),
    })
  }

  const clampTerminalPanelWidth = useCallback((value: number) => {
    const container = workspaceSplitContainerRef.current
    // 左侧 workspace 面板被用户隐藏时，原本属于它的列宽 + separator 不再占用容器空间，
    // 终端面板的可用最大宽度需要相应放宽，避免 clamp 把终端宽度压到不必要的小值。
    const workspaceReservedWidth = showWorkspacePanel
      ? workspacePanelWidth + SPLIT_SEPARATOR_WIDTH_PX
      : 0
    const maxByContainer = container
      ? container.getBoundingClientRect().width
        - workspaceReservedWidth
        - SPLIT_SEPARATOR_WIDTH_PX
        - MIN_CHAT_PANEL_WIDTH_PX
      : MAX_TERMINAL_PANEL_WIDTH_PX
    const maxWidth = Math.max(MIN_TERMINAL_PANEL_WIDTH_PX, Math.min(MAX_TERMINAL_PANEL_WIDTH_PX, maxByContainer))
    return clamp(value, MIN_TERMINAL_PANEL_WIDTH_PX, maxWidth)
  }, [showWorkspacePanel, workspacePanelWidth])

  const handleTerminalSplitDragStart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const container = workspaceSplitContainerRef.current
    if (!container) return
    event.preventDefault()
    splitDragCleanupRef.current?.()

    const previousCursor = document.body.style.cursor
    const previousUserSelect = document.body.style.userSelect

    const updateWidth = (clientX: number) => {
      const rect = container.getBoundingClientRect()
      if (rect.width <= 0) return
      setTerminalPanelWidth(clampTerminalPanelWidth(rect.right - clientX - SPLIT_SEPARATOR_WIDTH_PX / 2))
    }

    const handlePointerMove = (moveEvent: PointerEvent) => updateWidth(moveEvent.clientX)
    const cleanup = () => {
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousUserSelect
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("pointerup", cleanup)
      window.removeEventListener("pointercancel", cleanup)
      splitDragCleanupRef.current = null
    }

    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
    updateWidth(event.clientX)
    window.addEventListener("pointermove", handlePointerMove)
    window.addEventListener("pointerup", cleanup)
    window.addEventListener("pointercancel", cleanup)
    splitDragCleanupRef.current = cleanup
  }, [clampTerminalPanelWidth])

  const clampWorkspacePanelWidth = useCallback((value: number) => {
    const container = workspaceSplitContainerRef.current
    const mainReservedWidth = showTerminalPanel
      ? MIN_CHAT_PANEL_WIDTH_PX + SPLIT_SEPARATOR_WIDTH_PX + terminalPanelWidth
      : MIN_CHAT_PANEL_WIDTH_PX
    const maxByContainer = container
      ? container.getBoundingClientRect().width - SPLIT_SEPARATOR_WIDTH_PX - mainReservedWidth
      : MAX_WORKSPACE_PANEL_WIDTH_PX
    const maxWidth = Math.max(MIN_WORKSPACE_PANEL_WIDTH_PX, Math.min(MAX_WORKSPACE_PANEL_WIDTH_PX, maxByContainer))
    return clamp(value, MIN_WORKSPACE_PANEL_WIDTH_PX, maxWidth)
  }, [showTerminalPanel, terminalPanelWidth])

  // 拼装当前栅格列模板：左侧目录树和右侧终端各自的可见性独立控制，避免出现空列或 separator 错位。
  const gridTemplateColumns = useMemo(() => {
    const segments: string[] = []
    if (showWorkspacePanel) {
      segments.push(`${workspacePanelWidth}px`, `${SPLIT_SEPARATOR_WIDTH_PX}px`)
    }
    segments.push(`minmax(${MIN_CHAT_PANEL_WIDTH_PX}px,1fr)`)
    if (showTerminalPanel) {
      segments.push(`${SPLIT_SEPARATOR_WIDTH_PX}px`, `${terminalPanelWidth}px`)
    }
    return segments.join(" ")
  }, [showWorkspacePanel, showTerminalPanel, workspacePanelWidth, terminalPanelWidth])

  const handleWorkspaceSplitDragStart = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const container = workspaceSplitContainerRef.current
    if (!container) return
    event.preventDefault()
    splitDragCleanupRef.current?.()

    const previousCursor = document.body.style.cursor
    const previousUserSelect = document.body.style.userSelect

    const updateWidth = (clientX: number) => {
      const rect = container.getBoundingClientRect()
      if (rect.width <= 0) return
      setWorkspacePanelWidth(clampWorkspacePanelWidth(clientX - rect.left))
    }

    const handlePointerMove = (moveEvent: PointerEvent) => updateWidth(moveEvent.clientX)
    const cleanup = () => {
      document.body.style.cursor = previousCursor
      document.body.style.userSelect = previousUserSelect
      window.removeEventListener("pointermove", handlePointerMove)
      window.removeEventListener("pointerup", cleanup)
      window.removeEventListener("pointercancel", cleanup)
      splitDragCleanupRef.current = null
    }

    document.body.style.cursor = "col-resize"
    document.body.style.userSelect = "none"
    updateWidth(event.clientX)
    window.addEventListener("pointermove", handlePointerMove)
    window.addEventListener("pointerup", cleanup)
    window.addEventListener("pointercancel", cleanup)
    splitDragCleanupRef.current = cleanup
  }, [clampWorkspacePanelWidth])

  useEffect(() => {
    if (!currentWorkspace?.path) return
    setWorkspacePathInput(currentWorkspace.path)
    if (workspace?.path === currentWorkspace.path) return
    if (autoLoadedWorkspacePathRef.current === currentWorkspace.path) return
    autoLoadedWorkspacePathRef.current = currentWorkspace.path
    workspaceMutation.mutate(currentWorkspace.path)
  }, [currentWorkspace?.path])

  // 把本 Tab 已打开的所有 scene 注册到占用清单；关闭 Tab / workspace 切换时自动释放。
  // 占用状态由 sceneClaimRegistry 模块同步到其他浏览器 Tab。
  useEffect(() => {
    const nextClaimKeys = new Set<string>()
    if (currentWorkspacePath) {
      for (const sceneId of openedSceneIds) {
        nextClaimKeys.add(`${currentWorkspacePath}::${sceneId}`)
      }
    }

    for (const claimKey of nextClaimKeys) {
      if (!claimedSceneKeysRef.current.has(claimKey)) {
        claimScene(claimKey)
        claimedSceneKeysRef.current.add(claimKey)
      }
    }

    for (const claimKey of Array.from(claimedSceneKeysRef.current)) {
      if (!nextClaimKeys.has(claimKey)) {
        releaseScene(claimKey)
        claimedSceneKeysRef.current.delete(claimKey)
      }
    }
  }, [currentWorkspacePath, openedSceneIds])

  // 订阅占用集合变化（storage 事件 + 存活验证），驱动 SceneSelector 实时置灰。
  useEffect(() => subscribeOccupiedKeys(setOccupiedClaimKeys), [])

  // visibilitychange：Tab 切回前台时立即补发心跳，及早检测 session 是否过期。
  // 浏览器对后台 Tab 的 setInterval 可能从 30s 节流到 ~1 次/分钟，切回时需要立即探活。
  useEffect(() => {
    lifecycleStateRef.current = lifecycleState
  }, [lifecycleState])

  useEffect(() => {
    setSceneTabsPortalElement(document.getElementById("chat-scene-tabs-header-slot"))
  }, [])

  useEffect(() => {
    applySceneCachePolicy()
    const intervalId = setInterval(() => applySceneCachePolicy(), SCENE_CACHE_POLICY_INTERVAL_MS)
    return () => clearInterval(intervalId)
  }, [applySceneCachePolicy])

  useEffect(() => {
    if (!activeSceneId) return
    const scene = useChatStore.getState().scenes[activeSceneId]
    if (!scene?.agentInstance || scene.isRestoring) return
    const healthState = communicationHealthStatesRef.current[activeSceneId]
    if (healthState?.restoreStatus === "failed") return
    const missingCommunication = !eventClientsRef.current.has(activeSceneId) || !heartbeatIntervalsRef.current.has(activeSceneId)
    if (scene.isDirty && !missingCommunication) {
      restoreSceneCommunication(activeSceneId, "sse_gap")
      return
    }
    if (!missingCommunication) return
    restoreSceneCommunication(activeSceneId, "manual")
  }, [activeSceneId, sceneCacheStateKeys])

  useEffect(() => {
    if (!lifecycleState.isVisible) return
    for (const sceneId of heartbeatIntervalsRef.current.keys()) {
      void sendSceneHeartbeat(sceneId)
    }
  }, [lifecycleState.foregroundVersion, lifecycleState.isVisible, sendSceneHeartbeat])

  // D: 网络从离线恢复的瞬间立即 force heartbeat。
  // 场景：用户笔记本休眠唤醒、Wi-Fi 切换、路由器重启之后，SSE 可能已被加进 retry 退避队列，
  // setInterval 也会被节流。online 事件让恢复路径颈上主动探测，不等下一个 setInterval 节拍。
  useEffect(() => {
    if (typeof window === "undefined") return
    const handleOnline = () => {
      console.info("[chat] navigator online → force heartbeat for all scenes")
      for (const sceneId of heartbeatIntervalsRef.current.keys()) {
        void sendSceneHeartbeat(sceneId, { force: true })
      }
    }
    window.addEventListener("online", handleOnline)
    return () => window.removeEventListener("online", handleOnline)
  }, [sendSceneHeartbeat])

  useEffect(() => {
    const detectStaleHeartbeats = () => {
      const now = Date.now()
      for (const [sceneId, state] of Object.entries(communicationHealthStatesRef.current)) {
        if (!heartbeatIntervalsRef.current.has(sceneId)) continue
        if (!shouldRecoverStaleHeartbeat(state, now)) continue
        heartbeatExpiredHandlerRef.current(sceneId)
      }
    }
    detectStaleHeartbeats()
    const intervalId = setInterval(detectStaleHeartbeats, HEARTBEAT_STALE_WATCHDOG_INTERVAL_MS)
    return () => clearInterval(intervalId)
  }, [])

  useEffect(() => () => {
    closeAllEventClients(eventClientsRef)
    stopAllHeartbeats()
    clearAllPendingEvents()
    clearAllChatBubblePersistenceTasks()
    clearAllCommunicationRecoveryRetries()
    clearAllHeartbeatErrorQuickRetries()
    for (const claimKey of claimedSceneKeysRef.current) releaseScene(claimKey)
    claimedSceneKeysRef.current.clear()
    splitDragCleanupRef.current?.()
  }, [])

  return (
    <>
    {sceneTabsPortalElement && currentProject ? createPortal(
      <SceneTabsBar
        openedScenes={openedSceneTabs}
        activeSceneId={activeSceneId}
        onSelectTab={activateScene}
        onCloseTab={handleCloseTab}
        onNewScene={() => activateScene(null)}
      />,
      sceneTabsPortalElement,
    ) : null}
    <div
      ref={workspaceSplitContainerRef}
      className="grid h-full min-h-0 bg-[#f5efe5]"
      style={{ gridTemplateColumns }}
    >
      {showWorkspacePanel ? (
        <>
          <WorkspaceTree
            workspaceName={workspace?.name ?? currentWorkspace?.name ?? null}
            workspacePath={workspace?.path ?? currentWorkspace?.path ?? null}
            nodes={workspace?.children ?? []}
            status={workspaceTreeStatus}
            selectedPath={selectedPath}
            error={workspaceMutation.error instanceof Error ? workspaceMutation.error.message : null}
            onSelectNode={(node) => setSelectedPath(node.path)}
          />

          <div
            role="separator"
            aria-label="调整文件树和主工作区宽度"
            aria-orientation="vertical"
            aria-valuemin={MIN_WORKSPACE_PANEL_WIDTH_PX}
            aria-valuemax={MAX_WORKSPACE_PANEL_WIDTH_PX}
            aria-valuenow={Math.round(workspacePanelWidth)}
            tabIndex={0}
            title="拖动调整文件树和主工作区宽度，双击恢复默认宽度"
            onDoubleClick={() => setWorkspacePanelWidth(DEFAULT_WORKSPACE_PANEL_WIDTH_PX)}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(event.key)) return
              event.preventDefault()
              if (event.key === "ArrowLeft") setWorkspacePanelWidth((value) => clampWorkspacePanelWidth(value - 16))
              if (event.key === "ArrowRight") setWorkspacePanelWidth((value) => clampWorkspacePanelWidth(value + 16))
              if (event.key === "Home") setWorkspacePanelWidth(clampWorkspacePanelWidth(MIN_WORKSPACE_PANEL_WIDTH_PX))
              if (event.key === "End") setWorkspacePanelWidth(clampWorkspacePanelWidth(MAX_WORKSPACE_PANEL_WIDTH_PX))
              if (event.key === "Enter") setWorkspacePanelWidth(clampWorkspacePanelWidth(DEFAULT_WORKSPACE_PANEL_WIDTH_PX))
            }}
            onPointerDown={handleWorkspaceSplitDragStart}
            className="group relative z-20 flex w-2 cursor-col-resize items-stretch justify-center bg-stone-300/70 transition-colors hover:bg-stone-400/80 focus:outline-none focus:ring-2 focus:ring-stone-500"
          >
            <div className="my-2 w-px rounded-full bg-stone-500/40 transition-colors group-hover:bg-stone-700/70" />
          </div>
        </>
      ) : null}

      <section
        className="flex min-h-0 min-w-0 flex-col border-r border-stone-300/80 bg-[#f7f1e8] text-stone-950"
      >
        {activeSceneId && agentInstance ? (
          <header className="flex h-10 shrink-0 items-center border-b border-stone-300/70 px-5">
            <div className="flex min-w-0 items-center gap-2">
              <span className="min-w-0 truncate text-sm font-semibold">
                {agentInstance.agent_definition_id}
              </span>
              <AgentStatusBadge status={runStatus} hasInstance />
              <TokenMeterContainer sceneId={activeSceneId} />
              <RuntimePolicySwitcher
                agent={availableAgents.find((agent) => agent.agent_id === agentInstance.agent_definition_id) ?? null}
                instance={agentInstance}
                policies={availablePolicies}
                isSwitching={switchPolicyMutation.isPending}
                error={switchPolicyMutation.error instanceof Error ? switchPolicyMutation.error.message : null}
                onSwitch={(policyGroupId) =>
                  switchPolicyMutation.mutate({
                    sceneId: activeSceneId!,
                    instanceId: agentInstance.instance_id,
                    llmPolicyGroupId: policyGroupId,
                  })
                }
              />
            </div>
          </header>
        ) : null}

        <div className="relative flex min-h-0 flex-1 flex-col px-3 py-3">
          {!workspace ? (
            <WorkspacePicker
              value={workspacePathInput}
              onChange={setWorkspacePathInput}
              isLoading={workspaceMutation.isPending}
              error={workspaceMutation.error instanceof Error ? workspaceMutation.error.message : null}
              onOpen={() => openWorkspace(workspacePathInput)}
            />
          ) : !currentProject || !currentWorkspacePath ? (
            <ProjectLoadingPlaceholder
              workspacePath={workspace.path}
              isLoading={projectMutation.isPending}
              error={projectMutation.error instanceof Error ? projectMutation.error.message : null}
              onRetry={() => projectMutation.mutate({ workspace_path: workspace.path, name: workspace.name })}
            />
          ) : !activeSceneId ? (
            <div className="flex min-h-0 flex-1 flex-col gap-3">
              {sceneOccupiedError ? (
                <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
                  <span className="mt-0.5 inline-block size-1.5 shrink-0 rounded-full bg-amber-500" />
                  <span className="min-w-0">{sceneOccupiedError}</span>
                  <button
                    type="button"
                    onClick={() => setSceneOccupiedError(null)}
                    className="ml-auto rounded p-0.5 text-amber-700 hover:bg-amber-100"
                    title="关闭提示"
                  >
                    <X size={14} />
                  </button>
                </div>
              ) : null}
              <SceneSelector
                project={currentProject}
                workspacePath={currentWorkspacePath}
                isCreatingAgent={attachSceneMutation.isPending}
                occupiedSceneIds={occupiedSceneIds}
                onSelect={handleSceneSelected}
              />
            </div>
          ) : !agentInstance ? (
            <SceneAttachPlaceholder
              sceneId={activeSceneId}
              isAttaching={attachSceneMutation.isPending}
              error={attachSceneMutation.error instanceof Error ? attachSceneMutation.error.message : null}
              onRetry={() =>
                attachSceneMutation.mutate({
                  sceneId: activeSceneId,
                  workspacePath: currentWorkspacePath,
                  fallbackLlm: null,
                })
              }
            />
          ) : (
            <>
              <CommunicationStatusOverlay
                view={activeCommunicationView}
                onRetry={retryActiveCommunication}
              />
              <MessageList
                sceneId={activeSceneId}
                onSubmitUserMessage={submitUserMessage}
                submitDisabled={sendMessageMutation.isPending}
              />
              <Composer
                sceneId={activeSceneId}
                disabled={sendMessageMutation.isPending}
                placeholder={`Send to ${agentInstance.agent_definition_id}, instance ${agentInstance.instance_id}`}
                onReset={resetChat}
                onSubmit={submitUserMessage}
              />
            </>
          )}
        </div>
      </section>

      {showTerminalPanel ? (
        <>
          <div
            role="separator"
            aria-label="调整对话区和终端区宽度"
            aria-orientation="vertical"
            aria-valuemin={MIN_TERMINAL_PANEL_WIDTH_PX}
            aria-valuemax={MAX_TERMINAL_PANEL_WIDTH_PX}
            aria-valuenow={Math.round(terminalPanelWidth)}
            tabIndex={0}
            title="拖动调整对话区和终端区宽度，双击恢复默认宽度"
            onDoubleClick={() => setTerminalPanelWidth(clampTerminalPanelWidth(DEFAULT_TERMINAL_PANEL_WIDTH_PX))}
            onKeyDown={(event) => {
              if (!["ArrowLeft", "ArrowRight", "Home", "End", "Enter"].includes(event.key)) return
              event.preventDefault()
              if (event.key === "ArrowLeft") setTerminalPanelWidth((value) => clampTerminalPanelWidth(value + 16))
              if (event.key === "ArrowRight") setTerminalPanelWidth((value) => clampTerminalPanelWidth(value - 16))
              if (event.key === "Home") setTerminalPanelWidth(clampTerminalPanelWidth(MAX_TERMINAL_PANEL_WIDTH_PX))
              if (event.key === "End") setTerminalPanelWidth(clampTerminalPanelWidth(MIN_TERMINAL_PANEL_WIDTH_PX))
              if (event.key === "Enter") setTerminalPanelWidth(clampTerminalPanelWidth(DEFAULT_TERMINAL_PANEL_WIDTH_PX))
            }}
            onPointerDown={handleTerminalSplitDragStart}
            className="group relative z-10 flex w-2 cursor-col-resize items-stretch justify-center bg-stone-300/70 transition-colors hover:bg-stone-400/80 focus:outline-none focus:ring-2 focus:ring-stone-500"
          >
            <div className="my-2 w-px rounded-full bg-stone-500/40 transition-colors group-hover:bg-stone-700/70" />
          </div>

          <div className="flex min-h-0 min-w-0">
            {activeSceneId ? <TerminalPanelContainer sceneId={activeSceneId} workspacePath={currentWorkspacePath} /> : null}
          </div>
        </>
      ) : null}
    </div>
    </>
  )
}

function closeEventClient(
  eventClientsRef: { current: Map<string, SseClient<AgentEvent>> },
  sceneId: string,
) {
  const client = eventClientsRef.current.get(sceneId)
  if (!client) return
  client.close()
  eventClientsRef.current.delete(sceneId)
}

async function loadSceneTerminalSessions(
  sceneId: string,
  workspacePath: string,
  agentInstanceId: string,
): Promise<TerminalSession[]> {
  const terminals = await listSceneTerminals(sceneId, workspacePath)
  const sessions = await Promise.all(terminals.map(async (terminal) => {
    try {
      return await loadTerminalSession(sceneId, workspacePath, terminal, agentInstanceId)
    } catch (error) {
      console.warn("[chat] hydrate terminal output failed:", terminal.terminal_id, error)
      return null
    }
  }))
  return sessions.filter((session): session is TerminalSession => session !== null)
}

async function loadTerminalSession(
  sceneId: string,
  workspacePath: string,
  terminal: SceneTerminal,
  agentInstanceId: string,
): Promise<TerminalSession | null> {
  const command = terminal.latest_command
  if (!command) return null

  const output = await readSceneTerminalOutput(sceneId, terminal.terminal_id, {
    workspace_path: workspacePath,
    command_id: command.command_id,
    mode: "tail",
    tail_lines: LATEST_TERMINAL_OUTPUT_LINE_LIMIT,
    limit_chars: LATEST_TERMINAL_OUTPUT_CHAR_LIMIT,
  })

  return {
    id: command.command_id,
    terminalId: terminal.terminal_id,
    commandVisible: true,
    toolCallId: command.tool_call_id ?? command.command_id,
    commandLine: command.command_line,
    cwd: command.actual_cwd || terminal.cwd || workspacePath,
    shell: command.shell || terminal.shell,
    status: terminalSessionStatus(command.status, command.exit_code),
    output: output.text
      ? [{
          terminal_session_id: command.command_id,
          terminal_id: terminal.terminal_id,
          tool_call_id: command.tool_call_id ?? command.command_id,
          stream: "pty",
          chunk: output.text,
          chunk_index: output.start_chunk_index ?? 0,
          encoding: "utf-8",
        }]
      : [],
    exitCode: command.exit_code,
    agentInstanceId,
  }
}

function terminalSessionStatus(commandStatus: string, exitCode?: number | null): TerminalSession["status"] {
  if (commandStatus === "running" || commandStatus === "accepted") return "running"
  if (commandStatus === "completed" && exitCode === 0) return "completed"
  return "failed"
}

function closeAllEventClients(eventClientsRef: { current: Map<string, SseClient<AgentEvent>> }) {
  for (const client of eventClientsRef.current.values()) {
    client.close()
  }
  eventClientsRef.current.clear()
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value))
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function AgentStatusBadge({
  status,
  hasInstance,
}: {
  status: string
  hasInstance: boolean
}) {
  const view = getAgentInstanceStatusView(status, hasInstance)
  const classes = statusToneClasses(view.tone)
  return (
    <span
      className={`inline-block size-2 shrink-0 rounded-full ${classes.dot}`}
      title={`Agent 实例状态：${view.label}`}
      aria-label={`Agent 实例状态：${view.label}`}
    />
  )
}

function getAgentInstanceStatusView(status: string, hasInstance: boolean): AgentInstanceStatusViewModel {
  if (!hasInstance) return { label: "未创建", tone: "neutral" }
  if (status === "running") return { label: "执行中", tone: "ok" }
  if (status === "paused") return { label: "等待用户", tone: "warning" }
  if (status === "failed" || status === "cancelled") return { label: "已停止", tone: "danger" }
  if (status === "completed") return { label: "已完成", tone: "neutral" }
  return { label: "空闲", tone: "neutral" }
}

/**
 * Scene 级前后端通信状态浮层。把 SSE 长连、heartbeat 保活、自动恢复三个底层
 * 子流程的视觉表现合并为单一浮层组件——scene 内所有 agent 实例共享一个。
 *
 * 渲染策略：
 * - 「正常 / 未连接」等用户无需关注的中性状态：紧凑的 wifi 图标，悬浮在
 *   对话气泡列表面板左上角。
 * - 「连接中 / 重连中 / 待恢复 / 通信异常 / 连接失败」等异常或过渡状态：
 *   展开为带状态描述与「重新连接」按钮的小卡片，仍以浮层形式叠在面板上，
 *   不占用聊天面板的布局空间。
 */
function CommunicationStatusOverlay({
  view,
  onRetry,
}: {
  view: StatusViewModel | null
  onRetry: () => void
}) {
  if (!view) return null
  const Icon = view.tone === "danger" ? WifiOff : Wifi
  const colorClass = communicationIconColorForTone(view.tone)
  // 任何 pending/warning/danger 都展开为卡片浮层，避免错误信息只靠图标颜色
  // 难以察觉；只有 ok / neutral 状态保持紧凑图标。
  const isCompact = view.tone === "ok" || view.tone === "neutral"
  if (isCompact) {
    return (
      <span
        className={`pointer-events-auto absolute left-3 top-3 z-10 inline-flex items-center justify-center rounded-full p-1 transition-colors hover:bg-white/70 hover:shadow-sm hover:backdrop-blur-sm ${colorClass}`}
        title={`前后端通信：${view.detail}`}
        aria-label={`前后端通信：${view.label}`}
        role="status"
      >
        <Icon className="size-4" aria-hidden="true" />
      </span>
    )
  }
  const classes = statusToneClasses(view.tone)
  const headline = view.bannerText ?? view.detail
  const showDetail = Boolean(view.detail) && view.detail !== headline
  return (
    <div
      className={`pointer-events-auto absolute left-3 top-3 z-10 flex max-w-md items-start gap-2 rounded-md border px-3 py-2 text-xs shadow-md ${classes.banner}`}
      role={view.tone === "danger" ? "alert" : "status"}
      aria-label={`前后端通信：${view.label}`}
    >
      <Icon
        className={`mt-0.5 size-4 shrink-0 ${colorClass} ${view.isBusy ? "animate-pulse" : ""}`}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">
        <div className="font-medium">{headline}</div>
        {showDetail ? (
          <div className="mt-0.5 text-[11px] opacity-80">{view.detail}</div>
        ) : null}
      </div>
      {view.canRetry ? (
        <button
          type="button"
          onClick={onRetry}
          className={`shrink-0 rounded-md border px-2 py-1 text-[11px] font-medium ${classes.button}`}
        >
          重新连接
        </button>
      ) : null}
    </div>
  )
}

function communicationIconColorForTone(tone: StatusTone): string {
  if (tone === "ok") return "text-emerald-600"
  if (tone === "pending") return "text-amber-500"
  if (tone === "warning") return "text-amber-600"
  if (tone === "danger") return "text-red-600"
  return "text-stone-400"
}

function statusToneClasses(tone: StatusTone): {
  badge: string
  banner: string
  button: string
  dot: string
} {
  if (tone === "ok") {
    return {
      badge: "bg-emerald-50 text-emerald-700",
      banner: "border-emerald-200 bg-emerald-50 text-emerald-900",
      button: "border-emerald-300 bg-white text-emerald-800 hover:bg-emerald-100",
      dot: "bg-emerald-600",
    }
  }
  if (tone === "pending") {
    return {
      badge: "bg-sky-50 text-sky-700",
      banner: "border-sky-200 bg-sky-50 text-sky-900",
      button: "border-sky-300 bg-white text-sky-800 hover:bg-sky-100",
      dot: "bg-sky-600",
    }
  }
  if (tone === "warning") {
    return {
      badge: "bg-amber-50 text-amber-800",
      banner: "border-amber-300 bg-amber-50 text-amber-950",
      button: "border-amber-300 bg-white text-amber-900 hover:bg-amber-100",
      dot: "bg-amber-500",
    }
  }
  if (tone === "danger") {
    return {
      badge: "bg-red-50 text-red-700",
      banner: "border-red-200 bg-red-50 text-red-900",
      button: "border-red-300 bg-white text-red-800 hover:bg-red-100",
      dot: "bg-red-600",
    }
  }
  return {
    badge: "bg-stone-100 text-stone-600",
    banner: "border-stone-300 bg-stone-50 text-stone-800",
    button: "border-stone-300 bg-white text-stone-700 hover:bg-stone-100",
    dot: "bg-stone-500",
  }
}

function TokenMeterContainer({ sceneId }: { sceneId: string }) {
  const { lastTokenUsage, contextWindowMax } = useChatStore(useShallow((state) => {
    const slice = state.scenes[sceneId]
    return {
      lastTokenUsage: slice?.lastTokenUsage ?? null,
      contextWindowMax: slice?.contextWindowMax ?? null,
    }
  }))
  return (
    <TokenMeter
      lastTokenUsage={lastTokenUsage}
      contextWindowMax={contextWindowMax}
    />
  )
}

function TerminalPanelContainer({ sceneId, workspacePath }: { sceneId: string; workspacePath: string | null }) {
  const terminalSessions = useChatStore((state) => state.scenes[sceneId]?.terminalSessions ?? EMPTY_TERMINAL_SESSIONS)
  const removeTerminalSessions = useChatStore((state) => state.removeTerminalSessions)
  const handleCloseTerminal = useCallback(async (terminalId: string) => {
    if (!workspacePath) throw new Error("缺少 workspacePath，无法关闭终端。")
    await deleteSceneTerminal(sceneId, terminalId, workspacePath)
    removeTerminalSessions(sceneId, terminalId)
  }, [removeTerminalSessions, sceneId, workspacePath])
  return <TerminalPanel sessions={terminalSessions} onCloseTerminal={workspacePath ? handleCloseTerminal : undefined} />
}

function SceneTabsBar({
  openedScenes,
  activeSceneId,
  onSelectTab,
  onCloseTab,
  onNewScene,
}: {
  openedScenes: SceneTabViewModel[]
  activeSceneId: string | null
  onSelectTab: (sceneId: string) => void
  onCloseTab: (sceneId: string) => void
  onNewScene: () => void
}) {
  return (
    <div className="flex h-full w-full min-w-0 max-w-full items-end justify-start gap-3 overflow-x-auto px-3 text-[11px]">
      <button
        type="button"
        onClick={onNewScene}
        className="electron-no-drag mb-1 mr-1 inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-slate-400 transition hover:bg-white/8 hover:text-white"
        title="返回场景选择页面并创建新对话"
      >
        <Plus size={12} />
        新对话
      </button>
      {openedScenes.map((slice) => {
        const isActive = slice.sceneId === activeSceneId
        return (
          <div
            key={slice.sceneId}
            className={[
              "electron-no-drag group inline-flex items-center gap-1.5 px-2 transition",
              isActive ? ACTIVE_SCENE_TAB_CLASS : INACTIVE_SCENE_TAB_CLASS,
            ].join(" ")}
          >
            <button
              type="button"
              onClick={() => onSelectTab(slice.sceneId)}
              className="electron-no-drag flex min-w-0 max-w-48 items-center gap-1.5"
              title={`${slice.sceneName}\nID ${slice.sceneId}\n${slice.messageCount} 条消息·${slice.runStatus}`}
            >
              <span className="truncate">{slice.sceneName}</span>
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onCloseTab(slice.sceneId)
              }}
              className={[
                "electron-no-drag inline-flex size-4 items-center justify-center rounded",
                isActive ? ACTIVE_SCENE_TAB_CLOSE_CLASS : INACTIVE_SCENE_TAB_CLOSE_CLASS,
              ].join(" ")}
              title="关闭该对话 Tab"
            >
              <X size={12} />
            </button>
          </div>
        )
      })}
    </div>
  )
}

function ProjectLoadingPlaceholder({
  workspacePath,
  isLoading,
  error,
  onRetry,
}: {
  workspacePath: string
  isLoading: boolean
  error: string | null
  onRetry: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <div className="w-full max-w-md rounded-2xl border border-stone-300 bg-white/70 p-6 shadow-sm text-center">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 text-sm text-stone-600">
            <Loader2 size={16} className="animate-spin" />
            正在登记项目 {workspacePath} ...
          </div>
        ) : error ? (
          <>
            <div className="text-sm text-red-700">登记项目失败：{error}</div>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:border-stone-500"
            >
              <RefreshCcw size={12} />
              重试
            </button>
          </>
        ) : (
          <div className="text-sm text-stone-500">准备中...</div>
        )}
      </div>
    </div>
  )
}

function WorkspacePicker({
  value,
  onChange,
  isLoading,
  error,
  onOpen,
}: {
  value: string
  onChange: (value: string) => void
  isLoading: boolean
  error: string | null
  onOpen: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <div className="w-full max-w-xl rounded-2xl border border-stone-300 bg-white/70 p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-stone-900 text-white">
            <FolderOpen size={20} />
          </div>
          <div>
            <div className="text-base font-semibold text-stone-950">Open workspace</div>
            <div className="mt-1 text-sm text-stone-500">Enter a project path accessible by the backend service.</div>
          </div>
        </div>
        <div className="mt-5 flex gap-2">
          <input
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") onOpen()
            }}
            className="min-w-0 flex-1 rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-stone-500"
            placeholder="Example: G:\\project\\AgentRuntime"
          />
          <button
            onClick={onOpen}
            disabled={isLoading || !value.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-300"
          >
            {isLoading ? <Loader2 size={16} className="animate-spin" /> : <FolderOpen size={16} />}
            Open
          </button>
        </div>
        {error ? <div className="mt-3 text-sm text-red-700">{error}</div> : null}
      </div>
    </div>
  )
}

function SceneAttachPlaceholder({
  sceneId,
  isAttaching,
  error,
  onRetry,
}: {
  sceneId: string
  isAttaching: boolean
  error: string | null
  onRetry: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <div className="w-full max-w-md rounded-2xl border border-stone-300 bg-white/70 p-6 shadow-sm text-center">
        {isAttaching ? (
          <div className="flex items-center justify-center gap-2 text-sm text-stone-600">
            <Loader2 size={16} className="animate-spin" />
            正在连接场景 {sceneId} ...
          </div>
        ) : error ? (
          <>
            <div className="text-sm text-red-700">连接场景失败：{error}</div>
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:border-stone-500"
            >
              <RefreshCcw size={12} />
              重试
            </button>
          </>
        ) : (
          <div className="text-sm text-stone-500">等待连接 {sceneId} ...</div>
        )}
      </div>
    </div>
  )
}

function RuntimePolicySwitcher({
  agent,
  instance,
  policies,
  isSwitching,
  error,
  onSwitch,
}: {
  agent: AgentDefinition | null
  instance: AgentRuntimeInstance
  policies: LlmExecutionPolicy[]
  isSwitching: boolean
  error: string | null
  onSwitch: (policyGroupId: string) => void
}) {
  const allowedPolicies = useMemo(() => filterPoliciesForAgent(policies, agent), [agent, policies])
  const currentPolicy = instance.llm_policy_group_id
    ? allowedPolicies.find((policy) => policy.policy_group_id === instance.llm_policy_group_id) ?? null
    : null
  const currentLabel = currentPolicy
    ? currentPolicy.name ?? currentPolicy.policy_group_id
    : instance.llm_policy_group_id
      ? instance.llm_policy_group_id
      : "直接模型"
  const isDisabled = isSwitching || allowedPolicies.length === 0
  return (
    <div className="flex min-w-0 items-center gap-2">
      <div
        className={`relative inline-flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] transition-colors ${
          isDisabled ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:bg-stone-900/[0.04]"
        }`}
        title={`LLM 策略：${currentLabel}`}
      >
        <Cpu size={12} className="shrink-0 text-stone-500" aria-hidden />
        <span className="max-w-[180px] truncate font-medium text-stone-800">{currentLabel}</span>
        {isSwitching ? (
          <Loader2 size={11} className="shrink-0 animate-spin text-stone-400" aria-hidden />
        ) : (
          <ChevronDown size={11} className="shrink-0 text-stone-400" aria-hidden />
        )}
        <select
          value={instance.llm_policy_group_id ?? ""}
          onChange={(event) => {
            if (event.target.value && event.target.value !== instance.llm_policy_group_id) onSwitch(event.target.value)
          }}
          disabled={isDisabled}
          aria-label="切换 LLM 策略"
          className="absolute inset-0 cursor-pointer opacity-0 disabled:cursor-not-allowed"
        >
          {!instance.llm_policy_group_id ? <option value="">直接模型</option> : null}
          {allowedPolicies.map((policy) => (
            <option key={policy.policy_group_id} value={policy.policy_group_id}>
              {policy.name ?? policy.policy_group_id}
            </option>
          ))}
        </select>
      </div>
      {error ? <div className="max-w-48 truncate text-[11px] text-red-700">{error}</div> : null}
    </div>
  )
}

function filterPoliciesForAgent(policies: LlmExecutionPolicy[], agent: AgentDefinition | null) {
  const allowedPolicyGroupIds = agent?.allowed_llm_policy_group_ids ?? []
  if (!agent || allowedPolicyGroupIds.length === 0) return policies
  const allowed = new Set(allowedPolicyGroupIds)
  return policies.filter((policy) => allowed.has(policy.policy_group_id))
}
