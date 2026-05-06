import { useMutation, useQuery } from "@tanstack/react-query"
import { Bot, FolderOpen, Loader2 } from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import { createAgentCommunicationClient, createRootAgentInstance, sendAgentInstanceMessage, type AgentRuntimeInstance } from "@/features/chat/api/agentRuntimeApi"
import type { AgentEvent } from "@/features/chat/model/agentEvents"
import { loadWorkspaceTree, type WorkspaceTreeResponse } from "@/features/chat/api/workspacesApi"
import { Composer } from "@/features/chat/components/Composer"
import { MessageList } from "@/features/chat/components/MessageList"
import { TerminalPanel } from "@/features/chat/components/TerminalPanel"
import { WorkspaceTree, type WorkspaceTreeStatus } from "@/features/chat/components/WorkspaceTree"
import { useChatStore } from "@/features/chat/model/chatStore"
import { useWorkspaceUiStore } from "@/features/chat/model/workspaceStore"
import { listLlmProviders, type LlmProviderDefinition } from "@/features/settings/settingsApi"
import { listAgents, type AgentDefinition } from "@/features/studio/studioApi"
import type { SseClient } from "@/shared/api/sseClient"

type AgentCreationSelection = {
  agent: AgentDefinition
  llmProviderId: string
  llmModelBindingId: string
}

