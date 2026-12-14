import { useMutation, useQueryClient } from "@tanstack/react-query"
import { X } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useNavigate } from "react-router-dom"

import {
  attachScene,
  createSceneChatBubble,
  deleteSceneTerminal,
  detachScene,
  detachSceneBeacon,
  healthCheck,
  getSceneInventory,
  getInteractionBubble,
  listSceneChatBubbles,
  listSceneTerminals,
  patchSceneChatBubble,
  readSceneTerminalOutput,
  type AgentParentChildRelationResponse,
  type AgentRuntimeInstance,
  type ChatBubbleMessageDto,
  type CreateChatBubbleMessageRequest,
  type SceneTerminal,
} from "@/features/chat/api/agentRuntimeApi"
import { type UserMessageAttachment } from "@/features/chat/api/fileResourceApi"
import { listCommunicationMessagesWithMeta } from "@/features/chat/api/communicationApi"
import { conversationMessageToCreateRequest } from "@/features/chat/runtime/conversationEventProjector"
import type { AgentEvent } from "@/features/chat/model/agentEvents"
import { hasUserWait, validStatus } from "@/features/chat/model/instanceStatus.rules"
import type { ChatMessage, InteractionSelection, QueuedUserMessage, TerminalSession } from "@/features/chat/model/chatTypes"
import { type Scene } from "@/features/chat/api/sceneApi"
import {
  ProjectLoadingPlaceholder,
  SceneAttachPlaceholder,
  WorkspacePicker,
} from "@/features/chat/components/ChatPlaceholders"
import { MessageList } from "@/features/chat/components/MessageList"
import { chatAgentRuntimeScopeId } from "@/features/chat/model/chatAgentScope"
import { chatEventCoordinator } from "@/features/chat/runtime/chatEventCoordinator"
import { chatTimelineDebug } from "@/features/chat/runtime/chatTimelineDebug"
import { collectChatPerformanceGauges } from "@/features/chat/runtime/chatPerformanceMetrics"
import { performanceMonitor } from "@/shared/performance/performanceMonitor"
import { DesktopChatView } from "@/features/chat/components/DesktopChatView"
import { MobileChatView } from "@/features/chat/components/MobileChatView"
import type { ChatViewProps, MobileChatPanel } from "@/features/chat/components/chatViewTypes"
import { SceneSelector, type SceneFallbackLlm } from "@/features/chat/components/SceneSelector"
import { SceneTabsBar, type SceneTabViewModel } from "@/features/chat/components/SceneTabsBar"
import {
  getAgentRuntimeState,
  markAgentScopesHydrating,
  markAgentScopesHydrationFailed,
  shouldHydrateLocalOutboxSnapshot,
  useChatStore,
  type AgentScopedChatBubbleHydration,
  type SceneRestoreReason,
  type SceneSlice,
} from "@/features/chat/model/chatStore"
import { type WorkspaceGitStatusResponse } from "@/features/chat/api/workspacesApi"
import { useSceneUiStore } from "@/features/chat/model/sceneStore"
import {
  claimScene,
  releaseScene,
  subscribeOccupiedKeys,
} from "@/features/chat/sceneClaimRegistry"
import { useLaspDesktopSessionBridge } from "@/features/chat/lasp/useLaspDesktopSessionBridge"
import { useChatBubblePersistence } from "@/features/chat/hooks/useChatBubblePersistence"
import { useChatPageController } from "@/features/chat/hooks/useChatPageController"
import {
  acknowledgeChatBubblePersistenceSnapshot,
  listChatBubblePersistenceSnapshots,
  replayChatBubblePersistenceSnapshots,
  saveChatBubblePersistenceSnapshot,
  type ChatBubblePersistenceOutboxEntry,
} from "@/features/chat/runtime/chatBubblePersistenceOutbox"
import { rehydrateAgentChatBubbles } from "@/features/chat/runtime/agentScopedChatBubbleRehydration"
import { useSceneCommunication } from "@/features/chat/hooks/useSceneCommunication"
import {
  getCommunicationView,
  hasRecentSseActivity,
  hasUsableSseTransport,
  IDLE_COMMUNICATION_HEALTH_STATE,
  shouldRecoverStaleHeartbeat,
  sameCommunicationStatus,
  type CommunicationHealthState,
} from "@/features/chat/runtime/communicationHealth"
import { normalizeHydratedTerminalText } from "@/features/chat/components/terminalXtermPresentation"
import { insertTextBlockAtRange } from "@/features/chat/model/composerText"
import { useAgentInteractionSoundNotifications } from "@/features/chat/runtime/agentInteractionSound"
import {
  CHAT_BUBBLE_CONTENT_DELTA_PERSIST_DELAY_MS,
  CHAT_DEBUG_STORAGE_KEY,
  HEARTBEAT_STALE_WATCHDOG_INTERVAL_MS,
  LATEST_COMMUNICATION_CURSOR_EVENT_LIMIT,
  LATEST_TERMINAL_OUTPUT_CHAR_LIMIT,
  LATEST_TERMINAL_OUTPUT_LINE_LIMIT,
  SCENE_CACHE_POLICY_INTERVAL_MS,
  SCENE_ATTACH_HYDRATE_REQUEST_TIMEOUT_MS,
} from "@/features/chat/runtime/runtimeConfig"
import { usePageLifecycleState } from "@/shared/hooks/usePageLifecycleState"
import { useIsMobileRuntimeLayout } from "@/shared/hooks/useRuntimeLayoutMode"
import { detectRuntimeClientKind, getOrCreateRuntimeDeviceId } from "@/shared/api/runtimeAccess"
import { createClientId } from "@/shared/utils/clientId"
import { useShallow } from "zustand/react/shallow"

type AgentScopedChatBubbleLoadResult =
  | {
      status: "fulfilled"
      agentInstanceId: string
      bubbles: ChatBubbleMessageDto[]
    }
  | {
      status: "rejected"
      agentInstanceId: string
      error: unknown
    }

type ActiveSceneSummary = {
  taskId: string | null
  agentInstance: AgentRuntimeInstance | null
  agentInstancesById: Record<string, AgentRuntimeInstance>
  agentInstanceOrder: string[]
  rootAgentInstanceId: string | null
  selectedAgentInstanceId: string | null
  parentChildRelations: AgentParentChildRelationResponse[]
  runStatus: SceneSlice["runStatus"]
  streamId: string | null
  activeAgentTerminalCount: number
}

const EMPTY_AGENT_INSTANCES_BY_ID: Record<string, AgentRuntimeInstance> = {}
const EMPTY_AGENT_INSTANCE_ORDER: string[] = []
const EMPTY_PARENT_CHILD_RELATIONS: AgentParentChildRelationResponse[] = []
const EMPTY_ACTIVE_SCENE_SUMMARY: ActiveSceneSummary = {
  taskId: null,
  agentInstance: null,
  agentInstancesById: EMPTY_AGENT_INSTANCES_BY_ID,
  agentInstanceOrder: EMPTY_AGENT_INSTANCE_ORDER,
  rootAgentInstanceId: null,
  selectedAgentInstanceId: null,
  parentChildRelations: EMPTY_PARENT_CHILD_RELATIONS,
  runStatus: "created",
  streamId: null,
  activeAgentTerminalCount: 0,
}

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

function hasActiveSseTransport(state: CommunicationHealthState): boolean {
  return hasUsableSseTransport(state) || hasRecentSseActivity(state)
}

function preserveSseStatusForActiveTransport(
  state: CommunicationHealthState,
  fallback: CommunicationHealthState["sseStatus"],
): CommunicationHealthState["sseStatus"] {
  return hasActiveSseTransport(state) ? "connected" : fallback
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
  return {
    cacheTier: scene.cacheTier,
    isDirty: scene.isDirty,
    isRestoring: scene.isRestoring,
    lastSeq: scene.lastSeq,
    agentInventorySize: scene.agentInstanceOrder.length,
    selectedAgentInstanceId: scene.selectedAgentInstanceId,
    runStatus: scene.runStatus,
  }
}

