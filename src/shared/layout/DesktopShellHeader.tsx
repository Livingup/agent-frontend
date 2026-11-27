import type { ReactNode } from "react"
import { NavLink } from "react-router-dom"

import type { AppShellNavigationItem } from "@/shared/layout/appShellNavigation"
import { ShellHeaderActions } from "@/shared/layout/ShellHeaderActions"

export function DesktopShellHeader({
  activeMain,
  applyDragRegion,
  extraActions,
  hasOpenedProject,
  hideLaspHubEntry = false,
  isChatRoute,
  isDesktopShell,
  isLogsRoute,
  mainItems,
  onSelectNavRoute,
  showConfigurationNavigation,
  utilityItems,
}: {
  activeMain?: AppShellNavigationItem
  applyDragRegion: boolean
  extraActions?: ReactNode
  hasOpenedProject: boolean
  hideLaspHubEntry?: boolean
  isChatRoute: boolean
  isDesktopShell: boolean
  isLogsRoute: boolean
  mainItems: AppShellNavigationItem[]
  onSelectNavRoute?: (targetTo: string) => void
  showConfigurationNavigation?: boolean
  utilityItems: AppShellNavigationItem[]
}) {
  const shouldShowNav = showConfigurationNavigation ?? hasOpenedProject
  return (
    <header className={[
      "flex min-h-9 shrink-0 items-center border-b border-app-border/80 bg-app-shell text-xs text-app-secondary shadow-[0_1px_0_rgba(255,255,255,0.75)]",
      isDesktopShell ? "pl-2 pr-[140px]" : "px-3",
      applyDragRegion ? "electron-drag-region" : "",
    ].filter(Boolean).join(" ")}>
      {shouldShowNav && (
        <div className="electron-no-drag mr-2 flex shrink-0 items-center gap-1 border-r border-app-border/80 pr-2">
          {mainItems.map((item) => {
            const targetTo = item.children?.[0]?.to ?? item.to
            return (
              <NavLink
                key={item.to}
                to={targetTo}
                onClick={onSelectNavRoute ? (event) => {
                  event.preventDefault()
                  onNavigate(targetTo, onSelectNavRoute)
                } : undefined}
                className={[
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] transition whitespace-nowrap shrink-0",
                  activeMain?.to === item.to
                    ? "bg-app-selected text-app-primary"
                    : "text-app-muted hover:bg-app-surface-hover hover:text-app-primary",
                ].join(" ")}
                title={item.label}
              >
                <item.icon size={14} />
                <span>{item.label}</span>
              </NavLink>
            )
          })}
          {utilityItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={onSelectNavRoute ? (event) => {
                event.preventDefault()
                onNavigate(item.to, onSelectNavRoute)
              } : undefined}
              className={({ isActive }) => [
                "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] transition whitespace-nowrap shrink-0",
                isActive || (item.to === "/logs" && isLogsRoute)
                  ? "bg-app-selected text-app-primary"
                  : "text-app-muted hover:bg-app-surface-hover hover:text-app-primary",
              ].join(" ")}
              title={item.label}
            >
              <item.icon size={14} />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </div>
      )}
      {/* SceneTabsBar 的按钮自行标记 no-drag；tabs 间隙仍可用于 Electron 窗口拖拽。 */}
      <div
        id="chat-scene-tabs-header-slot"
        className="flex h-full min-w-0 flex-1 items-end justify-center overflow-hidden"
      />
      <ShellHeaderActions
        extraDesktopActions={extraActions}
        hasOpenedProject={hasOpenedProject}
        hideLaspHubEntry={hideLaspHubEntry}
        isChatRoute={isChatRoute}
        isDesktopShell={isDesktopShell}
        isMobileShell={false}
      />
    </header>
  )
}

function onNavigate(targetTo: string, callback: (to: string) => void) {
  callback(targetTo)
}
