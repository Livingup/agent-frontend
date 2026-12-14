import { KeyRound, Network } from "lucide-react"
import { useCallback, useEffect, useMemo } from "react"

import { detectRuntimeClientKind } from "@/shared/api/runtimeAccess"
import { getAppShellNavigation } from "@/shared/layout/appShellNavigation"
import { DesktopShellHeader } from "@/shared/layout/DesktopShellHeader"
import { ShellAccountMenu } from "@/shared/layout/ShellAccountMenu"
import { PerformanceProfiler } from "@/shared/performance/PerformanceProfiler"
import { useRuntimeSession } from "@/shared/runtime/RuntimeAuthGate"
import { cn, themeClassNames } from "@/shared/theme/classes"
import { useLaspHubController } from "../hooks/useLaspHubController"
import { useLaspHubPresentationMode } from "../hooks/useLaspHubPresentationMode"
import { useManagedTreeView, type ManagedTreeView } from "../hooks/useManagedTreeView"
import { GroupChatTimeline } from "./GroupChatTimeline"
import { LaspHubSettingsModal } from "./LaspHubSettingsModal"
import { ManagedTreeSidebar } from "./ManagedTreeSidebar"
import { MobileSessionSheet } from "./MobileSessionSheet"

function MobileLaspHubHeader({ view, native }: { view: ManagedTreeView; native: boolean }) {
  const session = useRuntimeSession()
  return (
    <header className={cn(
      "flex shrink-0 items-center justify-between border-b border-app-border/80 bg-app-shell pl-3 text-sm text-app-secondary",
      native ? "pr-[140px]" : "pr-1",
      native && !view.visible && "electron-drag-region",
    )}>
      <h1 className="truncate text-base font-semibold text-app-primary">消息总台</h1>
      <div className="electron-no-drag flex shrink-0 items-center gap-1">
        <button
          ref={view.trigger}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={view.visible}
          onClick={() => view.transition("open")}
          className="inline-flex h-11 items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-sm font-medium text-app-accent hover:bg-app-surface-hover"
        >
          <Network size={18} aria-hidden />
          会话状态
        </button>
        <div className="[&>div>button]:size-11 [&>div>button>svg]:size-5 [&_[role=menu]]:top-full">
          <ShellAccountMenu isMobileShell runtimeSession={session} />
        </div>
      </div>
    </header>
  )
}

export function LaspHubPage() {
  const isDesktopShell = detectRuntimeClientKind() === "electron-desktop"
  const { mobile: isMobileLayout, root } = useLaspHubPresentationMode()
  const navigation = getAppShellNavigation(isMobileLayout)
  const ctrl = useLaspHubController()
  const view = useManagedTreeView(isMobileLayout, ctrl)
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
    <div ref={root} className={cn(
      "fixed inset-x-0 top-0 overflow-hidden bg-app-bg text-app-primary",
      isMobileLayout ? "[--hub-height:100vh] supports-[height:100dvh]:[--hub-height:100dvh] h-[var(--hub-height)]" : "bottom-0",
    )}>
      <div ref={view.background} className={cn(
        "flex h-full min-h-0 flex-col overflow-hidden",
        isMobileLayout && "pt-[env(safe-area-inset-top,0px)] pl-[env(safe-area-inset-left,0px)] pr-[env(safe-area-inset-right,0px)]",
      )}>
      {isMobileLayout ? (
        <MobileLaspHubHeader native={isDesktopShell} view={view} />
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

      <div className={cn("flex min-h-0 min-w-0 flex-1", isMobileLayout && "flex-col")}>
        <PerformanceProfiler id="lasp_hub.timeline" context={timelineProfilerContext}>
          <GroupChatTimeline
            mobile={isMobileLayout}
            timelineRef={view.timeline}
            textareaRef={view.composer}
            sheetVisible={view.visible}
            onInstanceAction={view.tree.act}
            busyInstanceIds={ctrl.busyInstanceIds}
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
            onLocateTreeInstance={view.locate}
            onSelectRouterPolicy={handleSelectRouterPolicy}
            onUploadAttachment={ctrl.handleUploadAttachment}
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

        {!isMobileLayout && <ManagedTreeSidebar tree={view.tree} />}
      </div>

      <LaspHubSettingsModal
        open={!isMobileLayout && ctrl.settingsOpen}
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
      {view.visible && <MobileSessionSheet view={view} />}
    </div>
  )
}