function backendControlPlaneErrorMessage(error: unknown): string {
  const detail = error instanceof Error ? error.message : String(error || "")
  return detail
    ? `后端控制面无响应或健康检查失败：${detail}`
    : "后端控制面无响应或健康检查失败。"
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

function textFormatValue(value: unknown, fallback: ChatBubbleMessageDto["text_format"]): ChatBubbleMessageDto["text_format"] {
  return value === "html" || value === "markdown" || value === "json" || value === "diff" || value === "plain_text"
    ? value
    : fallback
}


function localChatBubbleFromRequest(sceneId: string, body: CreateChatBubbleMessageRequest, createdAt: string): ChatBubbleMessageDto {
  const agentInstanceId = chatBubbleRequestAgentInstanceId(body)
  if (!agentInstanceId) throw new Error("ChatBubble snapshot requires agent_instance_id")
  return {
    bubble_id: body.bubble_id ?? createClientId("chat-bubble"),
    scene_id: sceneId,
    agent_instance_id: agentInstanceId,
    task_id: body.task_id ?? null,
    conversation_id: body.conversation_id ?? null,
    role: body.role,
    status: body.status ?? "completed",
    text: body.text,
    text_format: body.text_format ?? (body.role === "user" ? "plain_text" : "markdown"),
    channel: body.channel ?? "web",
    client_message_id: body.client_message_id ?? null,
    backend_message_id: body.backend_message_id ?? null,
    pending_message_id: body.pending_message_id ?? null,
    interaction_options: body.interaction_options ?? [],
    interaction_state: body.interaction_state ?? "none",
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

function isExecutionProcessBubbleSnapshot(body: CreateChatBubbleMessageRequest): boolean {
  return body.metadata?.bubble_kind === "execution_process"
}

function chatBubbleRequestAgentInstanceId(body: CreateChatBubbleMessageRequest): string | null {
  return textValue(body.agent_instance_id) ?? textValue(body.metadata?.agent_instance_id)
}

function shouldHydratePersistedBubble(
  sceneId: string,
  bubble: ChatBubbleMessageDto,
): boolean {
  const agentInstanceId = textValue(bubble.agent_instance_id)
  if (!agentInstanceId) return false
  const current = getAgentRuntimeState(sceneId, agentInstanceId)?.messages.find((message) => message.id === bubble.bubble_id)
  if (!current) return true
  const localSeq = numberValue(current.content.metadata?.communication_seq) ?? 0
  return chatBubbleCommunicationSeq(bubble) >= localSeq
}

export function ChatPage() {
  const navigate = useNavigate()
  const currentWorkspacePath = useSceneUiStore((state) => state.currentWorkspacePath)
  const composerTextAreaRef = useRef<HTMLTextAreaElement | null>(null)
  const claimedSceneKeysRef = useRef<Set<string>>(new Set())
  const attachSceneInFlightRef = useRef<Map<string, symbol>>(new Map())
  const chatBubblePersistence = useChatBubblePersistence()
  const replyAttempts = useRef(new WeakMap<object, { signature: string; clientMessageId: string }>())
  const lifecycleState = usePageLifecycleState()
  const isMobileLayout = useIsMobileRuntimeLayout()
  const [mobileSendDiagnostic, setMobileSendDiagnostic] = useState<string | null>(null)
  const mobileSendDiagnosticTimerRef = useRef<number | null>(null)
  useEffect(() => performanceMonitor.registerGaugeProvider("chat", collectChatPerformanceGauges), [])
  const recordMobileChatDebugLog = useCallback((label: string, payload?: unknown) => {
    chatDebug(label, payload)
  }, [])
  const showMobileSendDiagnostic = useCallback((message: string | null) => {
    if (mobileSendDiagnosticTimerRef.current !== null) {
      window.clearTimeout(mobileSendDiagnosticTimerRef.current)
      mobileSendDiagnosticTimerRef.current = null
    }
    if (message) {
      recordMobileChatDebugLog("mobile.diagnostic", { message })
    }
    setMobileSendDiagnostic(message)
    if (message) {
      mobileSendDiagnosticTimerRef.current = window.setTimeout(() => {
        setMobileSendDiagnostic(null)
        mobileSendDiagnosticTimerRef.current = null
      }, 4800)
    }
  }, [recordMobileChatDebugLog])
  useEffect(() => {
    return () => {
      if (mobileSendDiagnosticTimerRef.current !== null) {
        window.clearTimeout(mobileSendDiagnosticTimerRef.current)
        mobileSendDiagnosticTimerRef.current = null
      }
    }
  }, [])

  useAgentInteractionSoundNotifications()
  const lifecycleStateRef = useRef(lifecycleState)
  // restoreSceneCommunication 在文件下方声明，通过稳定 ref 供通信 manager 调用。
  const restoreSceneCommunicationRef = useRef<(sceneId: string, reason: Exclude<SceneRestoreReason, null>) => void>(() => undefined)
  // chatStore actions (per-scene)
  const openSceneInChatStore = useChatStore((state) => state.openScene)
  const closeSceneInChatStore = useChatStore((state) => state.closeScene)
  const setActiveScene = useChatStore((state) => state.setActiveScene)
  const applySceneCachePolicy = useChatStore((state) => state.applySceneCachePolicy)
  const markSceneDirty = useChatStore((state) => state.markSceneDirty)
  const markSceneRestoring = useChatStore((state) => state.markSceneRestoring)
  const selectAgentInstance = useChatStore((state) => state.selectAgentInstance)
  const closeAgentInstancePanel = useChatStore((state) => state.closeAgentInstancePanel)
  const setStreamId = useChatStore((state) => state.setStreamId)
  const hydrateTerminalSessions = useChatStore((state) => state.hydrateTerminalSessions)
  const restoreQueuedUserMessages = useChatStore((state) => state.restoreQueuedUserMessages)
  const clearAllScenes = useChatStore((state) => state.clearAllScenes)
  // chatStore selectors (active slice + opened scenes)
  const activeSceneId = useChatStore((state) => state.activeSceneId)
  const activeSceneSummary = useChatStore(useShallow((state): ActiveSceneSummary => {
    const slice = state.activeSceneId ? state.scenes[state.activeSceneId] ?? null : null
    if (!slice) return EMPTY_ACTIVE_SCENE_SUMMARY
    const activeAgentInstanceId = slice.selectedAgentInstanceId ?? slice.agentInstance?.instance_id ?? slice.rootAgentInstanceId
    const activeAgentTerminalCount = activeAgentInstanceId
      ? getAgentRuntimeState(slice.sceneId, activeAgentInstanceId)?.terminalSessions.length ?? 0
      : 0
    return {
      taskId: slice.taskId,
      agentInstance: slice.agentInstance,
      agentInstancesById: slice.agentInstances,
      agentInstanceOrder: slice.agentInstanceOrder,
      rootAgentInstanceId: slice.rootAgentInstanceId,
      selectedAgentInstanceId: slice.selectedAgentInstanceId,
      parentChildRelations: slice.parentChildRelations,
      runStatus: slice.runStatus,
      streamId: slice.streamId,
      activeAgentTerminalCount,
    }
  }))
  const openedSceneIds = useChatStore(useShallow((state) => Object.keys(state.scenes)))
  const openedSceneTabKeys = useChatStore(useShallow((state) =>
    Object.values(state.scenes).map((slice) => JSON.stringify([
      slice.sceneId,
      slice.sceneName,
      hasUserWait(slice.agentInstances),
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
      const [sceneId, sceneName, hasUserWait] = JSON.parse(key) as [string, string, boolean]
      return { sceneId, sceneName, hasUserWait }
    }),
    [openedSceneTabKeys],
  )
  const agentInstance = activeSceneSummary.agentInstance
  const sceneAgentInstances = useMemo(
    () => activeSceneSummary.agentInstanceOrder.flatMap((instanceId) => {
      const instance = activeSceneSummary.agentInstancesById[instanceId]
      return instance ? [instance] : []
    }),
    [activeSceneSummary.agentInstanceOrder, activeSceneSummary.agentInstancesById],
  )
  const rootAgentInstanceId = activeSceneSummary.rootAgentInstanceId
  const selectedAgentInstanceId = activeSceneSummary.selectedAgentInstanceId
  const parentChildRelations = activeSceneSummary.parentChildRelations
  const streamId = activeSceneSummary.streamId
  const [mobilePanel, setMobilePanel] = useState<MobileChatPanel>("chat")
  const [communicationHealthStates, setCommunicationHealthStates] = useState<Record<string, CommunicationHealthState>>({})
  const [sceneTabsPortalElement, setSceneTabsPortalElement] = useState<HTMLElement | null>(null)
  const activeAgentInstanceId = selectedAgentInstanceId ?? agentInstance?.instance_id ?? null
  const isRootAgentPanel = Boolean(activeAgentInstanceId && activeAgentInstanceId === rootAgentInstanceId)
  const communicationHealthStatesRef = useRef<Record<string, CommunicationHealthState>>({})
  const executionMonitorSceneId = activeSceneId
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
    if (!useChatStore.getState().scenes[sceneId]) return
    const current = communicationHealthStatesRef.current[sceneId] ?? IDLE_COMMUNICATION_HEALTH_STATE
    const next = updater(current)
    communicationHealthStatesRef.current[sceneId] = next
    if (sameCommunicationStatus(current, next)) return
    setCommunicationHealthStates((states) => ({ ...states, [sceneId]: next }))
  }, [])

  const removeCommunicationHealthState = useCallback((sceneId: string) => {
    delete communicationHealthStatesRef.current[sceneId]
    setCommunicationHealthStates((currentStates) => {
      if (!currentStates[sceneId]) return currentStates
      const { [sceneId]: _removed, ...rest } = currentStates
      return rest
    })
  }, [])

  const markBackendUnhealthy = useCallback((sceneId: string, error: unknown) => {
    const message = backendControlPlaneErrorMessage(error)
    updateCommunicationHealthState(sceneId, (current) => ({
      ...current,
      backendStatus: "unhealthy",
      lastErrorAt: new Date().toISOString(),
      errorMessage: message,
    }))
    return message
  }, [updateCommunicationHealthState])

  const ensureBackendHealthy = useCallback(async (sceneId: string) => {
    try {
      await healthCheck()
      updateCommunicationHealthState(sceneId, (current) => ({
        ...current,
        backendStatus: "ok",
        errorMessage: current.backendStatus === "unhealthy" ? undefined : current.errorMessage,
      }))
    } catch (error) {
      throw new Error(markBackendUnhealthy(sceneId, error))
    }
  }, [markBackendUnhealthy, updateCommunicationHealthState])

  const queryClient = useQueryClient()

  // 通信运行时（SSE + heartbeat + gap replay + re-attach）由 useSceneCommunication 抽取的 manager 统一管理。
  // 该 hook 提供稳定的 manager 引用；unmount 时自动释放所有 SseClient / setInterval / setTimeout / buffer / cursor / workspace 映射。
  // requestReattach 通过 ref 延迟绑定，事件投影与持久化统一由 Coordinator 接入。
  const sceneCommunication = useSceneCommunication({
    appendEvents: (sceneId, events) => {
      const scene = useChatStore.getState().scenes[sceneId]
      if (!scene) return
      chatEventCoordinator.dispatchLiveEvents(sceneId, events, scene.rootAgentInstanceId)
    },
    requestReattach: (sceneId, reason) => restoreSceneCommunicationRef.current(sceneId, reason),
    updateCommunicationHealth: (sceneId, updater) => updateCommunicationHealthState(sceneId, updater),
    getCommunicationHealth: (sceneId) =>
      communicationHealthStatesRef.current[sceneId] ?? IDLE_COMMUNICATION_HEALTH_STATE,
    markSceneDirty: (sceneId, dirty) => markSceneDirty(sceneId, dirty),
    getSceneStreamId: (sceneId) => useChatStore.getState().scenes[sceneId]?.streamId ?? null,
    isSceneAlive: (sceneId) => Boolean(useChatStore.getState().scenes[sceneId]),
    isLifecycleBackground: () => lifecycleStateRef.current.isBackground,
    fetchCommunicationGap: (streamId, options) => listCommunicationMessagesWithMeta(streamId, options),
    detectStaleScene: (state, nowMs) => shouldRecoverStaleHeartbeat(state, nowMs),
    chatDebug: (label, payload) => chatDebug(label, payload),
    onInventoryProbe: (sceneId, trigger, version) => {
      const clock = useChatStore.getState().scenes[sceneId]?.inventory
      if (trigger === "heartbeat" && version && clock?.floor === version && !clock.refresh) return
      chatEventCoordinator.refreshInventory(sceneId, trigger === "open")
    },
    onGenerationReset: (sceneId, generation) => {
      attachSceneInFlightRef.current.delete(sceneId)
      sceneCommunication.unmarkReattaching(sceneId)
      chatBubblePersistence.clearScene(sceneId)
      chatEventCoordinator.resetSceneTransportGeneration(sceneId, {
        bootId: generation.bootId ?? undefined,
      })
      useChatStore.getState().resetSceneTransportState(sceneId)
    },
    onLacpUpdated: (payload) => {
      if (payload.status && typeof payload.status === "object") {
        queryClient.setQueryData(["chat", "lacp-status"], payload.status)
      } else {
        void queryClient.invalidateQueries({ queryKey: ["chat", "lacp-status"] })
      }
      if (
        payload.registration &&
        typeof payload.registration === "object" &&
        typeof payload.registration.instance_id === "string" &&
        payload.registration.instance_id.trim()
      ) {
        queryClient.setQueryData(
          ["chat", "lacp-instance-registration", payload.registration.instance_id],
          payload.registration,
        )
      }
    },
    onWorkspaceGitStatusUpdated: (payload: WorkspaceGitStatusResponse) => {
      if (!payload || typeof payload.workspace_path !== "string" || !payload.workspace_path.trim()) return
      const normalize = (value: string) => value.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()
      const incomingKey = normalize(payload.workspace_path)
      const activeWorkspacePath = useSceneUiStore.getState().currentWorkspacePath
      if (activeWorkspacePath && normalize(activeWorkspacePath) === incomingKey) {
        queryClient.setQueryData(["workspace", "git-status", activeWorkspacePath], payload)
      }
      queryClient.setQueryData(["workspace", "git-status", payload.workspace_path], payload)
    },
  })

  const detachScenePresence = useCallback(
    (sceneId: string, options: { transport?: "fetch" | "beacon" } = {}) => {
      const workspacePath = sceneCommunication.getSceneWorkspace(sceneId) ?? currentWorkspacePath
      if (!workspacePath) return
      const clientSessionId = sceneCommunication.getClientSessionId(sceneId)
      if (options.transport === "beacon") {
        detachSceneBeacon(sceneId, workspacePath, clientSessionId)
        return
      }
      void detachScene(sceneId, {
        workspace_path: workspacePath,
        client_session_id: clientSessionId,
      }).catch((error) => {
        console.warn("[chat] detach scene presence failed:", { sceneId, clientSessionId, error })
      })
    },
    [currentWorkspacePath, sceneCommunication],
  )

  // 同浏览器多 Tab 重复打开同 scene 的非阻塞提示。仅在 SceneSelector 上点击被占用 scene 时设置。
  const [sceneOccupiedError, setSceneOccupiedError] = useState<string | null>(null)
  // 当前被其他 Tab 感知为已打开的 claim key 集合（全部 workspace）。由 sceneClaimRegistry 订阅推送。
  const [occupiedClaimKeys, setOccupiedClaimKeys] = useState<Set<string>>(() => new Set())
  // 推导出"在当前 workspace 下被其他 Tab 打开的 scene_id 集合"，供 SceneSelector 展示 presence 提示。
  const occupiedSceneIds = useMemo<Set<string>>(() => {
    if (!currentWorkspacePath) return new Set()
    const prefix = `${currentWorkspacePath}::`
    const result = new Set<string>()
    for (const key of occupiedClaimKeys) {
      if (key.startsWith(prefix)) result.add(key.slice(prefix.length))
    }
    return result
  }, [occupiedClaimKeys, currentWorkspacePath])

  const handleBeforeWorkspaceOpen = () => {
    // workspace 切换 → 当前客户端离开所有已打开场景，先主动 detach presence，再关闭本地 SSE/心跳资源。
    for (const sceneId of openedSceneIds) detachScenePresence(sceneId)
    sceneCommunication.closeAllEventClients()
    sceneCommunication.stopAllHeartbeats()
    sceneCommunication.clearAllPendingEvents()
    chatBubblePersistence.clearAll()
    sceneCommunication.clearAllRecoveryRetries()
    sceneCommunication.clearAllHeartbeatQuickRetries()
    sceneCommunication.clearAllSceneWorkspaces()
    sceneCommunication.unmarkAllReattaching()
    sceneCommunication.clearAllCursors()
    attachSceneInFlightRef.current.clear()
    communicationHealthStatesRef.current = {}
    setCommunicationHealthStates({})
    chatEventCoordinator.releaseWorkingSet()
    clearAllScenes()
  }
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
      attachClaim: symbol
    }) => {
      chatTimelineDebug("attach.start", { sceneId: args.sceneId, restoreReason: args.restoreReason ?? null })
      await ensureBackendHealthy(args.sceneId)
      if (attachSceneInFlightRef.current.get(args.sceneId) !== args.attachClaim) throw new Error("Attach superseded")
      const response = await attachScene(args.sceneId, {
        workspace_path: args.workspacePath,
        llm_policy_group_id: args.fallbackLlm?.llm_policy_group_id ?? null,
        client_session_id: sceneCommunication.getClientSessionId(args.sceneId),
        device_id: getOrCreateRuntimeDeviceId(),
        client_kind: detectRuntimeClientKind(),
      })
      // 补水请求（历史气泡 / 最近通信游标 / 终端会话）改为 Promise.allSettled 并行化：
      // 任何一个失败 / 超时都不再阻塞其他补水路径，也不会让 mutation 永远 pending。
      // 这是为了避免出现"attach 已成功，但补水链路里某个 HTTP 卡住 → onSuccess 永不执行 →
      // connectEventStream / startHeartbeat 永不调用 → restoreStatus 永远停在 reattaching"
      // 这种"必须重启程序才好"的状态机不收敛问题。
      // requestJson 已自带默认 60s 兜底超时，挂起的调用会被自动 reject。
      if (attachSceneInFlightRef.current.get(args.sceneId) !== args.attachClaim) throw new Error("Attach superseded")
      if (!sceneCommunication.acceptRuntimeBoot(args.sceneId, response.runtimeBootId)) throw new Error("Attach superseded")
      const attachedAgentInstances = response.agent_instances
      const rootAgentInstanceId = response.root_agent_instance?.instance_id ?? null
      if (!Array.isArray(attachedAgentInstances) || !Array.isArray(response.parent_child_relations)
        || !response.communication_stream_id || !response.event_stream_url
        || (rootAgentInstanceId && response.task?.root_agent_instance_id !== rootAgentInstanceId)) {
        throw new Error("场景实例清单不完整。")
      }
      sceneCommunication.setSceneWorkspace(args.sceneId, args.workspacePath)
      setStreamId(args.sceneId, response.communication_stream_id)
      chatEventCoordinator.setSceneTransportGeneration(args.sceneId, { streamId: response.communication_stream_id,
        bootId: response.runtimeBootId ?? undefined })
      chatEventCoordinator.dispatchInventory(args.sceneId, {
        scene_id: args.sceneId, root_agent_instance_id: rootAgentInstanceId, task_id: response.task?.task_id ?? null,
        inventory_version: response.inventory_version, agent_instances: attachedAgentInstances,
        parent_child_relations: response.parent_child_relations, active_interactions: response.active_interactions,
        interaction_resolutions: response.interaction_resolutions,
      }, false)
      if (!rootAgentInstanceId) throw new Error("当前场景无实例")
      const accepted = useChatStore.getState().scenes[args.sceneId]
      if (!accepted || accepted.rootAgentInstanceId !== rootAgentInstanceId
        || accepted.agentInstances[rootAgentInstanceId]?.task_id !== response.task.task_id) {
        chatEventCoordinator.refreshInventory(args.sceneId, true)
        throw new Error("场景实例绑定已变更，正在重新同步。")
      }
      const attachedAgentInstanceIds = [...new Set(attachedAgentInstances.map((item) => item.instance_id))]
      markAgentScopesHydrating(args.sceneId, attachedAgentInstanceIds)
      const hydrationGenerations: Record<string, number> = {}
      for (const agentInstanceId of attachedAgentInstanceIds) {
        const scopeId = chatAgentRuntimeScopeId(args.sceneId, agentInstanceId, rootAgentInstanceId)
        hydrationGenerations[agentInstanceId] = chatEventCoordinator.beginHydration(scopeId)
      }
      chatTimelineDebug("attach.response", { sceneId: args.sceneId, streamId: response.communication_stream_id, agentCount: attachedAgentInstanceIds.length })
      const [bubbleBatchesResult, latestEventsResult, terminalSessionsResult] = await Promise.allSettled([
        loadAgentScopedChatBubbleBatches(args.sceneId, attachedAgentInstances, rootAgentInstanceId, SCENE_ATTACH_HYDRATE_REQUEST_TIMEOUT_MS),
        listCommunicationMessagesWithMeta(response.communication_stream_id, {
          limit: LATEST_COMMUNICATION_CURSOR_EVENT_LIMIT,
          latest: true,
        }, { timeoutMs: SCENE_ATTACH_HYDRATE_REQUEST_TIMEOUT_MS }),
        loadSceneTerminalSessions(
          args.sceneId,
          args.workspacePath,
          attachedAgentInstanceIds,
          SCENE_ATTACH_HYDRATE_REQUEST_TIMEOUT_MS,
        ),
      ])

      const chatBubbleLoads: AgentScopedChatBubbleLoadResult[] = bubbleBatchesResult.status === "fulfilled"
        ? bubbleBatchesResult.value
        : attachedAgentInstanceIds.map((agentInstanceId) => ({
            status: "rejected" as const,
            agentInstanceId,
            error: bubbleBatchesResult.reason,
          }))
      if (bubbleBatchesResult.status === "rejected") {
        console.warn("[chat] hydrate chat bubbles failed:", bubbleBatchesResult.reason)
      }

      let latestSeq = 0
      if (latestEventsResult.status === "fulfilled") {
        if (attachSceneInFlightRef.current.get(args.sceneId) !== args.attachClaim
          || !sceneCommunication.acceptRuntimeBoot(args.sceneId, latestEventsResult.value.runtimeBootId)) {
          throw new Error("Attach superseded")
        }
        const latestEvents = latestEventsResult.value.messages
        latestSeq = latestEvents[latestEvents.length - 1]?.seq ?? 0
        chatDebug("attach latest communication cursor", {
          sceneId: args.sceneId,
          streamId: response.communication_stream_id,
          restoreReason: args.restoreReason ?? null,
          ...summarizeAgentEvents(latestEvents),
        })
      } else {
        console.warn("[chat] load communication seq cursor failed:", latestEventsResult.reason)
      }

      const terminalSessions: TerminalSession[] =
        terminalSessionsResult.status === "fulfilled" ? terminalSessionsResult.value : []
      if (terminalSessionsResult.status === "rejected") {
        console.warn("[chat] hydrate terminal output failed:", terminalSessionsResult.reason)
      }

      return { sceneId: args.sceneId, response, attachedAgentInstances, chatBubbleLoads, hydrationGenerations, latestSeq, terminalSessions }
    },
    onMutate: (args) => {
      useChatStore.getState().setInventoryAvailability(args.sceneId, "loading")
      const isReattach = sceneCommunication.isReattaching(args.sceneId)
      const isRestoring = isReattach || Boolean(args.restoreReason)
      if (args.restoreReason || isReattach) {
        markSceneRestoring(args.sceneId, true, args.restoreReason ?? "heartbeat_expired")
      }
      // 重连开始：清理 heartbeat error 快重试定时器（如果还有）。
      sceneCommunication.clearHeartbeatQuickRetry(args.sceneId)
      // 用户手动 retry / sse_gap / cold 是新一轮恢复链路，重置 re-attach 退避计数；
      // heartbeat_expired 的后台自动恢复链路需要保留累计 attempt 让退避逐步增大。
      if (args.restoreReason && args.restoreReason !== "heartbeat_expired") {
        sceneCommunication.resetReattachAttempt(args.sceneId)
      }
      updateCommunicationHealthState(args.sceneId, (current) => ({
        ...current,
        // 恢复 attach 期间不主动关闭仍可用的现有 SSE；UI 层也不把它降级成已断开。
        sseStatus: preserveSseStatusForActiveTransport(current, "connecting"),
        backendStatus: "unknown",
        restoreStatus: isRestoring ? "reattaching" : "idle",
        // 重连开始则重置连续错误计数，避免累计旧值干扰后续判定。
        consecutiveHeartbeatErrors: 0,
        errorMessage: undefined,
      }))
    },
    onSuccess: ({ sceneId, response, attachedAgentInstances, chatBubbleLoads, hydrationGenerations, latestSeq, terminalSessions }, variables) => {
      if (attachSceneInFlightRef.current.get(sceneId) !== variables.attachClaim) return
      sceneCommunication.clearRecoveryRetry(sceneId)
      sceneCommunication.clearHeartbeatQuickRetry(sceneId)
      // 重连成功：清空退避计数，后续如果又遇到 expired 从第 1 阶重新调度。
      sceneCommunication.resetReattachAttempt(sceneId)
      markSceneDirty(sceneId, false)
      markSceneRestoring(sceneId, false)
      const now = new Date().toISOString()
      updateCommunicationHealthState(sceneId, (current) => ({
        ...current,
        sseStatus: preserveSseStatusForActiveTransport(current, "connecting"),
        backendStatus: "ok",
        heartbeatStatus: current.heartbeatStatus === "expired" || current.heartbeatStatus === "error" ? "idle" : current.heartbeatStatus,
        restoreStatus: "idle",
        // attach 成功不等于 heartbeat 成功；setting attachedAt 给 stale watchdog 做 fallback，
        // 首次 heartbeat 成功后才写 lastHeartbeatAt（recordHeartbeatResult 管）。
        attachedAt: now,
        consecutiveHeartbeatErrors: 0,
        errorMessage: undefined,
      }))
      const attachSeq = sceneCommunication.attachCheckpoint(sceneId, latestSeq)
      const fulfilledChatBubbleBatches = chatBubbleLoads.flatMap((result) => (
        result.status === "fulfilled"
          ? [{ agentInstanceId: result.agentInstanceId, bubbles: result.bubbles } satisfies AgentScopedChatBubbleHydration]
          : []
      ))
      if (fulfilledChatBubbleBatches.length > 0) {
        for (const batch of fulfilledChatBubbleBatches) {
          const scopeId = chatAgentRuntimeScopeId(sceneId, batch.agentInstanceId, response.root_agent_instance.instance_id)
          const gen = hydrationGenerations[batch.agentInstanceId]
          const applied = typeof gen === "number" && chatEventCoordinator.dispatchBaselineHydration(
            sceneId,
            [batch],
            gen,
            response.root_agent_instance.instance_id,
            undefined,
            { maxSeq: attachSeq },
          )
          if (!applied && typeof gen === "number") chatEventCoordinator.cancelHydration(scopeId, gen)
        }
      }
      const failedAgentInstanceIds = chatBubbleLoads.flatMap((result) => (
        result.status === "rejected" ? [result.agentInstanceId] : []
      ))
      if (failedAgentInstanceIds.length > 0) {
        markAgentScopesHydrationFailed(sceneId, failedAgentInstanceIds)
        for (const failedAgentInstanceId of failedAgentInstanceIds) {
          const scopeId = chatAgentRuntimeScopeId(sceneId, failedAgentInstanceId, response.root_agent_instance.instance_id)
          chatEventCoordinator.cancelHydration(scopeId, hydrationGenerations[failedAgentInstanceId])
        }
        for (const failed of chatBubbleLoads) {
          if (failed.status === "rejected") {
            console.warn("[chat] Agent ChatBubble hydration failed:", failed.agentInstanceId, failed.error)
          }
        }
      }
      restoreChatBubblePersistenceOutbox(sceneId)
      chatEventCoordinator.alignInteractionCards(sceneId)
      chatEventCoordinator.seedAttachedCursor(sceneId, attachSeq)
      sceneCommunication.mergeCursor(sceneId, attachSeq)
      const hydratedSeq = sceneCommunication.getCursor(sceneId)
      chatTimelineDebug("attach.hydration_results", { sceneId, streamId: response.communication_stream_id, bubbleScopeCount: fulfilledChatBubbleBatches.length, failedScopeCount: failedAgentInstanceIds.length, latestSeq, hydratedSeq })
      chatDebug("attach hydrated chat bubbles", {
        sceneId,
        streamId: response.communication_stream_id,
        latestSeq,
        hydratedSeq,
        chatBubbles: fulfilledChatBubbleBatches.reduce((total, batch) => total + batch.bubbles.length, 0),
        chatBubbleScopes: fulfilledChatBubbleBatches.length,
        failedChatBubbleScopes: failedAgentInstanceIds.length,
        scene: summarizeSceneRuntime(useChatStore.getState().scenes[sceneId]),
      })
      hydrateTerminalSessions(sceneId, terminalSessions)
      for (const restoredInstance of attachedAgentInstances) {
        restoreQueuedUserMessages(
          sceneId,
          restoredInstance.pending_user_messages ?? [],
          restoredInstance.instance_id,
        )
        chatEventCoordinator.syncConversationControls(sceneId, restoredInstance.instance_id, response.root_agent_instance.instance_id)
      }
      chatTimelineDebug("attach.connect_sse", { sceneId, streamId: response.communication_stream_id, afterSeq: sceneCommunication.getCursor(sceneId) })
      sceneCommunication.connectEventStream(sceneId, response.event_stream_url)
      // 启动心跳定时器，维持后端按 client_session_id 区分的 scene presence 活跃。
      sceneCommunication.startHeartbeat(sceneId, variables.workspacePath ?? currentWorkspacePath ?? null, response.client_session_id ?? null)
    },
    onError: (error, variables) => {
      if (attachSceneInFlightRef.current.get(variables.sceneId) !== variables.attachClaim) return
      chatEventCoordinator.cancelSceneHydrations(variables.sceneId)
      useChatStore.getState().setInventoryAvailability(variables.sceneId, "error")
      const errorMessage = error instanceof Error ? error.message : "前后端通信连接失败"
      const backendUnhealthy = errorMessage.startsWith("后端控制面无响应")
      const restoreAttempt = Boolean(variables.restoreReason)
      const fatalRestoreError = /(?:\b(?:401|403|404|410|426)\b|not found|not_found|unauthorized|forbidden|permission|权限|不存在|已关闭|protocol|协议)/i.test(errorMessage)
      markSceneRestoring(variables.sceneId, false)
      // scene 存活期间，恢复 attach 的健康检查超时、临时后端无响应、普通网络/代理错误都视为瞬时故障，
      // 继续交给 supervisor 后台退避恢复；只有缺 scene/stream、权限、协议不兼容等致命错误才进入 failed。
      const shouldAutoRetry = !fatalRestoreError && (restoreAttempt || !useChatStore.getState().scenes[variables.sceneId]?.inventory.floor)
      updateCommunicationHealthState(variables.sceneId, (current) => ({
        ...current,
        backendStatus: backendUnhealthy ? "unhealthy" : current.backendStatus,
        sseStatus: shouldAutoRetry
          ? preserveSseStatusForActiveTransport(current, "reconnecting")
          : preserveSseStatusForActiveTransport(
            current,
            backendUnhealthy || current.backendStatus === "unhealthy" ? current.sseStatus : "error",
          ),
        // 自动恢复路径保留 heartbeat 状态作为诊断事实；致命/初始 attach 失败才折叠为明确 error。
        heartbeatStatus: shouldAutoRetry
          ? current.heartbeatStatus
          : current.heartbeatStatus === "expired" || current.heartbeatStatus === "ok"
            ? "error"
            : current.heartbeatStatus,
        restoreStatus: shouldAutoRetry
          ? "reattaching"
          : current.restoreStatus === "reattaching" ? "failed" : current.restoreStatus,
        lastErrorAt: new Date().toISOString(),
        errorMessage: shouldAutoRetry
          ? `${errorMessage}，正在后台自动重试。`
          : errorMessage,
      }))
      if (shouldAutoRetry) {
        sceneCommunication.scheduleRecoveryRetry(variables.sceneId)
      }
    },
    onSettled: (_data, _error, variables) => {
      if (attachSceneInFlightRef.current.get(variables.sceneId) !== variables.attachClaim) return
      attachSceneInFlightRef.current.delete(variables.sceneId)
      sceneCommunication.unmarkReattaching(variables.sceneId)
    },
  })

  const mutateAttachScene = (
    args: Omit<Parameters<typeof attachSceneMutation.mutate>[0], "attachClaim">,
  ): boolean => {
    if (attachSceneInFlightRef.current.has(args.sceneId)) return false
    const claim = Symbol(args.sceneId)
    attachSceneInFlightRef.current.set(args.sceneId, claim)
    attachSceneMutation.mutate({ ...args, attachClaim: claim })
    return true
  }

  const attachSceneAsync = async (
    args: Omit<Parameters<typeof attachSceneMutation.mutateAsync>[0], "attachClaim">,
  ) => {
    if (attachSceneInFlightRef.current.has(args.sceneId)) {
      throw new Error(`Scene ${args.sceneId} 正在建立通信附着，请稍后重试。`)
    }
    const claim = Symbol(args.sceneId)
    attachSceneInFlightRef.current.set(args.sceneId, claim)
    return await attachSceneMutation.mutateAsync({ ...args, attachClaim: claim })
  }

  function enqueueInteractionAnsweredPatch(
    sceneId: string,
    agentInstanceId: string,
    interactionSelection: InteractionSelection,
    source?: ChatMessage,
  ) {
    if (!interactionSelection.confirmed || !interactionSelection.interactionId) return
    const current = chatEventCoordinator.captureInstanceRequest(sceneId, agentInstanceId)
    const bubbleId = interactionSelection.interactionMessageId
    const selected = interactionSelection.optionId ?? null
    const question = source ?? getAgentRuntimeState(sceneId, agentInstanceId)?.messages.find((m) => m.id === bubbleId)
    const saved = listChatBubblePersistenceSnapshots(sceneId).find((item) =>
      item.bubbleId === bubbleId && chatBubbleRequestAgentInstanceId(item.body) === agentInstanceId)
    if (!saved && question?.interactionState === "answered" && (question.selectedOptionId ?? null) === selected) return
    const original = saved?.body ?? (question ? conversationMessageToCreateRequest(sceneId, question) : null)
    const identity = original?.metadata?.interaction_id
    if (!current() || (identity && identity !== interactionSelection.interactionId)) return
    if (saved?.body.interaction_state === "answered" && (saved.body.selected_option_id ?? null) !== selected) return
    const snapshot = saved?.body.interaction_state === "answered" ? saved : original
      ? saveChatBubblePersistenceSnapshot(sceneId, "interaction selection", { ...original,
        interaction_state: "answered", selected_option_id: selected,
      }, saved?.createdAt ?? question!.createdAt) : null
    chatBubblePersistence.enqueue({
      id: `patch-selection:${agentInstanceId}:${bubbleId}`,
      sceneId,
      label: "interaction selection",
      run: async (signal) => {
        if (signal.aborted || !current()) return
        const bubble = await patchSceneChatBubble(sceneId, bubbleId, {
          interaction_state: "answered", selected_option_id: selected,
        }, { signal })
        if (signal.aborted || !current(bubble.runtimeBootId)) return
        if (bubble.scene_id !== sceneId || bubble.agent_instance_id !== agentInstanceId || bubble.bubble_id !== bubbleId
          || (bubble.metadata?.interaction_id && bubble.metadata.interaction_id !== interactionSelection.interactionId)
          || bubble.interaction_state !== "answered" || (bubble.selected_option_id ?? null) !== selected) {
          throw new Error("Interaction ACK mismatch")
        }
        hydratePersistedBubbleAck(sceneId, bubble, agentInstanceId)
        if (snapshot) acknowledgeChatBubblePersistenceSnapshot(snapshot.snapshotId)
      },
    })
  }

  useEffect(() => {
    const prefix = (sceneId?: string) => sceneId ? ["chat", "instance-inventory", sceneId] : ["chat", "instance-inventory"]
    const requests = new Map<string, { token: number; again: boolean }>()
    let serial = 0
    const generations = new WeakMap<object, number>()
    function cancel(sceneId?: string) {
      if (sceneId) requests.delete(sceneId)
      else requests.clear()
      queryClient.removeQueries({ queryKey: prefix(sceneId) })
    }
    function scope(sceneId: string) {
      const workspace = sceneCommunication.getSceneWorkspace(sceneId)
      const generation = chatEventCoordinator.getSceneTransportGeneration(sceneId)
      if (!workspace || !generation?.streamId || !useChatStore.getState().scenes[sceneId]) return null
      if (!generations.has(generation)) generations.set(generation, ++serial)
      return { workspace, key: [...prefix(sceneId), workspace, generation.streamId, generation.bootId ?? null, generations.get(generation)],
        current: () => chatEventCoordinator.getSceneTransportGeneration(sceneId) === generation
          && sceneCommunication.getSceneWorkspace(sceneId) === workspace
          && useChatStore.getState().scenes[sceneId]?.streamId === generation.streamId }
    }
    function refresh(sceneId: string, fresh = false) {
      const context = scope(sceneId)
      if (!context) return
      const previous = requests.get(sceneId)
      if (previous && !fresh) { previous.again = true; return }
      if (previous) cancel(sceneId)
      const request = { token: ++serial, again: false }
      requests.set(sceneId, request)
      const current = () => requests.get(sceneId) === request && context.current()
      void queryClient.fetchQuery({
        queryKey: [...context.key, "snapshot", request.token], retry: false, gcTime: 0, staleTime: 0,
        queryFn: ({ signal }) => getSceneInventory(sceneId, context.workspace, signal),
      }).then((snapshot) => {
        if (!current() || !sceneCommunication.acceptRuntimeBoot(sceneId, snapshot.runtimeBootId)) return
        chatEventCoordinator.dispatchInventory(sceneId, snapshot)
      }).catch(() => {
        if (current()) useChatStore.getState().setInventoryAvailability(sceneId, "error")
      }).finally(() => {
        if (requests.get(sceneId) !== request) return
        requests.delete(sceneId)
        if (request.again && context.current() && useChatStore.getState().scenes[sceneId]?.inventory.refresh) refresh(sceneId)
      })
    }
    chatEventCoordinator.setInventorySink({
      cancel, refresh, answered: enqueueInteractionAnsweredPatch,
      lookup: async (sceneId, owner, bubbleId) => {
        const context = scope(sceneId)
        if (!context) throw new Error("Scene unavailable")
        const result = await queryClient.fetchQuery({
          queryKey: [...context.key, "card", owner, bubbleId], retry: false, staleTime: 0, gcTime: 0,
          queryFn: ({ signal }) => getInteractionBubble(sceneId, owner, bubbleId, signal),
        })
        if (!context.current() || !sceneCommunication.acceptRuntimeBoot(sceneId, result.runtimeBootId)) throw new Error("Stale card")
        return result.bubble
      },
    })
    return () => chatEventCoordinator.setInventorySink(null)
  }, [queryClient, sceneCommunication])

  const controller = useChatPageController({
    activeAgentInstanceId,
    activeAgentTerminalCount: activeSceneSummary.activeAgentTerminalCount,
    activeSceneId,
    composerTextAreaRef,
    currentWorkspacePath,
    enqueueInteractionAnsweredPatch,
    isMobileLayout,
    isRootAgentPanel,
    onBeforeWorkspaceOpen: handleBeforeWorkspaceOpen,
    recordMobileChatDebugLog,
    rootAgentInstanceId,
    showMobileSendDiagnostic,
  })
  const {
    currentProject,
    openWorkspace,
    openWorkspaceProgrammatic,
    projectMutation,
    recentWorkspacesQuery,
    recallQueuedMessageMutation,
    sendMessageMutation,
    setWorkspacePathInput,
    workspace,
    workspaceMutation,
    workspacePathInput,
  } = controller

  useEffect(() => {
    if (!isMobileLayout) return
    if (mobilePanel === "workspace" && !controller.workspace) setMobilePanel("chat")
    if (mobilePanel === "monitor" && !executionMonitorSceneId) setMobilePanel("chat")
    if (mobilePanel === "terminal" && !controller.terminalPanelSceneId) setMobilePanel("chat")
  }, [executionMonitorSceneId, isMobileLayout, mobilePanel, controller.terminalPanelSceneId, controller.workspace])

  const retryActiveCommunication = () => {
    if (!activeSceneId) return
    const wsPath = sceneCommunication.getSceneWorkspace(activeSceneId) ?? currentWorkspacePath
    if (!wsPath) return
    sceneCommunication.clearRecoveryRetry(activeSceneId)
    updateCommunicationHealthState(activeSceneId, (current) => ({
      ...current,
      sseStatus: preserveSseStatusForActiveTransport(current, "connecting"),
      restoreStatus: "reattaching",
      errorMessage: undefined,
    }))
    mutateAttachScene({ sceneId: activeSceneId, workspacePath: wsPath, fallbackLlm: null, restoreReason: "manual" })
  }

  const restoreSceneCommunication = (sceneId: string, reason: Exclude<SceneRestoreReason, null>) => {
    if (!sceneCommunication.markReattaching(sceneId)) return
    const scene = useChatStore.getState().scenes[sceneId]
    if (!scene || attachSceneInFlightRef.current.has(sceneId)) {
      sceneCommunication.unmarkReattaching(sceneId)
      return
    }
    const wsPath = sceneCommunication.getSceneWorkspace(sceneId) ?? currentWorkspacePath
    if (!wsPath) {
      sceneCommunication.unmarkReattaching(sceneId)
      return
    }
    sceneCommunication.clearRecoveryRetry(sceneId)
    // 重新绑定期间关闭旧 SSE，避免 generation reset 到新 attach 成功之间继续接收陈旧事件。
    sceneCommunication.closeEventClient(sceneId)
    // 通信链路不可信（心跳过期/SSE gap）→ 标脏 scene，避免 re-attach 中途失败时
    // UI 仍认为它是 clean。manual（用户主动 retry）和 cold（首次唤起）不标脏。
    if (reason === "heartbeat_expired" || reason === "sse_gap") {
      markSceneDirty(sceneId, true)
    }
    markSceneRestoring(sceneId, true, reason)
    updateCommunicationHealthState(sceneId, (current) => ({
      ...current,
      sseStatus: preserveSseStatusForActiveTransport(current, "connecting"),
      restoreStatus: "reattaching",
      errorMessage: undefined,
    }))
    if (!mutateAttachScene({ sceneId, workspacePath: wsPath, fallbackLlm: null, restoreReason: reason })) {
      sceneCommunication.unmarkReattaching(sceneId)
    }
  }

  async function rehydrateAgentsNeedingChatBubbles(
    sceneId: string,
    agentInstanceId: string | null | undefined,
  ) {
    await rehydrateAgentChatBubbles(sceneId, agentInstanceId, {
      getScene: (targetSceneId) => useChatStore.getState().scenes[targetSceneId],
      listChatBubbles: (targetSceneId, targetAgentInstanceId) => listSceneChatBubbles(targetSceneId, {
        limit: 100,
        agent_instance_id: targetAgentInstanceId,
      }),
      markHydrating: markAgentScopesHydrating,
      beginHydration: (targetSceneId, targetAgentInstanceId) => {
        const targetScene = useChatStore.getState().scenes[targetSceneId]
        const scopeId = chatAgentRuntimeScopeId(targetSceneId, targetAgentInstanceId, targetScene?.rootAgentInstanceId ?? null)
        return chatEventCoordinator.beginHydration(scopeId)
      },
      hydrate: (targetSceneId, batches, options, requestGeneration) => {
        const targetScene = useChatStore.getState().scenes[targetSceneId]
        return chatEventCoordinator.dispatchBaselineHydration(
          targetSceneId,
          batches,
          requestGeneration,
          targetScene?.rootAgentInstanceId ?? null,
        )
      },
      cancelHydration: (targetSceneId, targetAgentInstanceId, requestGeneration) => {
        const targetScene = useChatStore.getState().scenes[targetSceneId]
        const scopeId = chatAgentRuntimeScopeId(targetSceneId, targetAgentInstanceId, targetScene?.rootAgentInstanceId ?? null)
        return chatEventCoordinator.cancelHydration(scopeId, requestGeneration)
      },
      markFailed: markAgentScopesHydrationFailed,
      onError: (targetSceneId, targetAgentInstanceId, error) => {
        console.warn(
          "[chat] agent-scoped ChatBubble rehydrate failed:",
          targetSceneId,
          targetAgentInstanceId,
          error,
        )
      },
    })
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
      scene &&
      (
        !sceneCommunication.hasEventClient(sceneId) ||
        !sceneCommunication.hasHeartbeat(sceneId)
      ),
    )
    const targetAgentInstanceId = scene?.selectedAgentInstanceId
      ?? scene?.agentInstance?.instance_id
      ?? scene?.rootAgentInstanceId
      ?? null
    setActiveScene(sceneId)
    navigate("/chat")
    if (shouldRestore) {
      restoreSceneCommunication(sceneId, "manual")
    } else if (shouldResync) {
      restoreSceneCommunication(sceneId, "sse_gap")
    } else {
      // Scene SSE 仍健康时，只检查当前选中 Agent 的 UI cache eviction 并定向补水。
      void rehydrateAgentsNeedingChatBubbles(sceneId, targetAgentInstanceId)
    }
  }

  const handleSceneSelected = (scene: Scene, fallbackLlm: SceneFallbackLlm | null) => {
    if (!currentWorkspacePath) return
    const claimKey = `${currentWorkspacePath}::${scene.scene_id}`
    if (openedSceneIds.includes(scene.scene_id) || claimedSceneKeysRef.current.has(claimKey)) {
      setSceneOccupiedError(null)
      activateScene(scene.scene_id)
      return
    }
    if (occupiedSceneIds.has(scene.scene_id)) {
      setSceneOccupiedError(`场景"${scene.name}"已在另一个标签页打开；当前窗口会作为新的客户端加入，不会关闭或接管原标签页。`)
    } else {
      setSceneOccupiedError(null)
    }
    claimScene(claimKey)
    claimedSceneKeysRef.current.add(claimKey)
    openSceneInChatStore(scene.scene_id, scene.name, { boundAgentDefinitionId: scene.bound_agent_definition_id })
    mutateAttachScene({
      sceneId: scene.scene_id,
      workspacePath: currentWorkspacePath,
      fallbackLlm,
    })
  }

  const handleCloseTab = (sceneId: string) => {
    const claimWorkspacePath = sceneCommunication.getSceneWorkspace(sceneId) ?? currentWorkspacePath
    if (claimWorkspacePath) {
      const claimKey = `${claimWorkspacePath}::${sceneId}`
      releaseScene(claimKey)
      claimedSceneKeysRef.current.delete(claimKey)
    }
    detachScenePresence(sceneId)
    sceneCommunication.closeEventClient(sceneId)
    sceneCommunication.stopHeartbeat(sceneId)
    sceneCommunication.clearPendingEvents(sceneId)
    chatBubblePersistence.clearScene(sceneId)
    sceneCommunication.clearRecoveryRetry(sceneId)
    sceneCommunication.clearHeartbeatQuickRetry(sceneId)
    sceneCommunication.deleteSceneWorkspace(sceneId)
    sceneCommunication.unmarkReattaching(sceneId)
    sceneCommunication.clearCursor(sceneId)
    removeCommunicationHealthState(sceneId)
    attachSceneInFlightRef.current.delete(sceneId)
    chatEventCoordinator.releaseWorkingSet(sceneId)
    closeSceneInChatStore(sceneId)
  }

  const activeSceneIdRef = useRef(activeSceneId)
  activeSceneIdRef.current = activeSceneId
  const agentInstanceRef = useRef(agentInstance)
  agentInstanceRef.current = agentInstance
  const streamIdRef = useRef(streamId)
  streamIdRef.current = streamId

  const { mutate: recallMessage } = recallQueuedMessageMutation
  const { mutate: sendMessage } = sendMessageMutation

  useLaspDesktopSessionBridge({
    currentWorkspacePath,
    openWorkspaceProgrammatic,
    attachSceneAsync,
    sendUserMessage: (args) => sendMessageMutation.mutateAsync(args),
    activateScene,
    closeSceneTab: handleCloseTab,
    sceneCommunication,
    onClaimSceneKey: (key) => {
      claimedSceneKeysRef.current.add(key)
    },
  })
  const recallQueuedUserMessage = useCallback((message: QueuedUserMessage) => {
    const sceneId = activeSceneIdRef.current
    if (!sceneId) return
    const instanceId = message.agentInstanceId
    if (!instanceId) return
    recallMessage({
      sceneId,
      instanceId,
      pendingMessageId: message.pendingMessageId,
    })
  }, [recallMessage])

  const submitUserMessage = useCallback((
    message: string,
    attachmentsOrSelection?: UserMessageAttachment[] | InteractionSelection,
    maybeSelection?: InteractionSelection,
  ) => {
    const activeSceneId = activeSceneIdRef.current
    const agentInstance = agentInstanceRef.current
    const streamId = streamIdRef.current
    const trimmed = message.trim()
    const attachments = Array.isArray(attachmentsOrSelection) ? attachmentsOrSelection : []
    let interactionSelection = Array.isArray(attachmentsOrSelection) ? maybeSelection : attachmentsOrSelection
    recordMobileChatDebugLog("send.submitUserMessage.attempt", {
      activeSceneId: activeSceneId ?? null,
      agentInstanceId: agentInstance?.instance_id ?? null,
      streamId,
      messageLength: trimmed.length,
      attachmentCount: attachments.length,
      hasInteractionSelection: Boolean(interactionSelection),
    })
    if (!trimmed && attachments.length === 0) {
      const reason = "没有可发送内容：请输入消息，或先选择图片 / PDF 附件。"
      recordMobileChatDebugLog("send.submitUserMessage.blocked", { reason, activeSceneId: activeSceneId ?? null, agentInstanceId: agentInstance?.instance_id ?? null })
      showMobileSendDiagnostic(reason)
      return
    }
    if (!activeSceneId || !agentInstance) {
      const reason = !activeSceneId ? "当前没有可发送的会话。" : "当前会话尚未绑定 Agent 实例。"
      recordMobileChatDebugLog("send.submitUserMessage.blocked", { reason, activeSceneId: activeSceneId ?? null, agentInstanceId: agentInstance?.instance_id ?? null })
      showMobileSendDiagnostic(reason)
      return
    }
    const current = useChatStore.getState().scenes[activeSceneId]?.agentInstances[agentInstance.instance_id]
    if (!current || current.unavailable === "missing") return
    const pending = getAgentRuntimeState(activeSceneId, current.instance_id)?.pendingInteraction
    if (interactionSelection || validStatus(current)?.waiting_reason === "user_input") {
      if (!pending || !pending.status_version || pending.status_version !== current.status_version
        || (interactionSelection && interactionSelection.interactionMessageId !== pending.eventId)) {
        chatEventCoordinator.refreshInventory(activeSceneId)
        showMobileSendDiagnostic("问题状态已变化，正在同步。")
        return
      }
      interactionSelection = { ...interactionSelection, interactionMessageId: pending.eventId,
        statusVersion: pending.status_version, interactionId: pending.interaction_id }
    }
    let clientMessageId = createClientId("client-msg")
    if (pending && interactionSelection) {
      const signature = JSON.stringify([activeSceneId, current.instance_id, pending.eventId, pending.status_version,
        interactionSelection.optionId ?? null, trimmed, attachments.map((item) => item.resourceId)])
      const previous = replyAttempts.current.get(pending)
      if (previous?.signature === signature) clientMessageId = previous.clientMessageId
      else replyAttempts.current.set(pending, { signature, clientMessageId })
    }
    recordMobileChatDebugLog("send.submitUserMessage.mutate", {
      sceneId: activeSceneId,
      instanceId: agentInstance.instance_id,
      streamId,
      messageLength: trimmed.length,
      attachmentCount: attachments.length,
      clientMessageId,
      hasInteractionSelection: Boolean(interactionSelection),
    })
    sendMessage({
      sceneId: activeSceneId,
      instanceId: agentInstance.instance_id,
      streamId,
      message: trimmed,
      attachments,
      clientMessageId,
      interactionSelection,
    })
  }, [sendMessage])


  // P1-6 抽取：recordHeartbeatResult / sendSceneHeartbeat / handleHeartbeatExpired / useEffect heartbeatExpiredHandlerRef
  // 已全部下沉至 sceneCommunication manager（详见 hooks/useSceneCommunication.ts 与 runtime/sceneCommunication.ts）。
  // requestReattach 回调走 restoreSceneCommunicationRef.current，同 heartbeat_expired 路径语义一致。


  // P1-6 抽取：startHeartbeat / stopHeartbeat / stopAllHeartbeats / retry 函数 / quick retry 函数
  // / pending events 三件套 / buffer / drain / handleCommunicationEvent / replayCommunicationGap
  // 已全部下沉至 sceneCommunication manager（详见 runtime/sceneCommunication.ts）。
  // 调用方转为 sceneCommunication.startHeartbeat / scheduleRecoveryRetry / clearAllPendingEvents 等对应接口。

  function hydratePersistedBubbleAck(
    sceneId: string,
    bubble: ChatBubbleMessageDto,
    expectedAgentInstanceId: string | null,
  ) {
    if (bubble.scene_id !== sceneId) return
    const agentInstanceId = textValue(bubble.agent_instance_id)
    if (!agentInstanceId) {
      console.warn("[chat] drop persisted bubble ACK: missing agent owner", sceneId, bubble.bubble_id)
      return
    }
    if (expectedAgentInstanceId && expectedAgentInstanceId !== agentInstanceId) {
      console.warn("[chat] drop persisted bubble ACK: owner mismatch", {
        sceneId,
        bubbleId: bubble.bubble_id,
        expectedAgentInstanceId,
        actualAgentInstanceId: agentInstanceId,
      })
      return
    }
    if (!shouldHydratePersistedBubble(sceneId, bubble)) return
    chatEventCoordinator.dispatchIncrementalBubbles(sceneId, [{
      agentInstanceId,
      bubbles: [bubble],
    }], useChatStore.getState().scenes[sceneId]?.rootAgentInstanceId ?? null)
  }

  function hydrateLocalChatBubbleSnapshot(
    sceneId: string,
    body: CreateChatBubbleMessageRequest,
    createdAt: string,
  ) {
    const agentInstanceId = chatBubbleRequestAgentInstanceId(body)
    if (!agentInstanceId) {
      console.warn("[chat] drop local bubble snapshot: missing agent owner", sceneId, body.bubble_id)
      return
    }
    const localBubble = localChatBubbleFromRequest(sceneId, { ...body, agent_instance_id: agentInstanceId }, createdAt)
    if (!shouldHydratePersistedBubble(sceneId, localBubble)) return
    const currentMessages = getAgentRuntimeState(sceneId, agentInstanceId)?.messages ?? []
    if (!shouldHydrateLocalOutboxSnapshot(currentMessages, localBubble)) return
    chatEventCoordinator.dispatchIncrementalBubbles(sceneId, [{
      agentInstanceId,
      bubbles: [localBubble],
    }], useChatStore.getState().scenes[sceneId]?.rootAgentInstanceId ?? null)
  }

  function persistChatBubblePersistenceSnapshot(
    entry: ChatBubblePersistenceOutboxEntry,
    signal: AbortSignal,
  ) {
    const generation = chatEventCoordinator.getSceneTransportGeneration(entry.sceneId)
    return createSceneChatBubble(entry.sceneId, entry.body, { signal })
      .then((bubble) => {
        if (signal.aborted || generation !== chatEventCoordinator.getSceneTransportGeneration(entry.sceneId)
          || !sceneCommunication.acceptRuntimeBoot(entry.sceneId, bubble.runtimeBootId)) return
        const owner = chatBubbleRequestAgentInstanceId(entry.body)
        if (bubble.scene_id !== entry.sceneId || owner !== bubble.agent_instance_id || bubble.bubble_id !== entry.bubbleId
          || (entry.body.interaction_state === "answered" && (bubble.interaction_state !== "answered"
            || (entry.body.selected_option_id ?? null) !== (bubble.selected_option_id ?? null)))) {
          throw new Error("Bubble ACK mismatch")
        }
        hydratePersistedBubbleAck(entry.sceneId, bubble, owner)
        acknowledgeChatBubblePersistenceSnapshot(entry.snapshotId)
      })
  }

  function enqueueChatBubblePersistenceSnapshot(
    entry: ChatBubblePersistenceOutboxEntry,
    options: { force?: boolean } = {},
  ) {
    const agentScopeKey = chatBubbleRequestAgentInstanceId(entry.body)
    if (!agentScopeKey) {
      console.warn("[chat] drop persistence outbox entry: missing agent owner", entry.sceneId, entry.bubbleId)
      return
    }
    const generation = chatEventCoordinator.getSceneTransportGeneration(entry.sceneId)
    const run = (signal: AbortSignal) => {
      if (signal.aborted || (entry.body.interaction_state === "pending"
        && generation !== chatEventCoordinator.getSceneTransportGeneration(entry.sceneId))) return Promise.resolve()
      return persistChatBubblePersistenceSnapshot(entry, signal)
    }
    if (isExecutionProcessBubbleSnapshot(entry.body)) {
      chatBubblePersistence.enqueueLatest({
        id: `outbox:${entry.snapshotId}`,
        key: `${entry.sceneId}:${agentScopeKey}:${entry.bubbleId}`,
        sceneId: entry.sceneId,
        label: entry.label,
        run,
        delayMs: options.force ? 0 : CHAT_BUBBLE_CONTENT_DELTA_PERSIST_DELAY_MS,
        force: options.force,
      })
      return
    }
    chatBubblePersistence.enqueue({
      id: `outbox:${entry.snapshotId}`,
      sceneId: entry.sceneId,
      label: entry.label,
      run,
    })
  }

  function enqueueCoalescedExecutionChatBubblePersistenceSnapshot(
    sceneId: string,
    label: string,
    body: CreateChatBubbleMessageRequest,
    createdAt: string,
    eventMessageId: string,
  ) {
    const bubbleId = body.bubble_id
    if (!bubbleId) {
      throw new Error("Chat Bubble persistence outbox requires bubble_id")
    }
    // Keep the latest complete projection in the queue until its coalesced cadence fires.
    // materialize also lets pagehide/unmount persist this snapshot without a new request.
    const agentScopeKey = chatBubbleRequestAgentInstanceId(body)
    if (!agentScopeKey) {
      console.warn("[chat] drop coalesced execution persistence: missing agent owner", sceneId, bubbleId)
      return
    }
    const materialize = () => {
      const entry = saveChatBubblePersistenceSnapshot(sceneId, label, body, createdAt)
      return {
        id: `outbox:${entry.snapshotId}`,
        run: (signal: AbortSignal) => persistChatBubblePersistenceSnapshot(entry, signal),
      }
    }
    chatBubblePersistence.enqueueLatest({
      id: `execution-intermediate:${agentScopeKey}:${eventMessageId}`,
      key: `${sceneId}:${agentScopeKey}:${bubbleId}`,
      sceneId,
      label,
      delayMs: CHAT_BUBBLE_CONTENT_DELTA_PERSIST_DELAY_MS,
      materialize,
      run: (signal) => materialize().run(signal),
    })
  }

  function restoreChatBubblePersistenceOutbox(sceneId: string) {
    replayChatBubblePersistenceSnapshots(sceneId, (entry) => {
      hydrateLocalChatBubbleSnapshot(sceneId, entry.body, entry.createdAt)
      enqueueChatBubblePersistenceSnapshot(entry, { force: true })
    })
  }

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
  }, [isMobileLayout])

  useEffect(() => {
    applySceneCachePolicy()
    const intervalId = setInterval(() => applySceneCachePolicy(), SCENE_CACHE_POLICY_INTERVAL_MS)
    return () => clearInterval(intervalId)
  }, [applySceneCachePolicy])

  // sceneCommunication manager 创建时捕获的是 ref.current 访问，每次都能取到最新闭包。
  useEffect(() => {
    restoreSceneCommunicationRef.current = restoreSceneCommunication
  })

  useEffect(() => {
    chatEventCoordinator.setBufferRecoverySink(sceneCommunication.replayFromCheckpoint)
    return () => chatEventCoordinator.setBufferRecoverySink(null)
  }, [sceneCommunication])

  // 统一连接 Coordinator 权威气泡持久化 sink 至持久化 Outbox
  useEffect(() => {
    chatEventCoordinator.setBubblePersistenceSink((sceneId, body, createdAt, label, messageId) => {
      if (label === "execution process delta") {
        enqueueCoalescedExecutionChatBubblePersistenceSnapshot(
          sceneId,
          label,
          body,
          createdAt,
          messageId,
        )
        return
      }
      if (body.interaction_state === "pending") {
        const existing = listChatBubblePersistenceSnapshots(sceneId).find((entry) =>
          entry.bubbleId === body.bubble_id && chatBubbleRequestAgentInstanceId(entry.body) === body.agent_instance_id)
        if (existing) {
          enqueueChatBubblePersistenceSnapshot(existing, { force: true })
          return
        }
      }
      const snapshot = saveChatBubblePersistenceSnapshot(
        sceneId,
        label,
        body,
        createdAt,
      )
      enqueueChatBubblePersistenceSnapshot(snapshot, { force: true })
    })
    return () => {
      chatEventCoordinator.setBubblePersistenceSink(null)
    }
  }, [])

  useEffect(() => {
    if (!activeSceneId || !activeAgentInstanceId) return
    const scene = useChatStore.getState().scenes[activeSceneId]
    if (!scene?.agentInstance || scene.isRestoring) return
    const healthState = communicationHealthStatesRef.current[activeSceneId]
    if (healthState?.restoreStatus === "failed") return
    const missingCommunication = !sceneCommunication.hasEventClient(activeSceneId) || !sceneCommunication.hasHeartbeat(activeSceneId)
    if (scene.isDirty && !missingCommunication) {
      restoreSceneCommunication(activeSceneId, "sse_gap")
      return
    }
    if (missingCommunication) {
      restoreSceneCommunication(activeSceneId, "manual")
      return
    }
    // 通信健康不等于所选 Agent 的 UI 历史仍在内存：cache eviction 后只补当前 Agent。
    void rehydrateAgentsNeedingChatBubbles(activeSceneId, activeAgentInstanceId)
  }, [activeAgentInstanceId, activeSceneId, sceneCacheStateKeys])

  useEffect(() => {
    if (!lifecycleState.isVisible) return
    // 强制立即补发心跳：跳过 HEARTBEAT_MIN_INTERVAL_MS 节流。Tab 切回前台后浏览器才让
    // setInterval 节拍恢复正常，但 setInterval 不会立即触发；不强制就要等下一个节拍。
    sceneCommunication.forceAllHeartbeats({ force: true })
    for (const scene of Object.values(useChatStore.getState().scenes)) {
      if (attachSceneInFlightRef.current.has(scene.sceneId)) continue
      chatEventCoordinator.refreshInventory(scene.sceneId)
      if (scene.streamId && !sceneCommunication.hasEventClient(scene.sceneId) && !scene.isRestoring) {
        restoreSceneCommunicationRef.current(scene.sceneId, "cold")
      }
    }
  }, [lifecycleState.foregroundVersion, lifecycleState.isVisible, sceneCommunication])

  useEffect(() => {
    for (const key of sceneCacheStateKeys) {
      const [sceneId, tier] = JSON.parse(key) as [string, string]
      if (tier === "cold" && !sceneCommunication.hasEventClient(sceneId)) chatEventCoordinator.refreshInventory(sceneId)
    }
  }, [sceneCacheStateKeys, sceneCommunication])

  // D: 网络从离线恢复的瞬间立即 force heartbeat。
  // 场景：用户笔记本休眠唤醒、Wi-Fi 切换、路由器重启之后，SSE 可能已被加进 retry 退避队列，
  // setInterval 也会被节流。online 事件让恢复路径颈上主动探测，不等下一个 setInterval 节拍。
  useEffect(() => {
    if (typeof window === "undefined") return
    const handleOnline = () => {
      console.info("[chat] navigator online → force heartbeat for all scenes")
      sceneCommunication.forceAllHeartbeats({ force: true })
    }
    window.addEventListener("online", handleOnline)
    return () => window.removeEventListener("online", handleOnline)
  }, [sceneCommunication])

  useEffect(() => {
    const detectStaleHeartbeats = () => sceneCommunication.detectStaleAndRecover()
    detectStaleHeartbeats()
    const intervalId = setInterval(detectStaleHeartbeats, HEARTBEAT_STALE_WATCHDOG_INTERVAL_MS)
    return () => clearInterval(intervalId)
  }, [sceneCommunication])

  // ChatPage unmount cleanup：先用 beacon 释放当前客户端 scene presence；sceneCommunication manager 自身在
  // useSceneCommunication 内部 unmount 时会清理 SseClient / setInterval / setTimeout / buffer / cursor / workspace / reattaching set。
  // 这里只额外清 ChatPage 自己持有的资源：chat bubble 持久化队列与 claim registry；split drag 由布局 Hook 清理。
  useEffect(() => () => {
    for (const sceneId of Object.keys(useChatStore.getState().scenes)) {
      detachScenePresence(sceneId, { transport: "beacon" })
    }
    attachSceneInFlightRef.current.clear()
    chatEventCoordinator.releaseWorkingSet()
    chatBubblePersistence.clearAll()
    for (const claimKey of claimedSceneKeysRef.current) releaseScene(claimKey)
    claimedSceneKeysRef.current.clear()
  }, [])

  const chatFallback = !workspace ? (
    <WorkspacePicker
      value={workspacePathInput}
      onChange={setWorkspacePathInput}
      isLoading={workspaceMutation.isPending}
      error={workspaceMutation.error instanceof Error ? workspaceMutation.error.message : null}
      onOpen={() => openWorkspace(workspacePathInput)}
      recentWorkspaces={recentWorkspacesQuery.data ?? []}
      isRecentLoading={recentWorkspacesQuery.isFetching}
      recentError={recentWorkspacesQuery.error instanceof Error ? recentWorkspacesQuery.error.message : null}
      onSelectRecent={openWorkspace}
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
        <div className="flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/85 px-3 py-2 text-sm text-amber-900 shadow-[0_8px_22px_rgba(180,83,9,0.06)]">
          <span className="mt-0.5 inline-block size-1.5 shrink-0 rounded-full bg-amber-500/80" />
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
      onRetry={() => mutateAttachScene({
        sceneId: activeSceneId,
        workspacePath: currentWorkspacePath,
        fallbackLlm: null,
      })}
    />
  ) : null

  const copyWorkspacePathsToComposer = (paths: string[]) => {
    const normalizedPaths = paths.map((path) => path.trim()).filter(Boolean)
    if (!activeSceneId || !agentInstance || normalizedPaths.length === 0) return
    const scene = useChatStore.getState().scenes[activeSceneId]
    const scopedDraft = scene?.composerDraftsByAgentInstanceId?.[agentInstance.instance_id]
    const persistedDraft = scopedDraft ?? (scene?.rootAgentInstanceId === agentInstance.instance_id ? scene.composerDraft : "")
    const currentDraft = composerTextAreaRef.current?.value ?? persistedDraft
    const result = insertTextBlockAtRange(currentDraft, normalizedPaths.join("\n"), currentDraft.length, currentDraft.length)
    useChatStore.getState().setComposerDraft(activeSceneId, result.text, agentInstance.instance_id)
    showMobileSendDiagnostic(`已将 ${normalizedPaths.length} 个文件路径复制到对话输入框。`)
  }

  const viewProps: ChatViewProps = {
    controller,
    fallback: chatFallback,
    activeSceneId,
    agentInstance,
    sceneAgentInstances,
    rootAgentInstanceId,
    parentChildRelations,
    sceneRunStatus: activeSceneSummary.runStatus,
    sceneTaskId: agentInstance?.task_id ?? activeSceneSummary.taskId ?? null,
    activeCommunicationView,
    currentWorkspacePath,
    isRootAgentPanel,
    composerTextAreaRef,
    onSelectAgentInstance: selectAgentInstance,
    onCloseAgentInstancePanel: closeAgentInstancePanel,
    onRetryActiveCommunication: retryActiveCommunication,
    onSubmitUserMessage: submitUserMessage,
    onRecallQueuedUserMessage: recallQueuedUserMessage,
    onCopyWorkspacePathsToComposer: copyWorkspacePathsToComposer,
    chatDebug,
    recordMobileChatDebugLog,
    showMobileSendDiagnostic,
  }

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
      {isMobileLayout ? (
        <MobileChatView
          {...viewProps}
          mobilePanel={mobilePanel}
          setMobilePanel={setMobilePanel}
          mobileSendDiagnostic={mobileSendDiagnostic}
        />
      ) : (
        <DesktopChatView {...viewProps} />
      )}
    </>
  )
}

