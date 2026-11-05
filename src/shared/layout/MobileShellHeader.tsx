import { ShellHeaderActions } from "@/shared/layout/ShellHeaderActions"

/** 移动 Header 不接收配置导航数据，只保留 Chat Scene Tabs 与共享账号/新窗口动作。 */
export function MobileShellHeader({
  hasOpenedProject,
  isChatRoute,
}: {
  hasOpenedProject: boolean
  isChatRoute: boolean
}) {
  return (
    <header className="flex min-h-9 shrink-0 items-center border-b border-app-border/80 bg-app-shell px-2 py-1 text-xs text-app-secondary shadow-[0_1px_0_rgba(255,255,255,0.75)]">
      <div
        id="chat-scene-tabs-header-slot"
        className={[
          "mobile-scene-tabs-header-slot flex h-8 min-w-0 flex-1 items-end overflow-hidden",
          hasOpenedProject ? "" : "hidden",
        ].join(" ")}
      />
      <ShellHeaderActions
        hasOpenedProject={hasOpenedProject}
        isChatRoute={isChatRoute}
        isDesktopShell={false}
        isMobileShell
      />
    </header>
  )
}