export function ChatPage() {
  const currentWorkspace = useWorkspaceUiStore((state) => state.currentWorkspace)
  const selectedPath = useWorkspaceUiStore((state) => state.selectedPath)
  const setCurrentWorkspace = useWorkspaceUiStore((state) => state.setCurrentWorkspace)
  const setSelectedPath = useWorkspaceUiStore((state) => state.setSelectedPath)
  const [workspacePathInput, setWorkspacePathInput] = useState(currentWorkspace?.path ?? "")
  const [workspace, setWorkspace] = useState<WorkspaceTreeResponse | null>(null)
  const [agentInstance, setAgentInstance] = useState<AgentRuntimeInstance | null>(null)
  const eventClientRef = useRef<SseClient<AgentEvent> | null>(null)
  const connectedEventStreamUrlRef = useRef<string | null>(null)
  const autoLoadedWorkspacePathRef = useRef<string | null>(null)
  const timeline = useChatStore((state) => state.timeline)
  const messages = useChatStore((state) => state.messages)
  const activities = useChatStore((state) => state.activities)
  const terminalSessions = useChatStore((state) => state.terminalSessions)
  const pendingInteraction = useChatStore((state) => state.pendingInteraction)
  const runStatus = useChatStore((state) => state.runStatus)
  const streamId = useChatStore((state) => state.streamId)
  const appendUserMessage = useChatStore((state) => state.appendUserMessage)
  const appendAssistantMessage = useChatStore((state) => state.appendAssistantMessage)
  const appendEvent = useChatStore((state) => state.appendEvent)
  const setStreamId = useChatStore((state) => state.setStreamId)
  const reset = useChatStore((state) => state.reset)

  const agentsQuery = useQuery({ queryKey: ["chat", "agents"], queryFn: listAgents })
  const providersQuery = useQuery({ queryKey: ["chat", "llm-providers"], queryFn: listLlmProviders })
  const availableAgents = useMemo(
    () => (agentsQuery.data ?? []).filter((agent) => !agent.disabled && !agent.builtin_background_agent),
    [agentsQuery.data],
  )
  const availableProviders = useMemo(
    () => (providersQuery.data ?? []).filter((provider) => provider.models.length > 0),
    [providersQuery.data],
  )

  const workspaceMutation = useMutation({
    mutationFn: (directoryPath: string) =>
      loadWorkspaceTree({
        directory_path: directoryPath,
        max_depth: 2,
        max_entries_per_directory: 80,
      }),
    onSuccess: (data) => {
      reset()
      setAgentInstance(null)
      setWorkspace(data)
      setWorkspacePathInput(data.path)
      setCurrentWorkspace({ name: data.name, path: data.path })
    },
  })

  const createInstanceMutation = useMutation({
    mutationFn: (selection: AgentCreationSelection) => {
      if (!workspace) throw new Error("Please open a workspace first.")
      return createRootAgentInstance({
        thread_id: `thread-${crypto.randomUUID()}`,
        current_working_directory: workspace.path,
        agent_definition_id: selection.agent.agent_id,
        llm_provider_id: selection.llmProviderId,
        llm_model_binding_id: selection.llmModelBindingId,
      })
    },
    onSuccess: (data) => {
      reset()
      closeEventClient(eventClientRef)
      connectedEventStreamUrlRef.current = null
      setAgentInstance(data.root_agent_instance)
    },
  })

  const sendMessageMutation = useMutation({
    mutationFn: ({ message, clientMessageId }: { message: string; clientMessageId: string }) => {
      if (!agentInstance) throw new Error("Please select an Agent first.")
      return sendAgentInstanceMessage(agentInstance.instance_id, {
        user_message: message,
        client_message_id: clientMessageId,
        communication_stream_id: streamId,
        render_options: {
          channel: "web",
          preferred_text_format: "markdown",
          supported_text_formats: ["markdown", "plain_text", "json"],
        },
      })
    },
    onSuccess: (data) => {
      setStreamId(data.communication_stream_id)
      connectEventStream(data.event_stream_url)
    },
    onError: (error) => {
      appendAssistantMessage(error instanceof Error ? error.message : "Send failed.")
    },
  })

  const workspaceTreeStatus: WorkspaceTreeStatus = workspace
    ? "ready"
    : workspaceMutation.isPending
      ? "loading"
      : workspaceMutation.isError
        ? "error"
        : "empty"

  const resetChat = () => {
    reset()
    closeEventClient(eventClientRef)
    connectedEventStreamUrlRef.current = null
    setAgentInstance(null)
  }

  const openWorkspace = (directoryPath: string) => {
    const path = directoryPath.trim()
    if (!path) return
    autoLoadedWorkspacePathRef.current = path
    workspaceMutation.mutate(path)
  }

  const connectEventStream = (eventStreamUrl: string) => {
    if (connectedEventStreamUrlRef.current === eventStreamUrl) return
    closeEventClient(eventClientRef)
    const client = createAgentCommunicationClient(eventStreamUrl, appendEvent)
    client.connect()
    eventClientRef.current = client
    connectedEventStreamUrlRef.current = eventStreamUrl
  }

  useEffect(() => {
    if (!currentWorkspace?.path) return
    setWorkspacePathInput(currentWorkspace.path)
    if (workspace?.path === currentWorkspace.path) return
    if (autoLoadedWorkspacePathRef.current === currentWorkspace.path) return
    autoLoadedWorkspacePathRef.current = currentWorkspace.path
    workspaceMutation.mutate(currentWorkspace.path)
  }, [currentWorkspace?.path])

  useEffect(() => () => closeEventClient(eventClientRef), [])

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
          </div>
          <div className="flex items-center gap-4 text-[11px] text-stone-400">
            {agentInstance ? <span className="max-w-48 truncate">Instance {agentInstance.instance_id}</span> : null}
            {selectedPath ? <span className="max-w-56 truncate">Selected {selectedPath}</span> : null}
            <span>Messages {messages.length}</span>
            <span>Tools {activities.length}</span>
            <span>Terminals {terminalSessions.length}</span>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col px-5 py-3">
          {!workspace ? (
            <WorkspacePicker
              value={workspacePathInput}
              onChange={setWorkspacePathInput}
              isLoading={workspaceMutation.isPending}
              error={workspaceMutation.error instanceof Error ? workspaceMutation.error.message : null}
              onOpen={() => openWorkspace(workspacePathInput)}
            />
          ) : !agentInstance ? (
            <AgentSelector
              agents={availableAgents}
              providers={availableProviders}
              isLoading={agentsQuery.isLoading || providersQuery.isLoading}
              isCreating={createInstanceMutation.isPending}
              error={
                createInstanceMutation.error instanceof Error
                  ? createInstanceMutation.error.message
                  : agentsQuery.error instanceof Error
                    ? agentsQuery.error.message
                    : providersQuery.error instanceof Error
                      ? providersQuery.error.message
                      : null
              }
              onSelect={(selection) => createInstanceMutation.mutate(selection)}
            />
          ) : (
            <>
              <MessageList timeline={timeline} pendingInteraction={pendingInteraction} />
              <Composer
                disabled={sendMessageMutation.isPending}
                placeholder={`Send to ${agentInstance.agent_definition_id}, instance ${agentInstance.instance_id}`}
                onReset={resetChat}
                onSubmit={(message) => {
                  const clientMessageId = `client-msg-${crypto.randomUUID()}`
                  appendUserMessage(message, clientMessageId)
                  sendMessageMutation.mutate({ message, clientMessageId })
                }}
              />
            </>
          )}
        </div>
      </section>

      <TerminalPanel sessions={terminalSessions} />
    </div>
  )
}

