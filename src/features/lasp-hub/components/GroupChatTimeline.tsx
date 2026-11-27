import { AtSign, Copy, Crosshair, Filter, Pause, RotateCcw, Trash2, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react"

import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  filterMessagesByInstance,
  instanceDisplayName,
} from "../model/laspHubRules"
import type { HubAttachmentRef, HubGroupMessage, ManagedLaspInstance } from "../model/laspHubTypes"
import { ComposerBar } from "./ComposerBar"
import { MessageBubbleCard } from "./MessageBubbleCard"

type GroupChatTimelineProps = {
  messages: HubGroupMessage[]
  instances: ManagedLaspInstance[]
  policies: Array<{ policy_group_id: string; name?: string | null }>
  routerPolicyGroupId: string
  filterInstanceId: string | null
  pinnedTargetInstanceId: string | null
  maxAttachments: number
  maxAttachmentTotalBytes: number
  sending: boolean
  onSelectFilter: (instanceId: string | null) => void
  onPinTarget: (instanceId: string | null) => void
  onLocateTreeInstance: (instanceId: string) => void
  onSelectRouterPolicy: (policyGroupId: string) => void
  onUploadAttachment: (body: {
    kind: "image" | "pdf"
    name: string
    mime_type?: string | null
    base64_content: string
  }) => Promise<HubAttachmentRef>
  onInterruptInstance: (instanceId: string) => void
  onResetInstance: (instanceId: string) => void
  onDeleteInstance: (instanceId: string) => void
  onReplyInteraction: (instanceId: string, interactionId: string, optionText: string) => void
  onSendMessage: (payload: {
    content: string
    targetInstanceId: string | null
    attachmentIds: string[]
  }) => Promise<void>
}

