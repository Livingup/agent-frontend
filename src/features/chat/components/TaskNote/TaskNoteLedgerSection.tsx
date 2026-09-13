import { Terminal } from "lucide-react"
import { memo, useState } from "react"

import type { CommandItem } from "@/features/chat/api/taskNoteApi"
import { TaskNoteSectionCard } from "./TaskNoteSectionCard"

export type TaskNoteLedgerSectionProps = {
  commands: CommandItem[]
  isCollapsed: boolean
  onToggleCollapse: () => void
  densityMode: "compact" | "expanded"
}

export const TaskNoteLedgerSection = memo(function TaskNoteLedgerSection({
  commands,
  isCollapsed,
  onToggleCollapse,
  densityMode,
}: TaskNoteLedgerSectionProps) {
  const [showAllCommands, setShowAllCommands] = useState(false)

  const visibleCommands =
    densityMode === "expanded" || showAllCommands ? commands : commands.slice(-5)

  return (
    <TaskNoteSectionCard
      title="执行审计与底层指令 (Execution Audit & Commands)"
      icon={<Terminal size={14} className="text-app-muted" />}
      count={commands.length > 0 ? commands.length : undefined}
      origin="runtime"
      isCollapsed={isCollapsed}
      onToggleCollapse={onToggleCollapse}
      isEmpty={commands.length === 0}
      emptyText="暂无终端命令执行审计记录"
    >
      <div className="flex flex-col gap-2 text-xs text-app-secondary">
        <div className="space-y-1.5">
          <div className="flex items-center justify-between font-semibold text-app-primary">
            <div className="flex items-center gap-1.5">
              <Terminal size={13} className="text-app-muted" />
              <span>终端执行命令索引 (Commands)</span>
            </div>
            {commands.length > 5 && densityMode === "compact" ? (
              <button
                type="button"
                onClick={() => setShowAllCommands(!showAllCommands)}
                className="font-normal text-[10px] text-blue-600 hover:underline dark:text-blue-400"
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
                <span className="select-none text-app-muted">$</span>
                <span className="truncate text-app-primary">{cmd.command_line}</span>
                <span className="shrink-0 text-[10px] text-app-muted">[{cmd.command_id}]</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </TaskNoteSectionCard>
  )
})