function closeEventClient(eventClientRef: { current: SseClient<AgentEvent> | null }) {
  eventClientRef.current?.close()
  eventClientRef.current = null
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

function AgentSelector({
  agents,
  providers,
  isLoading,
  isCreating,
  error,
  onSelect,
}: {
  agents: AgentDefinition[]
  providers: LlmProviderDefinition[]
  isLoading: boolean
  isCreating: boolean
  error: string | null
  onSelect: (selection: AgentCreationSelection) => void
}) {
  const [selectedAgentId, setSelectedAgentId] = useState("")
  const [selectedProviderId, setSelectedProviderId] = useState("")
  const [selectedBindingId, setSelectedBindingId] = useState("")
  const selectedAgent = agents.find((agent) => agent.agent_id === selectedAgentId) ?? null
  const selectedProvider = providers.find((provider) => provider.provider_id === selectedProviderId) ?? null

  useEffect(() => {
    if (!selectedAgentId && agents.length > 0) setSelectedAgentId(agents[0].agent_id)
  }, [agents, selectedAgentId])

  useEffect(() => {
    if (!selectedProviderId && providers.length > 0) setSelectedProviderId(providers[0].provider_id)
  }, [providers, selectedProviderId])

  useEffect(() => {
    if (!selectedProvider) {
      setSelectedBindingId("")
      return
    }
    if (!selectedProvider.models.some((binding) => binding.id === selectedBindingId)) {
      setSelectedBindingId(selectedProvider.models[0]?.id ?? "")
    }
  }, [selectedBindingId, selectedProvider])

  const canCreate = Boolean(selectedAgent && selectedProvider && selectedBindingId) && !isCreating

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <div className="w-full max-w-4xl rounded-2xl border border-stone-300 bg-white/70 p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-stone-900 text-white">
            <Bot size={20} />
          </div>
          <div>
            <div className="text-base font-semibold text-stone-950">Select Agent</div>
            <div className="mt-1 text-sm text-stone-500">Choose an Agent, LLM provider, and model before creating the runtime instance.</div>
          </div>
        </div>
        {isLoading ? (
          <div className="mt-6 flex items-center gap-2 text-sm text-stone-500">
            <Loader2 size={16} className="animate-spin" />
            Loading Agents and models...
          </div>
        ) : (
          <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(280px,0.8fr)]">
            <div>
              <div className="mb-2 text-xs font-medium text-stone-500">Agent</div>
              <div className="grid gap-3 md:grid-cols-2">
                {agents.map((agent) => (
                  <button
                    key={agent.agent_id}
                    type="button"
                    onClick={() => setSelectedAgentId(agent.agent_id)}
                    disabled={isCreating}
                    className={[
                      "rounded-xl border bg-white p-4 text-left hover:border-stone-500 disabled:cursor-not-allowed disabled:opacity-60",
                      selectedAgentId === agent.agent_id ? "border-stone-900 ring-1 ring-stone-900" : "border-stone-300",
                    ].join(" ")}
                  >
                    <div className="truncate text-sm font-semibold text-stone-950">{agent.name ?? agent.agent_id}</div>
                    <div className="mt-1 truncate text-xs text-stone-500">{agent.agent_id}</div>
                    {agent.description ? <div className="mt-3 line-clamp-2 text-xs leading-5 text-stone-600">{agent.description}</div> : null}
                  </button>
                ))}
              </div>
            </div>
            <div className="rounded-xl border border-stone-300 bg-white p-4">
              <div className="text-xs font-medium text-stone-500">Execution model</div>
              <label className="mt-4 block text-xs font-medium text-stone-600">
                Provider
                <select
                  value={selectedProviderId}
                  onChange={(event) => setSelectedProviderId(event.target.value)}
                  disabled={isCreating || providers.length === 0}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-stone-500"
                >
                  {providers.map((provider) => (
                    <option key={provider.provider_id} value={provider.provider_id}>
                      {provider.provider_id}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mt-4 block text-xs font-medium text-stone-600">
                Model
                <select
                  value={selectedBindingId}
                  onChange={(event) => setSelectedBindingId(event.target.value)}
                  disabled={isCreating || !selectedProvider}
                  className="mt-1 w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm text-stone-900 outline-none focus:border-stone-500"
                >
                  {selectedProvider?.models.map((binding) => (
                    <option key={binding.id} value={binding.id}>
                      {binding.model_alias} - {binding.model_id}
                    </option>
                  ))}
                </select>
              </label>
              {selectedProvider ? (
                <div className="mt-3 text-xs leading-5 text-stone-500">
                  Provider: {selectedProvider.provider_id}
                  <br />
                  Binding: {selectedBindingId || "Not selected"}
                </div>
              ) : (
                <div className="mt-3 text-xs leading-5 text-red-700">No usable LLM provider/model is configured. Configure one in LLM settings first.</div>
              )}
              <button
                type="button"
                disabled={!canCreate}
                onClick={() => {
                  if (!selectedAgent || !selectedProvider || !selectedBindingId) return
                  onSelect({ agent: selectedAgent, llmProviderId: selectedProvider.provider_id, llmModelBindingId: selectedBindingId })
                }}
                className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-300"
              >
                {isCreating ? <Loader2 size={16} className="animate-spin" /> : <Bot size={16} />}
                Create Agent instance
              </button>
            </div>
          </div>
        )}
        {!isLoading && agents.length === 0 ? <div className="mt-6 text-sm text-stone-500">No available Agent.</div> : null}
        {!isLoading && providers.length === 0 ? <div className="mt-6 text-sm text-red-700">No usable LLM provider/model.</div> : null}
        {isCreating ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-stone-500">
            <Loader2 size={16} className="animate-spin" />
            Creating Agent instance...
          </div>
        ) : null}
        {error ? <div className="mt-4 text-sm text-red-700">{error}</div> : null}
      </div>
    </div>
  )
}
