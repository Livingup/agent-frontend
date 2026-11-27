import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom"

import { loadWorkspaceGitStatus, type WorkspaceGitRepositoryStatus, type WorkspaceGitStatusResponse } from "@/features/chat/api/workspacesApi"
import { ChatPage } from "@/features/chat/components/ChatPage"
import { useSceneUiStore } from "@/features/chat/model/sceneStore"
import { getAppShellNavigation, mainNavItems } from "@/shared/layout/appShellNavigation"
import { DesktopShellHeader } from "@/shared/layout/DesktopShellHeader"
import { MobileShellHeader } from "@/shared/layout/MobileShellHeader"
import { usePanelVisibilityStore } from "@/shared/layout/panelVisibilityStore"
import { useDocumentTitleFromWorkspace } from "@/shared/hooks/useDocumentTitleFromWorkspace"
import { useIsMobileRuntimeLayout } from "@/shared/hooks/useRuntimeLayoutMode"

type WorkspaceGitStatusViewItem = {
  key: string
  repositoryName: string
  statusText: string
  title: string
  dirty: boolean
}

function getWorkspaceGitStatusViewItems(response: WorkspaceGitStatusResponse | undefined): WorkspaceGitStatusViewItem[] {
  if (!response) return []
  return getWorkspaceGitRepositories(response).map((repository) => {
    const repositoryName = getRepositoryDisplayName(repository)
    const statusText = repository.display_text || repository.branch || "HEAD"
    const dirtyText = repository.dirty ? "有未提交更新" : "干净"
    const reasonText = repository.reason ? `；原因: ${repository.reason}` : ""
    return {
      key: repository.repository_path || repository.relative_path,
      repositoryName,
      statusText,
      title: `Git 仓库: ${repositoryName}\n相对路径: ${repository.relative_path}\n路径: ${repository.repository_path}\n状态: ${statusText}（${dirtyText}）${reasonText}`,
      dirty: repository.dirty,
    }
  })
}

function getRepositoryDisplayName(repository: WorkspaceGitRepositoryStatus): string {
  const pathName = getPathBaseName(repository.repository_path)
  if (pathName) return pathName
  const relativeName = repository.relative_path === "." ? null : getPathBaseName(repository.relative_path)
  return relativeName || "Git"
}

function getPathBaseName(path: string | null | undefined): string | null {
  const normalizedPath = path?.replace(/\\/g, "/").replace(/\/+$/, "")
  if (!normalizedPath) return null
  return normalizedPath.split("/").filter(Boolean).pop() || null
}

function getWorkspaceGitRepositories(response: WorkspaceGitStatusResponse): WorkspaceGitRepositoryStatus[] {
  if (response.repositories?.length) return response.repositories
  if (!response.is_git_repository_root) return []
  return [
    {
      repository_path: response.workspace_path,
      relative_path: ".",
      branch: response.branch,
      dirty: response.dirty,
      display_text: response.display_text,
      reason: response.reason,
    },
  ]
}

