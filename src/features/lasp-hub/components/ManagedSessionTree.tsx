import { ChevronDown, ChevronRight, Ellipsis, Folder, Laptop } from "lucide-react"
import { useLayoutEffect, useMemo, useRef, type ReactNode } from "react"

import { PerformanceProfiler } from "@/shared/performance/PerformanceProfiler"
import { cn } from "@/shared/theme/classes"
import type { ManagedTreeView } from "../hooks/useManagedTreeView"
import { projectKey } from "../model/laspHubPresentation"
import {
  buildClientProjectInstanceTree,
  clientProductDisplayName,
  formatInstanceStateLabel,
  instanceDisplayName,
} from "../model/laspHubRules"
import type { ManagedLaspInstance, RegisteredLaspClient } from "../model/laspHubTypes"

type TreeProps = { tree: ManagedTreeView["tree"] } & (
  | { mobile: false; actions: (client: RegisteredLaspClient, instance: ManagedLaspInstance) => ReactNode }
  | { mobile: true; menuId: string; activeId?: string; onMenu: (id: string, button: HTMLButtonElement) => void }
)

export function ManagedSessionTree(props: TreeProps) {
  return (
    <PerformanceProfiler id="lasp_hub.session_tree">
      <SessionList {...props} />
    </PerformanceProfiler>
  )
}

