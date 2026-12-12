import { KeyRound } from "lucide-react"
import { useCallback, useEffect, useMemo } from "react"

import { detectRuntimeClientKind } from "@/shared/api/runtimeAccess"
import { useIsMobileRuntimeLayout } from "@/shared/hooks/useRuntimeLayoutMode"
import { getAppShellNavigation } from "@/shared/layout/appShellNavigation"
import { DesktopShellHeader } from "@/shared/layout/DesktopShellHeader"
import { ShellAccountMenu } from "@/shared/layout/ShellAccountMenu"
import { PerformanceProfiler } from "@/shared/performance/PerformanceProfiler"
import { useRuntimeSession } from "@/shared/runtime/RuntimeAuthGate"
import { cn, themeClassNames } from "@/shared/theme/classes"
import { useLaspHubController } from "../hooks/useLaspHubController"
import { GroupChatTimeline } from "./GroupChatTimeline"
import { LaspHubSettingsModal } from "./LaspHubSettingsModal"
import { ManagedTreeSidebar } from "./ManagedTreeSidebar"

function MobileLaspHubHeader() {
  const session = useRuntimeSession()
  return (
    <header className="flex shrink-0 items-center justify-between border-b border-app-border/80 bg-app-shell px-2 py-1 text-xs text-app-secondary">
      <h1 className="px-1 text-sm font-semibold text-app-primary">消息总台</h1>
      <ShellAccountMenu isMobileShell runtimeSession={session} />
    </header>
  )
}

