import { useMutation, useQuery } from "@tanstack/react-query"
import { Bot, FolderOpen, Loader2 } from "lucide-react"
import { useMemo, useState } from "react"

import { createRootAgentInstance, sendAgentInstanceMessage, type AgentRuntimeInstance } from "@/features/chat/api/agentRuntimeApi"
import { loadWorkspaceTree, type WorkspaceTreeResponse } from "@/features/chat/api/workspacesApi"
import { Composer } from "@/features/chat/components/Composer"
import { MessageList } from "@/features/chat/components/MessageList"
import { TerminalPanel } from "@/features/chat/components/TerminalPanel"
import { WorkspaceTree, type WorkspaceTreeStatus } from "@/features/chat/components/WorkspaceTree"
import { useChatStore } from "@/features/chat/model/chatStore"
import { listAgents, type AgentDefinition } from "@/features/studio/studioApi"

export function ChatPage() {
  const [workspacePathInput, setWorkspacePathInput] = useState("")
  const [workspace, setWorkspace] = useState<WorkspaceTreeResponse | null>(null)
  const [agentInstance, setAgentInstance] = useState<AgentRuntimeInstance | null>(null)
  const messages = useChatStore((state) => state.messages)
  const activities = useChatStore((state) => state.activities)
  const terminalSessions = useChatStore((state) => state.terminalSessions)
  const pendingInteraction = useChatStore((state) => state.pendingInteraction)
  const runStatus = useChatStore((state) => state.runStatus)
  const appendUserMessage = useChatStore((state) => state.appendUserMessage)
  const appendAssistantMessage = useChatStore((state) => state.appendAssistantMessage)
  const reset = useChatStore((state) => state.reset)

  const agentsQuery = useQuery({ queryKey: ["chat", "agents"], queryFn: listAgents })
  const availableAgents = useMemo(
    () => (agentsQuery.data ?? []).filter((agent) => !agent.disabled && !agent.builtin_background_agent),
    [agentsQuery.data],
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
    },
  })

  const createInstanceMutation = useMutation({
    mutationFn: (agent: AgentDefinition) => {
      if (!workspace) throw new Error("请先选择工作目录。")
      return createRootAgentInstance({
        thread_id: `thread-${crypto.randomUUID()}`,
        current_working_directory: workspace.path,
        agent_definition_id: agent.agent_id,
      })
    },
    onSuccess: (data) => {
      reset()
      setAgentInstance(data.root_agent_instance)
    },
  })

  const sendMessageMutation = useMutation({
    mutationFn: (message: string) => {
      if (!agentInstance) throw new Error("请先选择 Agent。")
      return sendAgentInstanceMessage(agentInstance.instance_id, {
        user_message: message,
        render_options: {
          channel: "web",
          preferred_text_format: "markdown",
          supported_text_formats: ["markdown", "plain_text", "json"],
        },
      })
    },
    onSuccess: (data) => {
      if (data.assistant_message_text) appendAssistantMessage(data.assistant_message_text)
    },
    onError: (error) => {
      appendAssistantMessage(error instanceof Error ? error.message : "发送失败。")
    },
  })

  const workspaceTreeStatus: WorkspaceTreeStatus = workspaceMutation.isPending
    ? "loading"
    : workspaceMutation.isError
      ? "error"
      : workspace
        ? "ready"
        : "empty"

  const resetChat = () => {
    reset()
    setAgentInstance(null)
  }

  return (
    <div className="grid h-full min-h-0 grid-cols-[250px_minmax(0,1fr)_390px] bg-[#f5efe5]">
      <WorkspaceTree
        workspaceName={workspace?.name ?? null}
        nodes={workspace?.children ?? []}
        status={workspaceTreeStatus}
        error={workspaceMutation.error instanceof Error ? workspaceMutation.error.message : null}
      />

      <section className="flex min-h-0 flex-col border-r border-stone-300/80 bg-[#f7f1e8] text-stone-950">
        <header className="flex h-10 shrink-0 items-center justify-between border-b border-stone-300/70 px-5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-semibold">
              {agentInstance?.agent_definition_id ?? "未选择 Agent"}
            </span>
            <span className="inline-flex items-center gap-1 text-xs text-emerald-700">
              <span className="size-1.5 rounded-full bg-emerald-600" />
              {agentInstance ? (runStatus === "running" ? "运行中" : runStatus === "paused" ? "等待中" : "就绪") : "待创建"}
            </span>
          </div>
          <div className="flex items-center gap-4 text-[11px] text-stone-400">
            {agentInstance ? <span className="max-w-48 truncate">实例 {agentInstance.instance_id}</span> : null}
            <span>消息 {messages.length}</span>
            <span>工具 {activities.length}</span>
            <span>终端 {terminalSessions.length}</span>
          </div>
        </header>

        <div className="flex min-h-0 flex-1 flex-col px-5 py-3">
          {!workspace ? (
            <WorkspacePicker
              value={workspacePathInput}
              onChange={setWorkspacePathInput}
              isLoading={workspaceMutation.isPending}
              error={workspaceMutation.error instanceof Error ? workspaceMutation.error.message : null}
              onOpen={() => {
                const directoryPath = workspacePathInput.trim()
                if (directoryPath) workspaceMutation.mutate(directoryPath)
              }}
            />
          ) : !agentInstance ? (
            <AgentSelector
              agents={availableAgents}
              isLoading={agentsQuery.isLoading}
              isCreating={createInstanceMutation.isPending}
              error={
                createInstanceMutation.error instanceof Error
                  ? createInstanceMutation.error.message
                  : agentsQuery.error instanceof Error
                    ? agentsQuery.error.message
                    : null
              }
              onSelect={(agent) => createInstanceMutation.mutate(agent)}
            />
          ) : (
            <>
              <MessageList messages={messages} activities={activities} pendingInteraction={pendingInteraction} />
              <Composer
                disabled={sendMessageMutation.isPending}
                placeholder={`发送给 ${agentInstance.agent_definition_id}，实例 ${agentInstance.instance_id}`}
                onReset={resetChat}
                onSubmit={(message) => {
                  appendUserMessage(message)
                  sendMessageMutation.mutate(message)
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
            <div className="text-base font-semibold text-stone-950">选择工作目录</div>
            <div className="mt-1 text-sm text-stone-500">输入后端服务可访问的项目路径。</div>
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
            placeholder="例如 G:\\project\\AgentRuntime"
          />
          <button
            onClick={onOpen}
            disabled={isLoading || !value.trim()}
            className="inline-flex items-center gap-2 rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-800 disabled:cursor-not-allowed disabled:bg-stone-300"
          >
            {isLoading ? <Loader2 size={16} className="animate-spin" /> : <FolderOpen size={16} />}
            打开
          </button>
        </div>
        {error ? <div className="mt-3 text-sm text-red-700">{error}</div> : null}
      </div>
    </div>
  )
}

function AgentSelector({
  agents,
  isLoading,
  isCreating,
  error,
  onSelect,
}: {
  agents: AgentDefinition[]
  isLoading: boolean
  isCreating: boolean
  error: string | null
  onSelect: (agent: AgentDefinition) => void
}) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center">
      <div className="w-full max-w-3xl rounded-2xl border border-stone-300 bg-white/70 p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-stone-900 text-white">
            <Bot size={20} />
          </div>
          <div>
            <div className="text-base font-semibold text-stone-950">选择对话 Agent</div>
            <div className="mt-1 text-sm text-stone-500">确认后会创建 Agent 运行实例。</div>
          </div>
        </div>
        {isLoading ? (
          <div className="mt-6 flex items-center gap-2 text-sm text-stone-500">
            <Loader2 size={16} className="animate-spin" />
            正在加载 Agent…
          </div>
        ) : (
          <div className="mt-6 grid gap-3 md:grid-cols-2">
            {agents.map((agent) => (
              <button
                key={agent.agent_id}
                onClick={() => onSelect(agent)}
                disabled={isCreating}
                className="rounded-xl border border-stone-300 bg-white p-4 text-left hover:border-stone-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <div className="truncate text-sm font-semibold text-stone-950">{agent.name ?? agent.agent_id}</div>
                <div className="mt-1 truncate text-xs text-stone-500">{agent.agent_id}</div>
                {agent.description ? <div className="mt-3 line-clamp-2 text-xs leading-5 text-stone-600">{agent.description}</div> : null}
              </button>
            ))}
          </div>
        )}
        {!isLoading && agents.length === 0 ? <div className="mt-6 text-sm text-stone-500">暂无可用 Agent。</div> : null}
        {isCreating ? (
          <div className="mt-4 flex items-center gap-2 text-sm text-stone-500">
            <Loader2 size={16} className="animate-spin" />
            正在创建 Agent 实例…
          </div>
        ) : null}
        {error ? <div className="mt-4 text-sm text-red-700">{error}</div> : null}
      </div>
    </div>
  )
}
