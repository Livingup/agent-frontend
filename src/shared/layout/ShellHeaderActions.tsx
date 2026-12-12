import { AppWindow, MessagesSquare } from "lucide-react"
import type { ReactNode } from "react"

import { useAppNotification } from "@/shared/interaction/AppInteractionProvider"
import { ShellAccountMenu } from "@/shared/layout/ShellAccountMenu"
import { usePanelVisibilityStore } from "@/shared/layout/panelVisibilityStore"
import { useRuntimeSession } from "@/shared/runtime/RuntimeAuthGate"

type SpreadDesktopBridge = {
  isElectron?: boolean
  openNewWindow?: () => Promise<unknown>
  openLaspHubWindow?: () => Promise<unknown>
}

export function ShellHeaderActions({
  hasOpenedProject,
  hideLaspHubEntry = false,
  extraDesktopActions,
  isChatRoute,
  isDesktopShell,
  isMobileShell,
}: {
  hasOpenedProject: boolean
  hideLaspHubEntry?: boolean
  extraDesktopActions?: ReactNode
  isChatRoute: boolean
  isDesktopShell: boolean
  isMobileShell: boolean
}) {
  const runtimeSession = useRuntimeSession()
  const { notify } = useAppNotification()
  const workspacePanelVisible = usePanelVisibilityStore((state) => state.workspacePanelVisible)
  const terminalPanelVisible = usePanelVisibilityStore((state) => state.terminalPanelVisible)
  const toggleWorkspacePanel = usePanelVisibilityStore((state) => state.toggleWorkspacePanel)
  const toggleTerminalPanel = usePanelVisibilityStore((state) => state.toggleTerminalPanel)
  if (!hasOpenedProject && !runtimeSession.authenticated) return null

  const handleOpenNewWindow = () => {
    const desktopBridge = isDesktopShell
      ? ((window as Window & { spreadDesktop?: SpreadDesktopBridge }).spreadDesktop ?? null)
      : null
    if (desktopBridge?.openNewWindow) {
      void desktopBridge.openNewWindow().catch((error) => {
        console.error("[shell] open new window failed", error)
      })
      return
    }
    if (typeof window === "undefined") return
    window.open(window.location.href, "_blank", "noopener")
  }

  const handleOpenLaspHub = () => {
    const desktopBridge = isDesktopShell
      ? ((window as Window & { spreadDesktop?: SpreadDesktopBridge }).spreadDesktop ?? null)
      : null
    if (desktopBridge?.openLaspHubWindow) {
      void desktopBridge.openLaspHubWindow().catch((error) => {
        console.error("[shell] open lasp hub window failed", error)
      })
      return
    }
    if (typeof window === "undefined") return
    try {
      const win = window.open("/lasp-hub", "spread-ai-lasp-hub")
      if (win && !win.closed) {
        win.focus?.()
        return
      }
    } catch (error) {
      console.warn("[shell] open lasp hub tab failed", error)
    }
    if (isMobileShell) {
      notify({
        tone: "warning",
        message: "未能打开消息总台。请允许弹出窗口后重试，或长按消息气泡图标在新标签页打开。",
      })
    }
  }

  return (
    <div className={[
      isMobileShell
        ? "electron-no-drag ml-auto flex shrink-0 items-center gap-1"
        : "electron-no-drag ml-2 flex shrink-0 items-center gap-1 border-l border-app-border/80 pl-2",
    ].join(" ")}>
      {hasOpenedProject && isChatRoute && !isMobileShell && (
        <button
          type="button"
          onClick={toggleWorkspacePanel}
          title={workspacePanelVisible ? "隐藏左侧工作目录树" : "显示左侧工作目录树"}
          aria-label={workspacePanelVisible ? "隐藏左侧工作目录树" : "显示左侧工作目录树"}
          aria-pressed={workspacePanelVisible}
          className={[
            "inline-flex h-7 w-7 items-center justify-center rounded-md transition",
            workspacePanelVisible
              ? "bg-app-selected text-app-primary"
              : "text-app-muted hover:bg-app-surface-hover hover:text-app-primary",
          ].join(" ")}
        >
          <PanelLeftIcon size={14} filled={workspacePanelVisible} />
        </button>
      )}
      {hasOpenedProject && isChatRoute && !isMobileShell && (
        <button
          type="button"
          onClick={toggleTerminalPanel}
          title={terminalPanelVisible ? "隐藏右侧执行区" : "显示右侧执行区"}
          aria-label={terminalPanelVisible ? "隐藏右侧执行区" : "显示右侧执行区"}
          aria-pressed={terminalPanelVisible}
          className={[
            "inline-flex h-7 w-7 items-center justify-center rounded-md transition",
            terminalPanelVisible
              ? "bg-app-selected text-app-primary"
              : "text-app-muted hover:bg-app-surface-hover hover:text-app-primary",
          ].join(" ")}
        >
          <PanelRightIcon size={14} filled={terminalPanelVisible} />
        </button>
      )}
      {runtimeSession.authenticated && !hideLaspHubEntry && (
        isMobileShell ? (
          <a
            href="/lasp-hub"
            target="spread-ai-lasp-hub"
            title="消息总台"
            aria-label="消息总台"
            className="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary active:bg-app-selected"
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
              event.preventDefault()
              handleOpenLaspHub()
            }}
          >
            <MessagesSquare size={16} aria-hidden />
          </a>
        ) : (
          <button
            type="button"
            onClick={handleOpenLaspHub}
            title="消息总台"
            aria-label="消息总台"
            className="inline-flex size-7 items-center justify-center rounded-md text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary"
          >
            <MessagesSquare size={14} aria-hidden />
          </button>
        )
      )}
      {!isMobileShell ? extraDesktopActions : null}
      {hasOpenedProject && (
        <button
          type="button"
          onClick={handleOpenNewWindow}
          title={isDesktopShell ? "新建窗口" : "在新标签页打开"}
          aria-label={isDesktopShell ? "新建窗口" : "在新标签页打开"}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary"
        >
          <AppWindow size={14} />
        </button>
      )}
      <ShellAccountMenu isMobileShell={isMobileShell} runtimeSession={runtimeSession} />
    </div>
  )
}

function PanelLeftIcon({ filled = false, size = 14 }: { filled?: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M9 3v18" />
      {filled && <rect x="3" y="3" width="6" height="18" rx="2" fill="currentColor" stroke="none" />}
    </svg>
  )
}

function PanelRightIcon({ filled = false, size = 14 }: { filled?: boolean; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M15 3v18" />
      {filled && <rect x="15" y="3" width="6" height="18" rx="2" fill="currentColor" stroke="none" />}
    </svg>
  )
}