export function AppShell() {
  const location = useLocation()
  const navigate = useNavigate()
  // 多窗口/多 Tab 各自根据本窗口 workspace 同步 OS 窗口标题（任务栏/Alt-Tab）。
  useDocumentTitleFromWorkspace()
  const isChatRoute = location.pathname === "/chat" || location.pathname.startsWith("/chat/")
  const isLogsRoute = location.pathname === "/logs" || location.pathname.startsWith("/logs/")
  const isDesktopShell = typeof window !== "undefined" && "spreadDesktop" in window
  const isMobileLayout = useIsMobileRuntimeLayout()
  const isMobileShell = !isDesktopShell && isMobileLayout
  const navigation = getAppShellNavigation(isMobileShell)
  const electronDragEnabled = usePanelVisibilityStore((state) => state.electronDragEnabled)
  const toggleElectronDrag = usePanelVisibilityStore((state) => state.toggleElectronDrag)
  const currentProject = useSceneUiStore((state) => state.currentProject)
  const currentWorkspacePath = useSceneUiStore((state) => state.currentWorkspacePath)
  const hasOpenedProject = Boolean(currentProject && currentWorkspacePath)
  const workspaceGitStatusQuery = useQuery({
    queryKey: ["workspace", "git-status", currentWorkspacePath],
    queryFn: () => loadWorkspaceGitStatus({ workspace_path: currentWorkspacePath ?? "" }),
    enabled: Boolean(currentWorkspacePath),
    retry: false,
    staleTime: 5_000,
    refetchInterval: hasOpenedProject ? 30_000 : false,
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: true,
  })
  const workspaceGitStatusItems = getWorkspaceGitStatusViewItems(workspaceGitStatusQuery.data)
  const workspaceGitStatusTitle = workspaceGitStatusItems.length
    ? workspaceGitStatusItems.map((item) => item.title).join("\n")
    : undefined
  // inspectorOverlayActive：自动检测 IDE 注入的「选择元素」浮层是否处于选择模式。
  // 多数选择器浮层（Windsurf / Cascade / React DevTools 等）进入选择模式时会把 <html>
  // 或 <body> 的 cursor 切到 'crosshair'。我们用 MutationObserver 监听 style/class 变化，
  // 命中时把 header drag-region 临时关闭，让浮层的 capture-phase click 能在 header
  // 区域接收到事件——drag-region 在 mousedown 阶段就被 Chromium 直接消费给原生拖拽，
  // 事件不会冒泡到 JS，必须在 CSS 层让位。
  const [inspectorOverlayActive, setInspectorOverlayActive] = useState(false)
  const activeMain = mainNavItems.find((item) => {
    if (item.children?.some((child) => location.pathname === child.to || location.pathname.startsWith(`${child.to}/`))) return true
    return location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)
  })

  // 键盘快捷键 Ctrl/Cmd+Alt+D：手动切换 header drag-region。
  // 用作自动检测的兜底：如果某个 IDE 浮层选择模式没有改 cursor:crosshair，
  // 用户也能主动按一下让 header 让位、选完元素再按一下恢复拖拽。
  useEffect(() => {
    if (!isDesktopShell) return
    const handler = (event: KeyboardEvent) => {
      if (!event.altKey) return
      if (!(event.ctrlKey || event.metaKey)) return
      if (event.key.toLowerCase() !== "d") return
      event.preventDefault()
      toggleElectronDrag()
    }
    window.addEventListener("keydown", handler)
    return () => window.removeEventListener("keydown", handler)
  }, [isDesktopShell, toggleElectronDrag])

  // 自动检测 <html>/<body> 上 cursor:crosshair：IDE 选择浮层进入选择模式时
  // 通常会临时改 cursor，监听 style/class 变化命中后置 inspectorOverlayActive=true，
  // 在 CSS 层临时关闭 header drag-region 让出 click 优先级。
  useEffect(() => {
    if (!isDesktopShell) return
    if (typeof window === "undefined" || typeof document === "undefined") return
    const detect = () => {
      const bodyCursor = document.body?.style.cursor
      const rootCursor = document.documentElement?.style.cursor
      const computedBodyCursor = document.body ? getComputedStyle(document.body).cursor : ""
      const isCrosshair = (
        bodyCursor === "crosshair"
        || rootCursor === "crosshair"
        || computedBodyCursor === "crosshair"
      )
      setInspectorOverlayActive((prev) => (prev === isCrosshair ? prev : isCrosshair))
    }
    detect()
    const observer = new MutationObserver(detect)
    if (document.body) {
      observer.observe(document.body, { attributes: true, attributeFilter: ["style", "class"] })
    }
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ["style", "class"] })
    return () => observer.disconnect()
  }, [isDesktopShell])

  // 复合状态：只有「桌面壳 + 用户开关启用 + 当前不在选择元素模式」三者同时成立时才施加 drag-region。
  const applyDragRegion = isDesktopShell && electronDragEnabled && !inspectorOverlayActive

  useEffect(() => {
    if (!isDesktopShell) return
    const desktopBridge = (window as Window & {
      spreadDesktop?: { onNavigateRoute?: (handler: (route: string) => void) => () => void }
    }).spreadDesktop
    if (typeof desktopBridge?.onNavigateRoute !== "function") return
    return desktopBridge.onNavigateRoute((route) => {
      navigate(route)
    })
  }, [isDesktopShell, navigate])

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-app-bg text-app-primary">
      {/*
        header 的 drag/no-drag 与 padding 是分离的两件事：
        - `pl-2 pr-[140px]` 仅取决于是否运行在 Electron 桌面壳，用来给 Windows minimize/maximize/close
          原生 overlay 留空间；浏览器使用 `px-3` 即可。
        - `electron-drag-region` 取决于复合开关 `applyDragRegion`：用户主动关闭、
          或 IDE 选择浮层进入选择模式时都会让位，避免 Chromium 在 mousedown 阶段
          抢走鼠标事件、导致选择浮层无法在 header 区域接收 click。
      */}
      {isMobileShell ? (
        <MobileShellHeader hasOpenedProject={hasOpenedProject} isChatRoute={isChatRoute} />
      ) : (
        <DesktopShellHeader
          activeMain={activeMain}
          applyDragRegion={applyDragRegion}
          hasOpenedProject={hasOpenedProject}
          isChatRoute={isChatRoute}
          isDesktopShell={isDesktopShell}
          isLogsRoute={isLogsRoute}
          mainItems={navigation.mainItems}
          showConfigurationNavigation={hasOpenedProject || !isChatRoute}
          utilityItems={navigation.utilityItems}
        />
      )}

      <div className="flex min-h-0 min-w-0 flex-1">
        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {navigation.showSecondaryNavigation && (hasOpenedProject || !isChatRoute) && activeMain?.children && (
            <div className="flex h-10 shrink-0 items-center gap-1 overflow-x-auto border-b border-app-border/80 bg-app-bg px-2 sm:px-4">
              {activeMain.children.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    [
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition",
                      isActive ? "bg-app-selected text-app-primary" : "text-app-muted hover:bg-app-surface-hover hover:text-app-primary",
                    ].join(" ")
                  }
                >
                  <item.icon size={14} />
                  {item.label}
                </NavLink>
              ))}
            </div>
          )}
          <div className="min-h-0 flex-1 overflow-hidden">
            <div className={isChatRoute ? "h-full" : "hidden h-full"}>
              <ChatPage />
            </div>
            <div className={isChatRoute ? "hidden h-full" : "h-full"}>
              <Outlet />
            </div>
          </div>
        </main>
      </div>

      {!isMobileShell && (
        <footer className={[
          "flex h-6 shrink-0 items-center justify-between border-t border-app-border/80 bg-app-shell px-3 text-[11px] text-app-muted",
        ].join(" ")}>
          <div className="flex min-w-0 flex-1 items-center gap-1.5 overflow-hidden whitespace-nowrap" title={workspaceGitStatusTitle}>
            {workspaceGitStatusItems.map((item, index) => (
              <span key={item.key} className="inline-flex min-w-0 items-center gap-1.5" title={item.title}>
                {index > 0 ? <span className="shrink-0 text-app-muted/45" aria-hidden="true">|</span> : null}
                <span className="min-w-0 max-w-[120px] truncate text-app-secondary">
                  {item.repositoryName}
                </span>
                <span className={item.dirty ? "min-w-0 max-w-[90px] truncate text-emerald-600" : "min-w-0 max-w-[90px] truncate text-app-muted"}>
                  {item.statusText}
                </span>
              </span>
            ))}
          </div>
        </footer>
      )}
    </div>
  )
}