function SessionList(props: TreeProps) {
  const { mobile, tree } = props
  const { clients, instances, positions, location, consumed, collapsedProjects, collapsedClients } = tree
  const nodes = useMemo(() => buildClientProjectInstanceTree(clients, instances), [clients, instances])
  const list = useRef<HTMLDivElement>(null)
  const target = useRef<HTMLDivElement>(null)
  const host = mobile ? "mobile" : "desktop"

  // Save on teardown too: a programmatic scroll can precede its scroll event by a frame.
  useLayoutEffect(() => {
    const el = list.current!
    el.scrollTop = Math.min(positions.current[host], Math.max(0, el.scrollHeight - el.clientHeight))
    return () => { positions.current[host] = el.scrollTop }
  }, [positions, host])

  useLayoutEffect(() => {
    if (!location || location.seq <= consumed.current) return
    const row = target.current
    const el = list.current
    if (!row || !el) return
    const reveal = () => {
      if (!el.clientHeight || location.seq <= consumed.current) return
      const box = el.getBoundingClientRect()
      const item = row.getBoundingClientRect()
      el.scrollTop += Math.min(0, item.top - box.top) + Math.max(0, item.bottom - box.bottom)
      consumed.current = location.seq
    }
    reveal()
    if (location.seq > consumed.current) {
      const observer = new ResizeObserver(reveal)
      observer.observe(el)
      return () => observer.disconnect()
    }
  }, [location, consumed, nodes, collapsedClients.keys, collapsedProjects.keys])

  function session(client: RegisteredLaspClient, instance: ManagedLaspInstance) {
    const id = instance.instance_id
    const name = instanceDisplayName(instance)
    const selected = tree.filterInstanceId === id
    const highlighted = tree.highlightedInstanceId === id
    const state = mobile && !client.online ? "disconnected" : instance.state
    const status = (
      <span className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap tabular-nums",
        mobile ? "justify-end text-[13px]" : "text-[11px]",
        state === "executing" ? "font-medium text-app-accent"
          : state === "waiting_interaction" ? "font-medium text-app-warning"
            : state === "disconnected" ? "text-app-danger" : "text-app-muted",
      )}>
        {state === "executing" && <span className="size-1.5 rounded-full bg-app-accent" />}
        {formatInstanceStateLabel(state).label}
      </span>
    )
    return (
      <div
        key={id}
        ref={location?.id === id ? target : undefined}
        className={cn(
          "group items-center rounded-lg transition",
          mobile ? "grid grid-cols-[minmax(0,1fr)_72px_44px]" : "flex h-8 justify-between gap-2 px-2.5",
          selected || highlighted ? "bg-app-selected font-medium text-app-primary"
            : "text-app-secondary hover:bg-app-surface-hover hover:text-app-primary",
          highlighted && "ring-2 ring-inset ring-app-accent",
        )}
      >
        <button
          type="button"
          aria-pressed={selected}
          onClick={() => tree.selectFilter(id)}
          title={instance.task_summary ? `点击切换「仅看 ${name}」\n当前任务：${instance.task_summary}` : `点击切换「仅看 ${name}」`}
          className={cn("min-w-0 truncate text-left", mobile ? "h-11 pl-2 text-sm" : "flex-1 text-[12.5px]")}
        >
          {name}
        </button>
        {props.mobile ? (
          <>
            {status}
            <button
              type="button"
              aria-label={`${name} 的会话操作`}
              aria-haspopup="menu"
              aria-expanded={props.activeId === id}
              aria-controls={props.activeId === id ? props.menuId : undefined}
              className="inline-flex size-11 items-center justify-center rounded-md text-app-secondary hover:bg-app-selected"
              onClick={(event) => props.onMenu(id, event.currentTarget)}
            >
              <Ellipsis size={19} />
            </button>
          </>
        ) : (
          <div className="flex shrink-0 items-center gap-1">
            {status}
            {props.actions(client, instance)}
          </div>
        )}
      </div>
    )
  }

  return (
    <div
      ref={list}
      onScroll={(event) => { positions.current[host] = event.currentTarget.scrollTop }}
      className={cn(
        "min-h-0 flex-1 overflow-y-auto [overflow-anchor:none]",
        mobile ? "touch-pan-y divide-y divide-app-border/70 overscroll-contain pb-3" : "space-y-2.5",
      )}
    >
      {nodes.length === 0 && (
        <div className="px-2 py-2 text-xs text-app-subtle" role="status">
          {tree.hydrated ? "暂无已连接的客户端" : tree.error || "正在加载客户端与会话…"}
        </div>
      )}
      {nodes.map(({ client, projects }) => {
        const id = client.client_id
        const collapsed = collapsedClients.keys.has(id)
        const Arrow = collapsed ? ChevronRight : ChevronDown
        const product = clientProductDisplayName(client.client_type, id)
        return (
          <section key={id} className={mobile ? "py-1" : "space-y-0.5"}>
            <button
              type="button"
              aria-expanded={!collapsed}
              onClick={() => collapsedClients.change(id)}
              title={product}
              className={cn(
                "flex w-full items-center gap-1.5 rounded-md text-left transition hover:bg-app-surface-hover/75",
                mobile ? "h-11 text-[15px]" : "h-7 px-1.5 text-[12.5px]",
              )}
            >
              <Arrow size={mobile ? 16 : 13} className={cn("shrink-0 text-app-muted", mobile && "order-last ml-auto mr-3")} />
              <Laptop size={mobile ? 18 : 14} className="shrink-0 text-app-secondary" />
              <span className="min-w-0 truncate font-semibold text-app-primary">{product}</span>
              {client.online ? (
                <span className="inline-flex shrink-0 items-center gap-1.5 text-xs text-app-success" title="在线" aria-label="在线">
                  <span className="size-1.5 rounded-full bg-app-success" />
                  {mobile && "在线"}
                </span>
              ) : (
                <span className={cn("shrink-0 font-normal", mobile ? "text-xs text-app-danger" : "text-[11px] text-app-subtle")}>离线</span>
              )}
            </button>
            {!collapsed && (
              <div className={mobile ? "pl-4" : "space-y-0.5 pl-3"}>
                {!projects.length && <div className="px-2.5 py-1 text-[11.5px] text-app-subtle">暂无会话</div>}
                {projects.map((project) => {
                  const key = projectKey(id, project.workspace_path)
                  const folded = collapsedProjects.keys.has(key)
                  const ProjectArrow = folded ? ChevronRight : ChevronDown
                  return (
                    <div key={key} className={mobile ? undefined : "space-y-0.5"}>
                      <button
                        type="button"
                        aria-expanded={!folded}
                        onClick={() => collapsedProjects.change(key)}
                        title={project.workspace_path}
                        className={cn(
                          "flex w-full items-center gap-1.5 rounded-md text-left font-medium text-app-secondary transition hover:bg-app-surface-hover/75",
                          mobile ? "h-11 text-sm" : "h-6 px-1.5 text-xs",
                        )}
                      >
                        <ProjectArrow size={mobile ? 16 : 12} className={cn("shrink-0 text-app-muted", mobile && "order-last ml-auto mr-3")} />
                        <Folder size={mobile ? 17 : 13} className="shrink-0 text-app-muted" />
                        <span className="min-w-0 truncate">{project.short_name}</span>
                      </button>
                      {!folded && (
                        <div className={mobile ? "pl-4" : "space-y-0.5 pl-3.5"}>
                          {project.instances.map((instance) => session(client, instance))}
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
