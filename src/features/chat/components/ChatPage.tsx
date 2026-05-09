import { useMutation, useQuery } from "@tanstack/react-query"
import { AlertTriangle, FolderOpen, Loader2, Plus, RefreshCcw, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import {
  attachScene,
  createAgentCommunicationClient,
  sendAgentInstanceMessage,
  switchAgentInstanceLlmPolicy,
  type AgentRuntimeInstance,
} from "@/features/chat/api/agentRuntimeApi"
import { listCommunicationMessages } from "@/features/chat/api/communicationApi"
import type { AgentEvent } from "@/features/chat/model/agentEvents"
import type { InteractionSelection } from "@/features/chat/model/chatTypes"
import { loadWorkspaceTree, type WorkspaceTreeResponse } from "@/features/chat/api/workspacesApi"
import { openOrCreateProject, type Scene } from "@/features/chat/api/sceneApi"
import { Composer } from "@/features/chat/components/Composer"
import { MessageList } from "@/features/chat/components/MessageList"
import { SceneSelector, type SceneFallbackLlm } from "@/features/chat/components/SceneSelector"
import { TerminalPanel } from "@/features/chat/components/TerminalPanel"
import { TokenMeter } from "@/features/chat/components/TokenMeter"
import { WorkspaceTree, type WorkspaceTreeStatus } from "@/features/chat/components/WorkspaceTree"
import { useSceneSingleton } from "@/features/chat/hooks/useSceneSingleton"
import { selectActiveSlice, useChatStore, useOpenedScenes, type SceneSlice } from "@/features/chat/model/chatStore"
import { useSceneUiStore } from "@/features/chat/model/sceneStore"
import { useWorkspaceUiStore } from "@/features/chat/model/workspaceStore"
import { listLlmExecutionPolicies, type LlmExecutionPolicy } from "@/features/settings/settingsApi"
import { listAgents, type AgentDefinition } from "@/features/studio/studioApi"
import type { SseClient } from "@/shared/api/sseClient"

/** 最近 N 条历史事件在 attach 后 hydrate 到 chatStore，用于快速恢复 UI 上下文。 */
const HYDRATE_EVENT_LIMIT = 50

// 稳定引用的空集合：避免每次 selector 返回新数组造成 React re-render。
const EMPTY_TIMELINE: SceneSlice["timeline"] = []
const EMPTY_MESSAGES: SceneSlice["messages"] = []
const EMPTY_ACTIVITIES: SceneSlice["activities"] = []
const EMPTY_TERMINAL_SESSIONS: SceneSlice["terminalSessions"] = []
const EMPTY_TOTALS: SceneSlice["tokenUsageTotals"] = {
  input_tokens: 0,
  output_tokens: 0,
  total_tokens: 0,
  cached_tokens: 0,
  reasoning_tokens: 0,
  cache_creation_tokens: 0,
  rounds: 0,
}

export function ChatPage() {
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
  // chatStore actions (per-scene)
  const openSceneInChatStore = useChatStore((state) => state.openScene)
  const closeSceneInChatStore = useChatStore((state) => state.closeScene)
  const setActiveScene = useChatStore((state) => state.setActiveScene)
  const setAgentInstance = useChatStore((state) => state.setAgentInstance)
  const setStreamId = useChatStore((state) => state.setStreamId)
  const appendUserMessage = useChatStore((state) => state.appendUserMessage)
  const appendAssistantMessage = useChatStore((state) => state.appendAssistantMessage)
  const appendEvent = useChatStore((state) => state.appendEvent)
  const clearAllScenes = useChatStore((state) => state.clearAllScenes)
  // chatStore selectors (active slice + opened scenes)
  const activeSceneId = useChatStore((state) => state.activeSceneId)
  const activeSlice = useChatStore(selectActiveSlice)
  const openedScenes = useOpenedScenes()
  const agentInstance = activeSlice?.agentInstance ?? null
  const timeline = activeSlice?.timeline ?? EMPTY_TIMELINE
  const messages = activeSlice?.messages ?? EMPTY_MESSAGES
  const activities = activeSlice?.activities ?? EMPTY_ACTIVITIES
  const terminalSessions = activeSlice?.terminalSessions ?? EMPTY_TERMINAL_SESSIONS
  const pendingInteraction = activeSlice?.pendingInteraction ?? null
  const runStatus = activeSlice?.runStatus ?? "created"
  const streamId = activeSlice?.streamId ?? null
  const lastTokenUsage = activeSlice?.lastTokenUsage ?? null
  const tokenUsageTotals = activeSlice?.tokenUsageTotals ?? EMPTY_TOTALS
  const contextWindowMax = activeSlice?.contextWindowMax ?? null

  // 单 Tab 占用锁：阻止同浏览器多 Tab 同时驱动同一 (workspace_path, scene_id)。
  // 仅约束当前 active scene；用户在同一窗口内通过 SceneTabsBar 切换 scene 时锁会自动迁移。
  const claimKey = activeSceneId && currentWorkspacePath
    ? `${currentWorkspacePath}::${activeSceneId}`
    : null
  const { state: claimState, retake: retakeSceneClaim } = useSceneSingleton(claimKey)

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
      // workspace 切换 → 关闭所有场景 SSE，清空 chat 各 Tab，由后续 effect 触发 open-or-create-project。
      closeAllEventClients(eventClientsRef)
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
   * 进入 scene 的统一入口：自动恢复活跃 instance / 重建终态 instance / 首次创建。
   * attach 成功后立即拉最近 HYDRATE_EVENT_LIMIT 条历史事件 replay，保证关闭 Tab 重开或
   * mode=recreated 时 UI 能快速重建对话时间线；随后建立 SSE 订阅续写实时事件。
   */
  const attachSceneMutation = useMutation({
    mutationFn: async (args: {
      sceneId: string
      workspacePath: string
      fallbackLlm: SceneFallbackLlm | null
    }) => {
      const response = await attachScene(args.sceneId, {
        workspace_path: args.workspacePath,
        llm_policy_group_id: args.fallbackLlm?.llm_policy_group_id ?? null,
      })
      let historyEvents: AgentEvent[] = []
      try {
        historyEvents = await listCommunicationMessages(response.communication_stream_id, {
          limit: HYDRATE_EVENT_LIMIT,
        })
      } catch (error) {
        // 历史事件拉取失败不应阻塞 UI 打开；仅记录到控制台，用户仍可继续对话。
        console.warn("[chat] hydrate communication history failed:", error)
      }
      return { sceneId: args.sceneId, response, historyEvents }
    },
    onSuccess: ({ sceneId, response, historyEvents }) => {
      setAgentInstance(sceneId, response.root_agent_instance)
      setStreamId(sceneId, response.communication_stream_id)
      if (historyEvents.length > 0) {
        useChatStore.getState().hydrateScene(sceneId, historyEvents)
      }
      connectEventStream(sceneId, response.event_stream_url)
    },
  })

  const sendMessageMutation = useMutation({
    mutationFn: (args: { sceneId: string; instanceId: string; streamId: string | null; message: string; clientMessageId: string }) =>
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
      setStreamId(variables.sceneId, data.communication_stream_id)
      connectEventStream(variables.sceneId, data.event_stream_url)
    },
    onError: (error, variables) => {
      appendAssistantMessage(
        variables.sceneId,
        error instanceof Error ? error.message : "Send failed.",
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
    setAgentInstance(activeSceneId, null)
    useChatStore.getState().resetScene(activeSceneId)
  }

  /** 只取消当前活动 Tab 的选中，跟后面场景选择页。Tab 在顶部仍保留。 */
  const switchScene = () => setActiveScene(null)

  const handleSceneSelected = (scene: Scene, fallbackLlm: SceneFallbackLlm | null) => {
    if (!currentWorkspacePath) return
    openSceneInChatStore(scene.scene_id, scene.name)
    attachSceneMutation.mutate({
      sceneId: scene.scene_id,
      workspacePath: currentWorkspacePath,
      fallbackLlm,
    })
  }

  const handleCloseTab = (sceneId: string) => {
    closeEventClient(eventClientsRef, sceneId)
    closeSceneInChatStore(sceneId)
  }

  const submitUserMessage = (message: string, interactionSelection?: InteractionSelection) => {
    const trimmed = message.trim()
    if (!trimmed) return
    if (!activeSceneId || !agentInstance) return
    const clientMessageId = `client-msg-${crypto.randomUUID()}`
    appendUserMessage(activeSceneId, trimmed, clientMessageId, interactionSelection)
    sendMessageMutation.mutate({
      sceneId: activeSceneId,
      instanceId: agentInstance.instance_id,
      streamId,
      message: trimmed,
      clientMessageId,
    })
  }

  const openWorkspace = (directoryPath: string) => {
    const path = directoryPath.trim()
    if (!path) return
    autoLoadedWorkspacePathRef.current = path
    workspaceMutation.mutate(path)
  }

  const connectEventStream = (sceneId: string, eventStreamUrl: string) => {
    const existing = eventClientsRef.current.get(sceneId)
    if (existing) existing.close()
    const client = createAgentCommunicationClient(
      eventStreamUrl,
      (event) => appendEvent(sceneId, event),
      {
        // 重连前从 store 取最新 lastSeq，构造 ?after_seq=N 续传。
        getAfterSeq: () => useChatStore.getState().scenes[sceneId]?.lastSeq ?? 0,
      },
    )
    client.connect()
    eventClientsRef.current.set(sceneId, client)
  }

  useEffect(() => {
    if (!currentWorkspace?.path) return
    setWorkspacePathInput(currentWorkspace.path)
    if (workspace?.path === currentWorkspace.path) return
    if (autoLoadedWorkspacePathRef.current === currentWorkspace.path) return
    autoLoadedWorkspacePathRef.current = currentWorkspace.path
    workspaceMutation.mutate(currentWorkspace.path)
  }, [currentWorkspace?.path])

  useEffect(() => () => closeAllEventClients(eventClientsRef), [])

  return (
    <div className="grid h-full min-h-0 grid-cols-[250px_minmax(0,1fr)_390px] bg-[#f5efe5]">
      <WorkspaceTree
        workspaceName={workspace?.name ?? currentWorkspace?.name ?? null}
        workspacePath={workspace?.path ?? currentWorkspace?.path ?? null}
        nodes={workspace?.children ?? []}
        status={workspaceTreeStatus}
        selectedPath={selectedPath}
        error={workspaceMutation.error instanceof Error ? workspaceMutation.error.message : null}
        onSelectNode={(node) => setSelectedPath(node.path)}
      />

      <section className="flex min-h-0 flex-col border-r border-stone-300/80 bg-[#f7f1e8] text-stone-950">
        <header className="flex h-10 shrink-0 items-center justify-between border-b border-stone-300/70 px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold">
              {agentInstance?.agent_definition_id ?? "No Agent selected"}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
              <span className="size-1.5 rounded-full bg-emerald-600" />
              {agentInstance ? (runStatus === "running" ? "Running" : runStatus === "paused" ? "Waiting" : "Ready") : "Not created"}
            </span>
            {activeSceneId ? (
              <button
                type="button"
                onClick={switchScene}
                className="ml-2 inline-flex items-center gap-1 rounded-md border border-stone-300 bg-white px-2 py-0.5 text-[11px] text-stone-600 hover:border-stone-500 hover:text-stone-900"
                title="返回对话场景列表"
              >
                <RefreshCcw size={12} />
                切换对话
              </button>
            ) : null}
          </div>
          <div className="flex items-center gap-4 text-[11px] text-stone-400">
            {agentInstance ? (
              <TokenMeter
                lastTokenUsage={lastTokenUsage}
                totals={tokenUsageTotals}
                contextWindowMax={contextWindowMax}
              />
            ) : null}
            {activeSceneId ? <span className="max-w-32 truncate">Scene {activeSceneId}</span> : null}
            {agentInstance ? <span className="max-w-48 truncate">Instance {agentInstance.instance_id}</span> : null}
            {selectedPath ? <span className="max-w-56 truncate">Selected {selectedPath}</span> : null}
            <span>Messages {messages.length}</span>
            <span>Tools {activities.length}</span>
            <span>Terminals {terminalSessions.length}</span>
          </div>
        </header>

        {currentProject && openedScenes.length > 0 ? (
          <SceneTabsBar
            openedScenes={openedScenes}
            activeSceneId={activeSceneId}
            onSelectTab={(sceneId) => setActiveScene(sceneId)}
            onCloseTab={handleCloseTab}
            onNewScene={() => setActiveScene(null)}
          />
        ) : null}

        <div className="flex min-h-0 flex-1 flex-col px-5 py-3">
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
            <SceneSelector
              project={currentProject}
              workspacePath={currentWorkspacePath}
              isCreatingAgent={attachSceneMutation.isPending}
              onSelect={handleSceneSelected}
            />
          ) : claimState.status === "occupied" ? (
            <SceneOccupiedScreen
              sceneId={activeSceneId}
              ownerTabId={claimState.ownerTabId}
              onRetake={retakeSceneClaim}
              onCloseTab={() => handleCloseTab(activeSceneId)}
              onBackToSceneList={switchScene}
            />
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
              <MessageList
                timeline={timeline}
                pendingInteraction={pendingInteraction}
                onSubmitUserMessage={submitUserMessage}
                submitDisabled={sendMessageMutation.isPending}
              />
              <Composer
                disabled={sendMessageMutation.isPending}
                placeholder={`Send to ${agentInstance.agent_definition_id}, instance ${agentInstance.instance_id}`}
                onReset={resetChat}
                onSubmit={submitUserMessage}
              />
            </>
          )}
        </div>
      </section>

      <TerminalPanel sessions={terminalSessions} />
    </div>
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

function closeAllEventClients(eventClientsRef: { current: Map<string, SseClient<AgentEvent>> }) {
  for (const client of eventClientsRef.current.values()) {
    client.close()
  }
  eventClientsRef.current.clear()
}

function SceneTabsBar({
  openedScenes,
  activeSceneId,
  onSelectTab,
  onCloseTab,
  onNewScene,
}: {
  openedScenes: SceneSlice[]
  activeSceneId: string | null
  onSelectTab: (sceneId: string) => void
  onCloseTab: (sceneId: string) => void
  onNewScene: () => void
}) {
  return (
    <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-stone-300/70 bg-stone-100/70 px-3 py-1 text-xs">
      {openedScenes.map((slice) => {
        const isActive = slice.sceneId === activeSceneId
        return (
          <div
            key={slice.sceneId}
            className={[
              "group flex items-center gap-1.5 rounded-md px-2 py-1 transition",
              isActive
                ? "border border-stone-300 bg-white text-stone-900 shadow-sm"
                : "border border-transparent text-stone-600 hover:bg-white/70",
            ].join(" ")}
          >
            <button
              type="button"
              onClick={() => onSelectTab(slice.sceneId)}
              className="flex max-w-48 items-center gap-1.5"
              title={`${slice.sceneName}\nID ${slice.sceneId}\n${slice.messages.length} 条消息·${slice.runStatus}`}
            >
              <span className="truncate">{slice.sceneName}</span>
              {slice.runStatus === "running" ? (
                <span className="size-1.5 shrink-0 rounded-full bg-emerald-500" />
              ) : slice.runStatus === "paused" ? (
                <span className="size-1.5 shrink-0 rounded-full bg-amber-500" />
              ) : null}
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onCloseTab(slice.sceneId)
              }}
              className="rounded p-0.5 text-stone-400 hover:bg-stone-200 hover:text-red-600"
              title="关闭该对话 Tab"
            >
              <X size={12} />
            </button>
          </div>
        )
      })}
      <button
        type="button"
        onClick={onNewScene}
        className="ml-1 inline-flex items-center gap-1 rounded-md border border-dashed border-stone-300 px-2 py-1 text-stone-500 hover:border-stone-500 hover:text-stone-900"
        title="返回场景选择页面并创建新对话"
      >
        <Plus size={12} />
        新对话
      </button>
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

function SceneOccupiedScreen({
  sceneId,
  ownerTabId,
  onRetake,
  onCloseTab,
  onBackToSceneList,
}: {
  sceneId: string
  ownerTabId: string
  onRetake: () => void
  onCloseTab: () => void
  onBackToSceneList: () => void
}) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <div className="w-full max-w-md rounded-2xl border border-amber-300 bg-amber-50/80 p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-700">
            <AlertTriangle size={20} />
          </div>
          <div className="min-w-0">
            <div className="text-base font-semibold text-amber-900">该场景已在另一个标签页打开</div>
            <div className="mt-1 text-sm text-amber-800">
              为避免在同一对话中并发输入互相干扰，单浏览器内每个场景同一时间只允许一个标签页驱动。
            </div>
            <div className="mt-2 text-[11px] text-amber-700/80 break-all">
              Scene <span className="font-mono">{sceneId}</span> · Owner <span className="font-mono">{ownerTabId}</span>
            </div>
          </div>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRetake}
            className="inline-flex items-center gap-1.5 rounded-md bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
            title="重新尝试占用：若旧标签页已关闭则本标签页接管，否则继续等待"
          >
            <RefreshCcw size={12} />
            重新尝试占用
          </button>
          <button
            type="button"
            onClick={onCloseTab}
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-amber-900 hover:border-amber-500"
          >
            <X size={12} />
            关闭此对话 Tab
          </button>
          <button
            type="button"
            onClick={onBackToSceneList}
            className="inline-flex items-center gap-1.5 rounded-md border border-stone-300 bg-white px-3 py-1.5 text-xs font-medium text-stone-700 hover:border-stone-500"
          >
            返回场景列表
          </button>
        </div>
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
  return (
    <div className="mb-3 flex shrink-0 items-center justify-between gap-3 rounded-lg border border-stone-300 bg-white/70 px-3 py-2 text-xs text-stone-600">
      <div className="min-w-0">
        <div className="font-medium text-stone-800">Runtime execution policy</div>
        <div className="mt-0.5 truncate">
          Current: {instance.llm_policy_group_id ?? "Direct provider/model"} · Provider {instance.llm_provider_id} · Binding {instance.llm_model_binding_id}
        </div>
        <div className="mt-0.5 text-[11px] text-stone-500">Policy group failover runs after the selected provider/model exhausts its API-key retry and rotation loop.</div>
        {error ? <div className="mt-1 text-red-700">{error}</div> : null}
      </div>
      <select
        value={instance.llm_policy_group_id ?? ""}
        onChange={(event) => {
          if (event.target.value && event.target.value !== instance.llm_policy_group_id) onSwitch(event.target.value)
        }}
        disabled={isSwitching || allowedPolicies.length === 0}
        className="w-64 shrink-0 rounded-md border border-stone-300 bg-white px-2 py-1.5 text-xs text-stone-900 outline-none focus:border-stone-500 disabled:opacity-60"
      >
        {!instance.llm_policy_group_id ? <option value="">Direct provider/model</option> : null}
        {allowedPolicies.map((policy) => (
          <option key={policy.policy_group_id} value={policy.policy_group_id}>
            {policy.name ?? policy.policy_group_id}
          </option>
        ))}
      </select>
    </div>
  )
}

function filterPoliciesForAgent(policies: LlmExecutionPolicy[], agent: AgentDefinition | null) {
  const allowedPolicyGroupIds = agent?.allowed_llm_policy_group_ids ?? []
  if (!agent || allowedPolicyGroupIds.length === 0) return policies
  const allowed = new Set(allowedPolicyGroupIds)
  return policies.filter((policy) => allowed.has(policy.policy_group_id))
}
