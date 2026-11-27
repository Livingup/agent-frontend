import {
  AtSign,
  FolderGit2,
  Laptop,
  Plus,
  RotateCcw,
  Square,
  Trash2,
} from "lucide-react"
import { useEffect, useMemo, useRef } from "react"

import { Badge } from "@/shared/components/Badge"
import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  buildClientProjectInstanceTree,
  formatInstanceStateLabel,
  instanceDisplayName,
  instanceShortTag,
} from "../model/laspHubRules"
import type { ManagedLaspInstance, RegisteredLaspClient } from "../model/laspHubTypes"

type ManagedTreeSidebarProps = {
  clients: RegisteredLaspClient[]
  instances: ManagedLaspInstance[]
  filterInstanceId: string | null
  highlightedInstanceId: string | null
  onSelectFilter: (instanceId: string | null) => void
  onMentionInstance: (instance: ManagedLaspInstance) => void
  onCreateForClient: (clientId: string) => void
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
  onCreateForClient,
  onInterruptInstance,
  onResetInstance,
  onDeleteInstance,
}: ManagedTreeSidebarProps) {
  const tree = useMemo(
    () => buildClientProjectInstanceTree(clients, instances),
    [clients, instances],
  )
  const itemRefs = useRef<Record<string, HTMLDivElement | null>>({})

  useEffect(() => {
    if (!highlightedInstanceId) return
    const targetEl = itemRefs.current[highlightedInstanceId]
    targetEl?.scrollIntoView({ block: "nearest", behavior: "smooth" })
  }, [highlightedInstanceId])

  const onlineClientCount = clients.filter((c) => c.online).length
  const activeInstanceCount = instances.filter((i) => !i.deleted).length

  return (
    <aside className="flex min-h-0 flex-col border-l border-app-border/80 bg-app-bg">
      <div className="flex items-center justify-between border-b border-app-border/80 px-4 py-3">
        <div>
          <h2 className="text-xs font-semibold text-app-primary">客户端与受管会话</h2>
          <p className="mt-0.5 tabular-nums text-[11px] text-app-muted">
            在线客户端 {onlineClientCount}/{clients.length} · 活跃会话 {activeInstanceCount}
          </p>
        </div>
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

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">
        {tree.length === 0 ? (
          <div className={themeClassNames.resource.empty}>
            暂无已注册的 LASP 客户端，等待本机或远端客户端接入。
          </div>
        ) : (
          tree.map(({ client, projects }) => {
            const canCreate = Boolean(
              client.online && client.capabilities?.can_create && client.agents.length > 0,
            )
            return (
              <section
                key={client.client_id}
                className="rounded-xl border border-app-border/80 bg-app-surface/75 p-2.5 shadow-sm shadow-app-overlay/5"
              >
                <div className="flex items-center justify-between gap-2 px-1 pb-2">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Laptop size={13} className="shrink-0 text-app-secondary" />
                    <span className="truncate font-mono text-xs font-medium text-app-primary">
                      {client.client_id}
                    </span>
                    <Badge tone={client.online ? "green" : "slate"}>
                      {client.online ? "在线" : "离线"}
                    </Badge>
                  </div>
                  <button
                    type="button"
                    disabled={!canCreate}
                    onClick={() => onCreateForClient(client.client_id)}
                    title={
                      canCreate
                        ? "在该客户端新建受管实例"
                        : client.online
                          ? "该客户端暂未公开任何可用 Agent 定义"
                          : "客户端当前离线"
                    }
                    className={cn(
                      themeClassNames.button.subtle,
                      "shrink-0 gap-1 px-2 py-0.5 text-[11px]",
                    )}
                  >
                    <Plus size={11} />
                    <span>新建</span>
                  </button>
                </div>

                <div className="mb-2 flex items-center justify-between px-1 text-[11px] text-app-muted">
                  <span>{client.client_type}</span>
                  <span className="tabular-nums">公开定义 {client.agents.length}</span>
                </div>

                {projects.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-app-border/70 px-2.5 py-2 text-[11px] text-app-muted">
                    当前客户端下暂无受管会话实例
                  </div>
                ) : (
                  <div className="space-y-2 border-t border-app-border/60 pt-2">
                    {projects.map((project) => (
                      <div key={project.workspace_path} className="space-y-1.5">
                        <div
                          className="flex items-center gap-1.5 px-1 text-[11px] font-medium text-app-secondary"
                          title={project.workspace_path}
                        >
                          <FolderGit2 size={12} className="shrink-0 text-app-muted" />
                          <span className="truncate">{project.short_name}</span>
                        </div>
                        <div className={themeClassNames.resource.groupList}>
                          {project.instances.map((inst) => {
                            const stateMeta = formatInstanceStateLabel(inst.state)
                            const filtered = filterInstanceId === inst.instance_id
                            const highlighted = highlightedInstanceId === inst.instance_id
                            const canInterrupt =
                              client.online
                              && (inst.state === "executing" || inst.state === "waiting_interaction")
                            return (
                              <div
                                key={inst.instance_id}
                                ref={(el) => {
                                  itemRefs.current[inst.instance_id] = el
                                }}
                                className={cn(
                                  "rounded-lg border p-2 transition",
                                  filtered || highlighted
                                    ? "border-app-accent-muted/70 bg-app-selected/75 ring-1 ring-app-accent-muted/20"
                                    : "border-app-border/75 bg-app-surface/90 hover:border-app-border-strong",
                                )}
                              >
                                <div className="flex items-start justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSelectFilter(filtered ? null : inst.instance_id)
                                    }
                                    className="min-w-0 flex-1 text-left"
                                    title={`点击切换「仅看 ${instanceDisplayName(inst)}」`}
                                  >
                                    <div className="flex items-center gap-1.5">
                                      <span className="truncate text-xs font-medium text-app-primary">
                                        {instanceDisplayName(inst)}
                                      </span>
                                      <span className="shrink-0 font-mono text-[10px] tabular-nums text-app-muted">
                                        #{instanceShortTag(inst.instance_id)}
                                      </span>
                                    </div>
                                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-app-muted">
                                      <Badge tone={stateMeta.tone}>{stateMeta.label}</Badge>
                                      <span className="font-mono tabular-nums">
                                        ep{inst.active_epoch}
                                      </span>
                                    </div>
                                  </button>

                                  <div className="flex shrink-0 items-center gap-0.5">
                                    <button
                                      type="button"
                                      onClick={() => onMentionInstance(inst)}
                                      disabled={!client.online}
                                      title="在输入框最开头 @此实例"
                                      className={cn(themeClassNames.button.icon, "h-6 w-6")}
                                    >
                                      <AtSign size={12} />
                                    </button>
                                    {canInterrupt && (
                                      <button
                                        type="button"
                                        onClick={() => onInterruptInstance(inst)}
                                        title="中断当前执行"
                                        className={cn(themeClassNames.button.icon, "h-6 w-6 text-app-warning")}
                                      >
                                        <Square size={11} />
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={!client.online}
                                      onClick={() => onResetInstance(inst)}
                                      title="重置会话上下文"
                                      className={cn(themeClassNames.button.icon, "h-6 w-6")}
                                    >
                                      <RotateCcw size={12} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => onDeleteInstance(inst)}
                                      title="删除受管实例"
                                      className={cn(themeClassNames.button.icon, "h-6 w-6 hover:text-app-danger")}
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  </div>
                                </div>
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    ))}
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