async function loadAgentScopedChatBubbleBatches(
  sceneId: string,
  agentInstances: AgentRuntimeInstance[],
  rootAgentInstanceId: string,
  timeoutMs?: number,
): Promise<AgentScopedChatBubbleLoadResult[]> {
  const uniqueAgentInstanceIds = Array.from(new Set([
    rootAgentInstanceId,
    ...agentInstances.map((instance) => instance.instance_id),
  ].map((value) => value.trim()).filter(Boolean)))
  const settled = await Promise.allSettled(uniqueAgentInstanceIds.map(async (agentInstanceId) => {
    const result = await listSceneChatBubbles(
      sceneId,
      { limit: 100, agent_instance_id: agentInstanceId },
      { timeoutMs },
    )
    const invalidBubble = result.messages.find(
      (bubble) => textValue(bubble.agent_instance_id) !== agentInstanceId,
    )
    if (invalidBubble) {
      throw new Error(
        `ChatBubble owner contract violation: bubble=${invalidBubble.bubble_id} expected=${agentInstanceId} actual=${textValue(invalidBubble.agent_instance_id) ?? "missing"}`,
      )
    }
    return result.messages
  }))
  return settled.map((result, index): AgentScopedChatBubbleLoadResult => (
    result.status === "fulfilled"
      ? {
          status: "fulfilled",
          agentInstanceId: uniqueAgentInstanceIds[index],
          bubbles: result.value,
        }
      : {
          status: "rejected",
          agentInstanceId: uniqueAgentInstanceIds[index],
          error: result.reason,
        }
  ))
}

