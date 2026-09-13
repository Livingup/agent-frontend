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
      title="协作网络与执行审计 (Collaborations & Audit)"
      icon={<Network size={14} className="text-slate-500" />}
      count={totalCount}
      origin="runtime"
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      isEmpty={totalCount === 0}
      emptyText="暂无命令执行与协作通信记录"
    >
      <div className="flex flex-col gap-3 text-xs text-app-secondary">
        {/* 1. 子 Agent 协作拓扑关系 */}
        {relationships.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 font-semibold text-app-primary">
              <Network size={13} className="text-blue-500" />
              <span>子 Agent 协作拓扑 (Relationships)</span>
            </div>

            <div className="flex flex-col gap-1 pl-1">
              {relationships.map((rel) => (
                <div
                  key={rel.relationship_id}
                  className="flex items-center justify-between gap-2 py-0.5"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className="font-mono text-[9px] uppercase font-semibold text-app-muted">
                      {rel.target_agent_type === "child" ? "Child" : "Parent"}
                    </span>
                    <code className="truncate font-mono text-[11px] text-app-primary">
                      {rel.target_agent_instance_id}
                    </code>
                  </div>
                  <span className="shrink-0 text-[10px] text-app-muted">
                    {rel.status === "released" ? "已释放" : "活跃中"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* 2. 专线通信消息流水 */}
        {messages.length > 0 || remoteMessages.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between font-semibold text-app-primary">
              <div className="flex items-center gap-1.5">
                <MessageSquare size={13} className="text-purple-500" />
                <span>协作通信流水 (Messages)</span>
              </div>
              {messages.length > 5 ? (
                <button
                  type="button"
                  onClick={() => setShowAllMessages(!showAllMessages)}
                  className="text-[10px] text-blue-600 hover:underline dark:text-blue-400 font-normal"
                >
                  {showAllMessages ? "收起" : `全部 (${messages.length})`}
                </button>
              ) : null}
            </div>

            <div className="flex flex-col gap-1 pl-1">
              {visibleMessages.map((msg) => (
                <div
                  key={msg.message_id}
                  className="border-l-2 border-app-border/80 py-0.5 pl-2.5 leading-relaxed"
                >
                  <div className="text-[10px] text-app-muted font-mono">
                    {msg.message_type === "send" ? "➔ 发送给" : "⬅ 接收自"}: {msg.target_agent_instance_id}
                  </div>
                  <div className="text-xs text-app-secondary truncate">
                    {msg.message}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {/* 3. 终端命令执行反查索引 */}
        {commands.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between font-semibold text-app-primary">
              <div className="flex items-center gap-1.5">
                <Terminal size={13} className="text-app-muted" />
                <span>终端执行命令索引 (Commands)</span>
              </div>
              {commands.length > 5 ? (
                <button
                  type="button"
                  onClick={() => setShowAllCommands(!showAllCommands)}
                  className="text-[10px] text-blue-600 hover:underline dark:text-blue-400 font-normal"
                >
                  {showAllCommands ? "收起" : `全部 (${commands.length})`}
                </button>
              ) : null}
            </div>

            <div className="flex flex-col gap-1 pl-1 font-mono text-[11px]">
              {visibleCommands.map((cmd) => (
                <div
                  key={cmd.command_id}
                  className="flex items-baseline gap-1.5 truncate text-app-secondary"
                  title={cmd.command_line}
                >
                  <span className="text-app-muted select-none">$</span>
                  <span className="truncate text-app-primary">{cmd.command_line}</span>
                  <span className="shrink-0 text-[10px] text-app-muted">[{cmd.command_id}]</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </div>
    </TaskNoteSectionCard>
  )
})
