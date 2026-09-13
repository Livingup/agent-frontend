import { MessageSquare, Network, Terminal } from "lucide-react"
import { memo, useState } from "react"

import type {
  AgentMessageItem,
  AgentRelationshipItem,
  CommandItem,
  RemoteAgentMessageItem,
} from "@/features/chat/api/taskNoteApi"
import { TaskNoteSectionCard } from "./TaskNoteSectionCard"

export type TaskNoteLedgerSectionProps = {
  commands: CommandItem[]
  relationships: AgentRelationshipItem[]
  messages: AgentMessageItem[]
  remoteMessages: RemoteAgentMessageItem[]
  isCollapsed: boolean
  onToggleCollapse: () => void
  densityMode: "compact" | "expanded"
}

export const TaskNoteLedgerSection = memo(function TaskNoteLedgerSection({
  commands,
  relationships,
  messages,
  remoteMessages,
  isCollapsed,
  onToggleCollapse,
  densityMode,
}: TaskNoteLedgerSectionProps) {
  const totalCount = commands.length + relationships.length + messages.length + remoteMessages.length
  const [showAllCommands, setShowAllCommands] = useState(false)
  const [showAllMessages, setShowAllMessages] = useState(false)

  const visibleCommands = showAllCommands ? commands : commands.slice(-5)
  const visibleMessages = showAllMessages ? messages : messages.slice(-5)

  return (
    <TaskNoteSectionCard
      title="协作通信与命令账本 (Ledger & Topology)"
      icon={<Network size={14} className="text-slate-500" />}
      count={totalCount}
      origin="runtime"
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      isEmpty={totalCount === 0}
      emptyText="暂无命令执行与协作通信记录"
    >
      <div className="flex flex-col gap-3 text-xs text-slate-700 dark:text-slate-300">
        {/* 1. 子 Agent 协作拓扑关系 */}
        {relationships.length > 0 ? (
          <div>
            <div className="flex items-center gap-1.5 mb-1 font-medium text-slate-600 dark:text-slate-400">
              <Network size={13} className="text-blue-500" />
              <span>Agent 协作关系拓扑</span>
            </div>

            <div className="flex flex-col gap-1">
              {relationships.map((rel) => (
                <div
                  key={rel.relationship_id}
                  className="flex items-center justify-between rounded border border-slate-100 bg-slate-50/50 px-2 py-1 text-[11px] dark:border-slate-800 dark:bg-slate-800/30"
                >
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-blue-100 px-1 py-0.2 text-[9px] font-semibold text-blue-800 dark:bg-blue-950 dark:text-blue-300">
                      {rel.target_agent_type === "child" ? "子 Agent" : "父 Agent"}
                    </span>
                    <span className="font-mono text-slate-700 dark:text-slate-300">
                      {rel.target_agent_instance_id}
                    </span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    {rel.status === "released" ? "已释放" : "活跃中"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* 2. 专线通信消息流水 */}
        {messages.length > 0 ? (
          <div>
            <div className="flex items-center justify-between mb-1 font-medium text-slate-600 dark:text-slate-400">
              <div className="flex items-center gap-1.5">
                <MessageSquare size={13} className="text-purple-500" />
                <span>专线消息流水 (最近记录)</span>
              </div>
              {messages.length > 5 ? (
                <button
                  type="button"
                  onClick={() => setShowAllMessages(!showAllMessages)}
                  className="text-[10px] text-blue-600 hover:underline dark:text-blue-400"
                >
                  {showAllMessages ? "收起" : `查看全部 (${messages.length})`}
                </button>
              ) : null}
            </div>

            <div className="flex flex-col gap-1">
              {visibleMessages.map((msg) => (
                <div
                  key={msg.message_id}
                  className="rounded border border-slate-100 bg-slate-50/40 p-1.5 text-[11px] dark:border-slate-800 dark:bg-slate-800/20"
                >
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span>
                      {msg.message_type === "send" ? "➔ 发送给" : "⬅ 收到来自"}: {msg.target_agent_instance_id}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-slate-600 dark:text-slate-300">
                    {msg.message}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* 3. 终端命令执行反查索引 */}
        {commands.length > 0 ? (
          <div>
            <div className="flex items-center justify-between mb-1 font-medium text-slate-600 dark:text-slate-400">
              <div className="flex items-center gap-1.5">
                <Terminal size={13} className="text-slate-500" />
                <span>终端执行命令索引 (Commands)</span>
              </div>
              {commands.length > 5 ? (
                <button
                  type="button"
                  onClick={() => setShowAllCommands(!showAllCommands)}
                  className="text-[10px] text-blue-600 hover:underline dark:text-blue-400"
                >
                  {showAllCommands ? "收起" : `查看全部 (${commands.length})`}
                </button>
              ) : null}
            </div>

            <div className="flex flex-col gap-1 font-mono text-[10px]">
              {visibleCommands.map((cmd) => (
                <div
                  key={cmd.command_id}
                  className="flex items-center gap-2 rounded bg-slate-900 px-2 py-1 text-slate-200 dark:bg-black/50"
                  title={cmd.command_line}
                >
                  <span className="shrink-0 text-slate-500">[{cmd.command_id}]</span>
                  <span className="truncate text-emerald-400">$ {cmd.command_line}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </TaskNoteSectionCard>
  )
})