export function LaspHubPage() {
  const isDesktopShell = detectRuntimeClientKind() === "electron-desktop"
  const isMobileLayout = useIsMobileRuntimeLayout()
  const navigation = getAppShellNavigation(isMobileLayout)
  const ctrl = useLaspHubController()
  const timelineProfilerContext = useMemo(
    () => ({ mode: ctrl.filterInstanceId ? "filtered" : "global" }),
    [ctrl.filterInstanceId],
  )

  useEffect(() => {
    document.title = "消息总台 · Spread AI"
  }, [])

  const handleLoadOlderMessages = useCallback(() => {
    void ctrl.handleLoadOlderMessages()
  }, [ctrl.handleLoadOlderMessages])
  const handleSelectRouterPolicy = useCallback((id: string) => {
    void ctrl.handleSelectRouterPolicy(id)
  }, [ctrl.handleSelectRouterPolicy])
  const handleInterruptInstance = useCallback((id: string) => {
    void ctrl.handleInterrupt(id)
  }, [ctrl.handleInterrupt])
  const handleResetInstance = useCallback((id: string) => {
    void ctrl.handleReset(id)
  }, [ctrl.handleReset])
  const handleDeleteInstance = useCallback((id: string) => {
    void ctrl.handleDelete(id)
  }, [ctrl.handleDelete])
  const handleRespondInteraction = useCallback(
    (payload: Parameters<typeof ctrl.handleRespondInteraction>[0]) => {
      void ctrl.handleRespondInteraction(payload)
    },
    [ctrl.handleRespondInteraction],
  )
  const handleRetryDispatch = useCallback((id: string) => {
    void ctrl.handleRetryDispatch(id)
  }, [ctrl.handleRetryDispatch])
  const handleCancelDispatch = useCallback((id: string) => {
    void ctrl.handleCancelDispatch(id)
  }, [ctrl.handleCancelDispatch])
  const handleReeditDispatch = useCallback((id: string) => {
    void ctrl.handleReeditDispatch(id)
  }, [ctrl.handleReeditDispatch])

  function handleSelectTopNavRoute(targetTo: string) {
    const desktopBridge = (
      typeof window !== "undefined"
        ? (window as Window & {
            spreadDesktop?: { openMainWindowRoute?: (path: string) => Promise<unknown> }
          }).spreadDesktop
        : null
    )
    if (isDesktopShell && typeof desktopBridge?.openMainWindowRoute === "function") {
      void desktopBridge.openMainWindowRoute(targetTo).catch((error) => {
        console.error("[lasp-hub] open main window route failed", error)
      })
      return
    }
    if (typeof window === "undefined") return
    const win = window.open(targetTo, "spread-ai-main")
    win?.focus?.()
  }

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-app-bg text-app-primary">
      {isMobileLayout ? (
        <MobileLaspHubHeader />
      ) : (
        <DesktopShellHeader
          applyDragRegion={isDesktopShell}
          hasOpenedProject={false}
          hideLaspHubEntry
          isChatRoute={false}
          isDesktopShell={isDesktopShell}
          isLogsRoute={false}
          mainItems={navigation.mainItems}
          onSelectNavRoute={handleSelectTopNavRoute}
          showConfigurationNavigation
          utilityItems={navigation.utilityItems}
          extraActions={
            <button
              type="button"
              onClick={() => ctrl.setSettingsOpen(true)}
              title="查看 Hub 接入地址与 API Key"
              className="inline-flex h-7 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-[11px] font-medium text-app-secondary transition hover:bg-app-surface-hover hover:text-app-primary"
            >
              <KeyRound size={13.5} />
              <span>接入凭据</span>
            </button>
          }
        />
      )}

      {(ctrl.sseState === "reconnecting" || ctrl.sseState === "error") && (
        <div className={cn(themeClassNames.state.warningAlert, "mx-6 mt-2 shrink-0 text-xs")}>
          {ctrl.sseState === "reconnecting"
            ? "实时事件流重连中，重连后将自动拉取最新快照..."
            : "实时事件流连接异常，正在尝试恢复..."}
        </div>
      )}

      {ctrl.errorMessage && (
        <div className={cn(themeClassNames.state.dangerAlert, "mx-6 mt-2 shrink-0 text-xs")}>
          {ctrl.errorMessage}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <PerformanceProfiler id="lasp_hub.timeline" context={timelineProfilerContext}>
          <GroupChatTimeline
            messages={ctrl.messages}
            isViewingHistory={ctrl.isViewingHistory}
            hasNewerUnloadedMessages={ctrl.hasNewerUnloadedMessages}
            unseenNewerMessageCount={ctrl.unseenNewerMessageCount}
            firstItemIndex={ctrl.firstItemIndex}
            hasMoreMessages={ctrl.messagePageHasMore}
            loadingOlderMessages={ctrl.loadingOlderMessages}
            olderMessagesError={ctrl.olderMessagesError}
            dispatches={ctrl.dispatches}
            systemErrors={ctrl.systemErrors}
            interactionSubmissions={ctrl.interactionSubmissions}
            busyDispatchIds={ctrl.busyDispatchIds}
            draftRestore={ctrl.draftRestore}
            clients={ctrl.clients}
            instances={ctrl.instances}
            policies={ctrl.policies}
            routerPolicyGroupId={ctrl.settings.router_llm_policy_group_id ?? ""}
            filterInstanceId={ctrl.filterInstanceId}
            pinnedTargetInstanceId={ctrl.pinnedTargetInstanceId}
            maxAttachments={ctrl.limits.max_attachments_per_message}
            maxAttachmentTotalBytes={ctrl.limits.max_attachment_total_bytes}
            sending={ctrl.sending}
            onSelectFilter={ctrl.setFilterInstanceId}
            onViewingHistoryChange={ctrl.setViewingHistory}
            onJumpToLatest={ctrl.handleJumpToLatest}
            onLoadOlderMessages={handleLoadOlderMessages}
            onPinTarget={ctrl.setPinnedTargetInstanceId}
            onLocateTreeInstance={ctrl.locateInstanceInTree}
            onSelectRouterPolicy={handleSelectRouterPolicy}
            onUploadAttachment={ctrl.handleUploadAttachment}
            onInterruptInstance={handleInterruptInstance}
            onResetInstance={handleResetInstance}
            onDeleteInstance={handleDeleteInstance}
            onUpdateInteractionDraft={ctrl.handleUpdateInteractionDraft}
            onRespondInteraction={handleRespondInteraction}
            onSendMessage={ctrl.handleSendComposerMessage}
            onRetryDispatch={handleRetryDispatch}
            onClarifyDispatch={ctrl.handleClarifyDispatch}
            onCancelDispatch={handleCancelDispatch}
            onReeditDispatch={handleReeditDispatch}
            onConsumeDraftRestore={ctrl.consumeDraftRestore}
          />
        </PerformanceProfiler>

        <ManagedTreeSidebar
          clients={ctrl.clients}
          instances={ctrl.instances}
          filterInstanceId={ctrl.filterInstanceId}
          highlightedInstanceId={ctrl.highlightedInstanceId}
          onSelectFilter={ctrl.setFilterInstanceId}
          onMentionInstance={(inst) => ctrl.setPinnedTargetInstanceId(inst.instance_id)}
          onInterruptInstance={(inst) => void ctrl.handleInterrupt(inst)}
          onResetInstance={(inst) => void ctrl.handleReset(inst)}
          onDeleteInstance={(inst) => void ctrl.handleDelete(inst)}
        />
      </div>

      <LaspHubSettingsModal
        open={ctrl.settingsOpen}
        discoveryUrl={ctrl.discoveryUrl}
        apiKey={ctrl.hubApiKey}
        apiKeyPreview={ctrl.settings.api_key_preview}
        loading={ctrl.credentialsLoading}
        rotating={ctrl.rotatingKey}
        errorMessage={ctrl.credentialsError}
        onClose={() => ctrl.setSettingsOpen(false)}
        onCopy={(val, label) => void ctrl.handleCopyCredential(val, label)}
        onRotateKey={() => void ctrl.handleRotateHubApiKey()}
      />
    </div>
  )
}