export function GroupChatTimeline({
  messages,
  instances,
  policies,
  routerPolicyGroupId,
  filterInstanceId,
  pinnedTargetInstanceId,
  maxAttachments,
  maxAttachmentTotalBytes,
  sending,
  onSelectFilter,
  onPinTarget,
  onLocateTreeInstance,
  onSelectRouterPolicy,
  onUploadAttachment,
  onInterruptInstance,
  onResetInstance,
  onDeleteInstance,
  onReplyInteraction,
  onSendMessage,
}: GroupChatTimelineProps) {
  const listEndRef = useRef<HTMLDivElement | null>(null)
  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    message: HubGroupMessage
  } | null>(null)

  const visibleMessages = useMemo(
    () => filterMessagesByInstance(messages, filterInstanceId),
    [messages, filterInstanceId],
  )

  const filteredInstance = useMemo(
    () => (filterInstanceId ? instances.find((i) => i.instance_id === filterInstanceId) ?? null : null),
    [filterInstanceId, instances],
  )

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ block: "end", behavior: "smooth" })
  }, [visibleMessages.length, filterInstanceId])

  useEffect(() => {
    if (!contextMenu) return
    const dismiss = () => setContextMenu(null)
    const onKey = (ev: globalThis.KeyboardEvent) => {
      if (ev.key === "Escape") setContextMenu(null)
    }
    window.addEventListener("click", dismiss)
    window.addEventListener("keydown", onKey)
    return () => {
      window.removeEventListener("click", dismiss)
      window.removeEventListener("keydown", onKey)
    }
  }, [contextMenu])

  function handleOpenContextMenu(event: MouseEvent, message: HubGroupMessage) {
    const x = Math.min(event.clientX, window.innerWidth - 210)
    const y = Math.min(event.clientY, window.innerHeight - 280)
    setContextMenu({ x: Math.max(8, x), y: Math.max(8, y), message })
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-app-bg">
      {/* 默认隐藏顶部条；仅「仅看某实例」筛选激活时展示紧凑恢复栏 */}
      {filterInstanceId && (
        <div className="flex shrink-0 items-center justify-between border-b border-app-border/70 bg-app-shell/80 px-6 py-2 text-xs">
          <div className="mx-auto flex w-full max-w-[820px] items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-app-secondary">
              <Filter size={12} className="text-app-accent" />
              <span>
                当前仅看：
                <strong className="font-medium text-app-primary">
                  {filteredInstance ? instanceDisplayName(filteredInstance) : filterInstanceId}
                </strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSelectFilter(null)}
              className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-app-accent transition hover:bg-app-selected/60"
            >
              <X size={11} />
              <span>恢复全部群聊</span>
            </button>
          </div>
        </div>
      )}

      {/* 居中群聊时间线 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
        <div className="mx-auto flex w-full max-w-[820px] flex-col space-y-5">
          {visibleMessages.length === 0 ? (
            <div className="flex min-h-[240px] flex-col items-center justify-center text-center text-xs text-app-muted">
              <p className="font-medium text-app-secondary">
                {filterInstanceId ? "该受管会话暂无可展示消息" : "直接描述需求，全局路由管家将自动调度会话"}
              </p>
              <p className="mt-1.5 max-w-md leading-relaxed text-app-subtle">
                发送任务后管家会自动判断是否复用或创建会话；在下方输入最开头键入 <span className="font-mono">@</span> 或 <span className="font-mono">/</span> 可直发指定已有会话。
              </p>
            </div>
          ) : (
            visibleMessages.map((msg) => (
              <MessageBubbleCard
                key={msg.entry_id}
                message={msg}
                onOpenContextMenu={handleOpenContextMenu}
                onReplyInteraction={onReplyInteraction}
              />
            ))
          )}
          <div ref={listEndRef} />
        </div>
      </div>

      {/* 底部悬浮统一输入区 */}
      <ComposerBar
        instances={instances}
        pinnedTargetInstanceId={pinnedTargetInstanceId}
        policies={policies}
        routerPolicyGroupId={routerPolicyGroupId}
        maxAttachments={maxAttachments}
        maxAttachmentTotalBytes={maxAttachmentTotalBytes}
        sending={sending}
        onSelectRouterPolicy={onSelectRouterPolicy}
        onUploadAttachment={onUploadAttachment}
        onClearPinnedTarget={() => onPinTarget(null)}
        onPinTarget={onPinTarget}
        onSubmit={onSendMessage}
      />

      {/* 受管实例气泡右键菜单 */}
      {contextMenu && contextMenu.message.instance_id && (
        <div
          className={cn(themeClassNames.form.popup, "fixed z-50 w-48 text-xs")}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => {
              onPinTarget(contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <AtSign size={12} className="text-app-accent" />
            <span>回复 / @此实例</span>
          </button>
          <button
            type="button"
            onClick={() => {
              const target = contextMenu.message.instance_id!
              onSelectFilter(filterInstanceId === target ? null : target)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <Filter size={12} />
            <span>
              {filterInstanceId === contextMenu.message.instance_id ? "恢复全量群聊" : "仅看此实例"}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              onLocateTreeInstance(contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <Crosshair size={12} />
            <span>定位右侧条目</span>
          </button>
          <button
            type="button"
            onClick={() => {
              void navigator.clipboard?.writeText(contextMenu.message.content ?? "")
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <Copy size={12} />
            <span>复制正文</span>
          </button>
          <div className="my-1 border-t border-app-border/70" />
          <button
            type="button"
            onClick={() => {
              onInterruptInstance(contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <Pause size={12} className="text-app-warning" />
            <span>中断当前执行</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onResetInstance(contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(themeClassNames.form.option, "flex w-full items-center gap-2 py-1.5 text-xs")}
          >
            <RotateCcw size={12} />
            <span>重置会话上下文</span>
          </button>
          <button
            type="button"
            onClick={() => {
              onDeleteInstance(contextMenu.message.instance_id!)
              setContextMenu(null)
            }}
            className={cn(
              themeClassNames.form.option,
              "flex w-full items-center gap-2 py-1.5 text-xs text-app-danger hover:text-app-danger-hover",
            )}
          >
            <Trash2 size={12} />
            <span>删除此实例</span>
          </button>
        </div>
      )}
    </div>
  )
}
