import {
  AtSign,
  ChevronDown,
  ChevronRight,
  Folder,
  Laptop,
  Pause,
  RotateCcw,
  Trash2,
} from "lucide-react"
import { useEffect, useMemo, useRef, useState } from "react"

import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  buildClientProjectInstanceTree,
  clientProductDisplayName,
  formatInstanceStateLabel,
  instanceDisplayName,
} from "../model/laspHubRules"
import type { ManagedLaspInstance, RegisteredLaspClient } from "../model/laspHubTypes"

type ManagedTreeSidebarProps = {
  clients: RegisteredLaspClient[]
  instances: ManagedLaspInstance[]
  filterInstanceId: string | null
  highlightedInstanceId: string | null
  onSelectFilter: (instanceId: string | null) => void
  onMentionInstance: (instance: ManagedLaspInstance) => void
  onInterruptInstance: (instance: ManagedLaspInstance) => void
  onResetInstance: (instance: ManagedLaspInstance) => void
  onDeleteInstance: (instance: ManagedLaspInstance) => void
}

export function ManagedTreeSidebar({
  clients,
  instances,
  filterInstanceId,
  highlightedInstanceId,
  onSelectFilter,
  onMentionInstance,
  onInterruptInstance,
  onResetInstance,
  onDeleteInstance,
}: ManagedTreeSidebarProps) {
  const tree = useMemo(
    () => buildClientProjectInstanceTree(clients, instances),
    [clients, instances],
  )
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const [collapsedClients, setCollapsedClients] = useState<Record<string, boolean>>({})
  const [collapsedProjects, setCollapsedProjects] = useState<Record<string, boolean>>({})

  useEffect(() => {
    if (!highlightedInstanceId) return
    const inst = instances.find((item) => item.instance_id === highlightedInstanceId)
    if (inst) {
      setCollapsedClients((prev) => ({ ...prev, [inst.client_id]: false }))
      setCollapsedProjects((prev) => ({
        ...prev,
        [`${inst.client_id}::${inst.workspace_path}`]: false,
      }))
    }
    const targetEl = itemRefs.current[highlightedInstanceId]
    targetEl?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [highlightedInstanceId, instances])

  function toggleClient(clientId: string) {
    setCollapsedClients((prev) => ({ ...prev, [clientId]: !prev[clientId] }))
  }

  function toggleProject(clientId: string, workspacePath: string) {
    const key = `${clientId}::${workspacePath}`
    setCollapsedProjects((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  return (
    <aside className="flex min-h-0 w-full shrink-0 flex-col border-t border-app-border/80 bg-app-shell px-2.5 py-2 max-lg:max-h-[24dvh] lg:w-[300px] lg:border-l lg:border-t-0 lg:py-3.5">
      <div className="flex items-center justify-between px-2 pb-2.5">
        <h2 className="text-xs font-semibold text-app-secondary">客户端与会话</h2>
        {filterInstanceId && (
          <button
            type="button"
            onClick={() => onSelectFilter(null)}
            className={themeClassNames.button.accentLink}
          >
            恢复全量
          </button>
        )}
      </div>

      <div className="min-h-0 flex-1 space-y-2.5 overflow-y-auto">
        {tree.length === 0 ? (
          <div className="px-2 py-2 text-xs text-app-subtle">
            暂无已连接的客户端
          </div>
        ) : (
          tree.map(({ client, projects }) => {
            const clientCollapsed = Boolean(collapsedClients[client.client_id])
            const productName = clientProductDisplayName(client.client_type, client.client_id)
            return (
              <section key={client.client_id} className="space-y-0.5">
                <button
                  type="button"
                  onClick={() => toggleClient(client.client_id)}
                  title={`${productName} (${client.client_id})`}
                  className="flex h-7 w-full items-center gap-1.5 rounded-md px-1.5 text-left transition hover:bg-app-surface-hover/75"
                >
                  {clientCollapsed ? (
                    <ChevronRight size={13} className="shrink-0 text-app-muted" />
                  ) : (
                    <ChevronDown size={13} className="shrink-0 text-app-muted" />
                  )}
                  <Laptop size={14} className="shrink-0 text-app-secondary" />
                  <span className="min-w-0 truncate text-[12.5px] font-semibold text-app-primary">
                    {productName}
                  </span>
                  {client.online ? (
                    <span
                      className="size-1.5 shrink-0 rounded-full bg-emerald-500"
                      title="在线"
                      aria-label="在线"
                    />
                  ) : (
                    <span className="shrink-0 text-[11px] font-normal text-app-subtle">
                      离线
                    </span>
                  )}
                </button>

                {!clientCollapsed && (
                  <div className="space-y-0.5 pl-3">
                    {projects.length === 0 ? (
                      <div className="px-2.5 py-1 text-[11.5px] text-app-subtle">
                        暂无会话
                      </div>
                    ) : (
                      projects.map((project) => {
                        const projKey = `${client.client_id}::${project.workspace_path}`
                        const projCollapsed = Boolean(collapsedProjects[projKey])
                        return (
                          <div key={project.workspace_path} className="space-y-0.5">
                            <button
                              type="button"
                              onClick={() => toggleProject(client.client_id, project.workspace_path)}
                              title={project.workspace_path}
                              className="flex h-6 w-full items-center gap-1.5 rounded-md px-1.5 text-left text-xs font-medium text-app-secondary transition hover:bg-app-surface-hover/75"
                            >
                              {projCollapsed ? (
                                <ChevronRight size={12} className="shrink-0 text-app-muted" />
                              ) : (
                                <ChevronDown size={12} className="shrink-0 text-app-muted" />
                              )}
                              <Folder size={13} className="shrink-0 text-app-muted" />
                              <span className="min-w-0 truncate">{project.short_name}</span>
                            </button>

                            {!projCollapsed && (
                              <div className="space-y-0.5 pl-3.5">
                                {project.instances.map((inst) => {
                                  const stateMeta = formatInstanceStateLabel(inst.state)
                                  const filtered = filterInstanceId === inst.instance_id
                                  const highlighted = highlightedInstanceId === inst.instance_id
                                  const isBusy =
                                    inst.state === "executing"
                                    || inst.state === "waiting_interaction"
                                  const canInterrupt = client.online && isBusy
                                  return (
                                    <div
                                      key={inst.instance_id}
                                      ref={(el) => {
                                        itemRefs.current[inst.instance_id] = el
                                      }}
                                      className={cn(
                                        "group flex h-8 items-center justify-between gap-2 rounded-lg px-2.5 transition",
                                        filtered || highlighted
                                          ? "bg-app-selected text-app-primary font-medium"
                                          : "text-app-secondary hover:bg-app-surface-hover hover:text-app-primary",
                                        highlighted && "ring-1 ring-app-accent-muted/40",
                                      )}
                                    >
                                      <button
                                        type="button"
                                        onClick={() =>
                                          onSelectFilter(filtered ? null : inst.instance_id)
                                        }
                                        title={
                                          inst.task_summary
                                            ? `点击切换「仅看 ${instanceDisplayName(inst)}」\n当前任务：${inst.task_summary}`
                                            : `点击切换「仅看 ${instanceDisplayName(inst)}」`
                                        }
                                        className="min-w-0 flex-1 truncate text-left text-[12.5px]"
                                      >
                                        {instanceDisplayName(inst)}
                                      </button>

                                      <div className="flex shrink-0 items-center gap-1">
                                        <span
                                          className={cn(
                                            "inline-flex items-center gap-1 whitespace-nowrap text-[11px] tabular-nums",
                                            inst.state === "executing"
                                              ? "font-medium text-app-accent"
                                              : inst.state === "waiting_interaction"
                                                ? "font-medium text-app-warning"
                                                : inst.state === "disconnected"
                                                  ? "text-app-danger"
                                                  : "text-app-muted",
                                          )}
                                        >
                                          {inst.state === "executing" && (
                                            <span className="size-1.5 rounded-full bg-app-accent" />
                                          )}
                                          {stateMeta.label}
                                        </span>

                                        <div
                                          className={cn(
                                            "items-center gap-0.5",
                                            filtered || canInterrupt
                                              ? "flex"
                                              : "hidden group-hover:flex",
                                          )}
                                        >
                                          <button
                                            type="button"
                                            onClick={() => onMentionInstance(inst)}
                                            disabled={!client.online}
                                            title="在输入最开头 @直发此会话"
                                            className="inline-flex size-5 items-center justify-center rounded text-app-muted transition hover:bg-app-surface hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-40"
                                          >
                                            <AtSign size={11.5} />
                                          </button>
                                          {canInterrupt && (
                                            <button
                                              type="button"
                                              onClick={() => onInterruptInstance(inst)}
                                              title="中断当前执行"
                                              className="inline-flex size-5 items-center justify-center rounded text-app-warning transition hover:bg-app-surface"
                                            >
                                              <Pause size={11.5} />
                                            </button>
                                          )}
                                          <button
                                            type="button"
                                            disabled={!client.online}
                                            onClick={() => onResetInstance(inst)}
                                            title="结束并重置会话（清空历史、标题与任务摘要）"
                                            className="inline-flex size-5 items-center justify-center rounded text-app-muted transition hover:bg-app-surface hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-40"
                                          >
                                            <RotateCcw size={11.5} />
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => onDeleteInstance(inst)}
                                            title="删除受管实例"
                                            className="inline-flex size-5 items-center justify-center rounded text-app-muted transition hover:bg-app-surface hover:text-app-danger"
                                          >
                                            <Trash2 size={11.5} />
                                          </button>
                                        </div>
                                      </div>
                                    </div>
                                  )
                                })}
                              </div>
                            )}
                          </div>
                        )
                      })
                    )}
                  </div>
                )}
              </section>
            )
          })
        )}
      </div>
    </aside>
  )
}