async function loadSceneTerminalSessions(
  sceneId: string,
  workspacePath: string,
  agentInstanceIds: string[],
  timeoutMs?: number,
): Promise<TerminalSession[]> {
  const agentResults = await Promise.allSettled(agentInstanceIds.map(async (agentInstanceId) => {
    const terminals = await listSceneTerminals(sceneId, workspacePath, agentInstanceId, { timeoutMs })
    const sessions = await Promise.allSettled(terminals.map(
      (terminal) => loadTerminalSession(sceneId, workspacePath, terminal, agentInstanceId, timeoutMs),
    ))
    return sessions.flatMap((result, index) => {
      if (result.status === "fulfilled") return result.value ? [result.value] : []
      console.warn(
        "[chat] hydrate terminal output failed:",
        terminals[index]?.terminal_id,
        agentInstanceId,
        result.reason,
      )
      return []
    })
  }))
  return agentResults.flatMap((result, index) => {
    if (result.status === "fulfilled") return result.value
    console.warn("[chat] list Agent terminals failed:", agentInstanceIds[index], result.reason)
    return []
  })
}

async function loadTerminalSession(
  sceneId: string,
  workspacePath: string,
  terminal: SceneTerminal,
  agentInstanceId: string,
  timeoutMs?: number,
): Promise<TerminalSession | null> {
  const command = terminal.latest_command
  if (!command) return null

  const output = await readSceneTerminalOutput(sceneId, terminal.terminal_id, {
    workspace_path: workspacePath,
    agent_instance_id: agentInstanceId,
    command_id: command.command_id,
    mode: "tail",
    tail_lines: LATEST_TERMINAL_OUTPUT_LINE_LIMIT,
    limit_chars: LATEST_TERMINAL_OUTPUT_CHAR_LIMIT,
  }, { timeoutMs })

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
          chunk: normalizeHydratedTerminalText(output.text),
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

