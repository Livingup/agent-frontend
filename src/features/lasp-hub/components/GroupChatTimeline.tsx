import { AtSign, Copy, Crosshair, Filter, RotateCcw, Square, Trash2, X } from "lucide-react"
import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react"

import { cn, themeClassNames } from "@/shared/theme/classes"
import {
  filterMessagesByInstance,
  instanceDisplayName,
  instanceShortTag,
} from "../model/laspHubRules"
import type { HubGroupMessage, ManagedLaspInstance } from "../model/laspHubTypes"
import { ComposerBar } from "./ComposerBar"
import { MessageBubbleCard } from "./MessageBubbleCard"

type GroupChatTimelineProps = {
  messages: HubGroupMessage[]
  instances: ManagedLaspInstance[]
  filterInstanceId: string | null
  pinnedTargetInstanceId: string | null
  maxAttachments: number
  maxAttachmentTotalBytes: number
  sending: boolean
  onSelectFilter: (instanceId: string | null) => void
  onPinTarget: (instanceId: string | null) => void
  onLocateTreeInstance: (instanceId: string) => void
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
  filterInstanceId,
  pinnedTargetInstanceId,
  maxAttachments,
  maxAttachmentTotalBytes,
  sending,
  onSelectFilter,
  onPinTarget,
  onLocateTreeInstance,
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
      {/* 轻量视图过滤条（不切单聊，默认「全部」） */}
      <div className="flex items-center justify-between border-b border-app-border/80 bg-app-surface/75 px-4 py-2 text-xs">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onSelectFilter(null)}
            className={cn(
              "rounded-md px-2.5 py-1 font-medium transition",
              !filterInstanceId
                ? themeClassNames.resource.filterButtonActive
                : themeClassNames.resource.filterButtonInactive,
            )}
          >
            全部群聊 ({messages.length})
          </button>
          {filterInstanceId && (
            <span className="inline-flex items-center gap-1 rounded-md border border-app-accent-muted/50 bg-app-selected px-2.5 py-1 text-app-accent">
              <Filter size={11} />
              <span>
                仅看：
                {filteredInstance
                  ? `${instanceDisplayName(filteredInstance)} #${instanceShortTag(filteredInstance.instance_id)}`
                  : filterInstanceId}
              </span>
              <button
                type="button"
                onClick={() => onSelectFilter(null)}
                aria-label="取消仅看过滤"
                className="ml-0.5 rounded p-0.5 hover:bg-app-surface/70"
              >
                <X size={11} />
              </button>
            </span>
          )}
        </div>
        <span className="tabular-nums text-[11px] text-app-muted">
          当前展示 {visibleMessages.length} 条
        </span>
      </div>

      {/* 统一聚合时间线 */}
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
        {visibleMessages.length === 0 ? (
          <div className="flex h-full min-h-[200px] flex-col items-center justify-center text-center text-xs text-app-muted">
            <p className="font-medium text-app-secondary">暂无群聊消息</p>
            <p className="mt-1 max-w-md leading-relaxed">
              可直接发送工作要求让「全局消息路由管家」自动分配或创建会话；或在输入框最开头键入 `@` 选择已创建的受管实例直发指令。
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

      {/* 底部输入框 */}
      <ComposerBar
        instances={instances}
        pinnedTargetInstanceId={pinnedTargetInstanceId}
        maxAttachments={maxAttachments}
        maxAttachmentTotalBytes={maxAttachmentTotalBytes}
        sending={sending}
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
            <Square size={12} className="text-app-warning" />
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
