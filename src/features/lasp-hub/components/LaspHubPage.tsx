import { MessagesSquare, Plus, Settings } from "lucide-react"
import { useEffect } from "react"

import { detectRuntimeClientKind } from "@/shared/api/runtimeAccess"
import { Badge } from "@/shared/components/Badge"
import { DarkSelect } from "@/shared/components/DarkSelect"
import { cn, themeClassNames } from "@/shared/theme/classes"
import { useLaspHubController } from "../hooks/useLaspHubController"
import { CreateInstanceModal } from "./CreateInstanceModal"
import { GroupChatTimeline } from "./GroupChatTimeline"
import { LaspHubSettingsModal } from "./LaspHubSettingsModal"
import { ManagedTreeSidebar } from "./ManagedTreeSidebar"

export function LaspHubPage() {
  const isDesktopShell = detectRuntimeClientKind() === "electron-desktop"
  const ctrl = useLaspHubController()

  useEffect(() => {
    document.title = "消息路由中心 · Spread AI"
  }, [])

  const onlineClients = ctrl.clients.filter((c) => c.online).length
  const sseBadge =
    ctrl.sseState === "live"
      ? { label: "实时通道已连接", tone: "green" as const }
      : ctrl.sseState === "reconnecting"
        ? { label: "重连中...", tone: "amber" as const }
        : ctrl.sseState === "error"
          ? { label: "流异常", tone: "red" as const }
          : { label: "同步中", tone: "slate" as const }

  return (
    <div className="flex h-screen min-h-0 flex-col bg-app-bg text-app-primary">
      {/* 顶栏（兼顾 Electron 隐藏标题栏右上角 Window Controls 安全边距） */}
      <header
        className={cn(
          themeClassNames.shell.header,
          "flex min-h-11 shrink-0 items-center justify-between gap-3",
          isDesktopShell ? "electron-drag-region pl-4 pr-[144px]" : "px-4",
        )}
      >
        <div className="electron-no-drag flex min-w-0 items-center gap-2.5">
          <MessagesSquare size={16} className="shrink-0 text-app-accent" />
          <span className="truncate text-sm font-semibold text-app-primary">
            消息路由中心
          </span>
          <Badge tone={sseBadge.tone}>{sseBadge.label}</Badge>
          <span className="hidden tabular-nums text-[11px] text-app-muted sm:inline">
            在线客户端 {onlineClients} · 活跃会话 {ctrl.instances.length}
          </span>
        </div>

        <div className="electron-no-drag flex shrink-0 items-center gap-2">
          <div className="hidden items-center gap-1.5 md:flex">
            <span className="text-[11px] text-app-muted">管家策略组</span>
            <div className="w-56">
              <DarkSelect
                value={ctrl.settings.router_llm_policy_group_id ?? ""}
                onChange={(val) => void ctrl.handleSelectRouterPolicy(val)}
                options={[
                  { value: "", label: "暂未选择策略组" },
                  ...ctrl.policies.map((p) => ({
                    value: p.policy_group_id,
                    label: p.name ?? p.policy_group_id,
                  })),
                ]}
                placeholder="选择路由策略组"
                mono
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              ctrl.setCreateInitialClientId(null)
              ctrl.setCreateOpen(true)
            }}
            className={cn(themeClassNames.button.primaryCompact, "gap-1")}
          >
            <Plus size={13} />
            <span>新建受管实例</span>
          </button>

          <button
            type="button"
            onClick={() => ctrl.setSettingsOpen(true)}
            title="LASP 注册中心与本机客户端设置"
            aria-label="LASP 设置"
            className={cn(themeClassNames.button.secondary, "h-7 gap-1 px-2.5 text-xs")}
          >
            <Settings size={13} />
            <span>设置</span>
          </button>
        </div>
      </header>

      {ctrl.errorMessage && (
        <div className={cn(themeClassNames.state.dangerAlert, "mx-4 mt-2 shrink-0")}>
          {ctrl.errorMessage}
        </div>
      )}

      {/* 双栏主体：左侧统一聚合群聊（~70%）+ 右侧三级树监控导航（~30%） */}
      <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[minmax(0,7fr)_minmax(300px,3fr)]">
        <GroupChatTimeline
          messages={ctrl.messages}
          instances={ctrl.instances}
          filterInstanceId={ctrl.filterInstanceId}
          pinnedTargetInstanceId={ctrl.pinnedTargetInstanceId}
          maxAttachments={ctrl.limits.max_attachments_per_message}
          maxAttachmentTotalBytes={ctrl.limits.max_attachment_total_bytes}
          sending={ctrl.sending}
          onSelectFilter={ctrl.setFilterInstanceId}
          onPinTarget={ctrl.setPinnedTargetInstanceId}
          onLocateTreeInstance={ctrl.locateInstanceInTree}
          onInterruptInstance={(id) => void ctrl.handleInterrupt(id)}
          onResetInstance={(id) => void ctrl.handleReset(id)}
          onDeleteInstance={(id) => void ctrl.handleDelete(id)}
          onReplyInteraction={(instId, interactionId, optionText) =>
            void ctrl.handleReplyInteraction(instId, interactionId, optionText)
          }
          onSendMessage={ctrl.handleSendComposerMessage}
        />

        <ManagedTreeSidebar
          clients={ctrl.clients}
          instances={ctrl.instances}
          filterInstanceId={ctrl.filterInstanceId}
          highlightedInstanceId={ctrl.highlightedInstanceId}
          onSelectFilter={ctrl.setFilterInstanceId}
          onMentionInstance={(inst) => ctrl.setPinnedTargetInstanceId(inst.instance_id)}
          onCreateForClient={(clientId) => {
            ctrl.setCreateInitialClientId(clientId)
            ctrl.setCreateOpen(true)
          }}
          onInterruptInstance={(inst) => void ctrl.handleInterrupt(inst)}
          onResetInstance={(inst) => void ctrl.handleReset(inst)}
          onDeleteInstance={(inst) => void ctrl.handleDelete(inst)}
        />
      </div>

      <CreateInstanceModal
        open={ctrl.createOpen}
        clients={ctrl.clients}
        initialClientId={ctrl.createInitialClientId}
        onClose={() => ctrl.setCreateOpen(false)}
        onSubmit={ctrl.handleCreateInstance}
      />

      <LaspHubSettingsModal
        open={ctrl.settingsOpen}
        policies={ctrl.policies}
        initialHubSettings={ctrl.settings}
        onClose={() => ctrl.setSettingsOpen(false)}
        onHubSettingsSaved={ctrl.updateStoreSettings}
      />
    </div>
  )
}
