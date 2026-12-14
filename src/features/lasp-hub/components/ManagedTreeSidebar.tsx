import { AtSign, Pause, RotateCcw, Trash2 } from "lucide-react"

import { cn, themeClassNames } from "@/shared/theme/classes"
import type { ManagedTreeView } from "../hooks/useManagedTreeView"
import { getInstanceActionAvailability } from "../model/laspHubRules"
import { ManagedSessionTree } from "./ManagedSessionTree"

const button = "inline-flex size-5 items-center justify-center rounded text-app-muted transition hover:bg-app-surface hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-40"

export function ManagedTreeSidebar({ tree }: { tree: ManagedTreeView["tree"] }) {
  const { filterInstanceId, selectFilter, act } = tree
  return (
    <aside className="flex min-h-0 w-[300px] shrink-0 flex-col border-l border-app-border/80 bg-app-shell px-2.5 py-3.5">
      <div className="flex items-center justify-between px-2 pb-2.5">
        <h2 className="text-xs font-semibold text-app-secondary">客户端与会话</h2>
        {filterInstanceId && (
          <button
            type="button"
            onClick={() => selectFilter(null)}
            className={themeClassNames.button.accentLink}
          >
            恢复全量
          </button>
        )}
      </div>

      <ManagedSessionTree
        tree={tree}
        mobile={false}
        actions={(client, instance) => {
          const id = instance.instance_id
          const allowed = getInstanceActionAvailability(client, instance)
          const pending = tree.busyInstanceIds.has(id)
          return (
            <div className={cn("items-center gap-0.5", filterInstanceId === id || allowed.interrupt ? "flex" : "hidden group-hover:flex")}>
              <button type="button" className={button} title="在输入最开头 @直发此会话"
                disabled={pending || !allowed.mention} onClick={() => act("mention", id)}>
                <AtSign size={11.5} />
              </button>
              {allowed.interrupt && (
                <button type="button" className={cn(button, "text-app-warning")} title="中断当前执行"
                  disabled={pending} onClick={() => act("interrupt", id)}>
                  <Pause size={11.5} />
                </button>
              )}
              <button type="button" className={button} title="结束并重置会话（清空历史、标题与任务摘要）"
                disabled={pending || !allowed.reset} onClick={() => act("reset", id)}>
                <RotateCcw size={11.5} />
              </button>
              <button type="button" className={cn(button, "hover:text-app-danger")} title="删除受管实例"
                disabled={pending || !allowed.delete} onClick={() => act("delete", id)}>
                <Trash2 size={11.5} />
              </button>
            </div>
          )
        }}
      />
    </aside>
  )
}
