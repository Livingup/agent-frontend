import { NavLink } from "react-router-dom"

import type { AppShellNavigationItem } from "@/shared/layout/appShellNavigation"
import { ShellHeaderActions } from "@/shared/layout/ShellHeaderActions"

export function DesktopShellHeader({
  activeMain,
  applyDragRegion,
  hasOpenedProject,
  isChatRoute,
  isDesktopShell,
  isLogsRoute,
  mainItems,
  utilityItems,
}: {
  activeMain?: AppShellNavigationItem
  applyDragRegion: boolean
  hasOpenedProject: boolean
  isChatRoute: boolean
  isDesktopShell: boolean
  isLogsRoute: boolean
  mainItems: AppShellNavigationItem[]
  utilityItems: AppShellNavigationItem[]
}) {
  return (
    <header className={[
      "flex min-h-9 shrink-0 items-center border-b border-app-border/80 bg-app-shell text-xs text-app-secondary shadow-[0_1px_0_rgba(255,255,255,0.75)]",
      isDesktopShell ? "pl-2 pr-[140px]" : "px-3",
      applyDragRegion ? "electron-drag-region" : "",
    ].filter(Boolean).join(" ")}>
      {hasOpenedProject && (
        <div className="electron-no-drag mr-2 flex shrink-0 items-center gap-1 border-r border-app-border/80 pr-2">
          {mainItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.children?.[0]?.to ?? item.to}
              className={[
                "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] transition",
                activeMain?.to === item.to
                  ? "bg-app-selected text-app-primary"
                  : "text-app-muted hover:bg-app-surface-hover hover:text-app-primary",
              ].join(" ")}
              title={item.label}
            >
              <item.icon size={14} />
              <span>{item.label}</span>
            </NavLink>
          ))}
          {utilityItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => [
                "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] transition",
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
        hasOpenedProject={hasOpenedProject}
        isChatRoute={isChatRoute}
        isDesktopShell={isDesktopShell}
        isMobileShell={false}
      />
    </header>
  )
}
