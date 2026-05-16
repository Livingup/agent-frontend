import { Bot, BookOpen, Brain, ChevronDown, Cpu, FileText, FolderOpen, MessageSquareText, Plug, Plus, Server, Settings, Sparkles, Wrench } from "lucide-react"
import { NavLink, Outlet, useLocation } from "react-router-dom"

import { ChatPage } from "@/features/chat/components/ChatPage"
import { useWorkspaceUiStore } from "@/features/chat/model/workspaceStore"

const mainNavItems = [
  { to: "/chat", label: "Chat", icon: MessageSquareText },
  {
    to: "/agents",
    label: "Agent",
    icon: Bot,
    children: [
      { to: "/agents/definitions", label: "Agent Definitions", icon: Sparkles },
      { to: "/agents/prompts", label: "Prompt Templates", icon: FileText },
    ],
  },
  { to: "/mcp", label: "MCP", icon: Plug },
  { to: "/skills", label: "Skill", icon: BookOpen },
  {
    to: "/llm",
    label: "LLM",
    icon: Brain,
    children: [
      { to: "/llm/providers", label: "Providers", icon: Server },
      { to: "/llm/models", label: "Models", icon: Cpu },
      { to: "/llm/policies", label: "Policies", icon: FileText },
    ],
  },
  { to: "/tools", label: "Tools", icon: Wrench },
]

export function AppShell() {
  const location = useLocation()
  const currentWorkspace = useWorkspaceUiStore((state) => state.currentWorkspace)
  const isChatRoute = location.pathname === "/chat" || location.pathname.startsWith("/chat/")
  const isDesktopShell = typeof window !== "undefined" && "spreadDesktop" in window
  const activeMain = mainNavItems.find((item) => {
    if (item.children?.some((child) => location.pathname === child.to || location.pathname.startsWith(`${child.to}/`))) return true
    return location.pathname === item.to || location.pathname.startsWith(`${item.to}/`)
  })

  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-[#101112] text-slate-100">
      <header className={[
        "flex h-9 shrink-0 items-center border-b border-white/10 bg-[#1a1c1e] text-xs",
        isDesktopShell ? "electron-drag-region pl-2 pr-[140px]" : "px-3",
      ].join(" ")}>
        {isDesktopShell && (
          <div className="electron-no-drag mr-2 flex shrink-0 items-center gap-1 border-r border-white/10 pr-2">
            {mainNavItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.children?.[0]?.to ?? item.to}
                className={[
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] transition",
                  activeMain?.to === item.to ? "bg-white/12 text-white" : "text-slate-400 hover:bg-white/8 hover:text-white",
                ].join(" ")}
                title={item.label}
              >
                <item.icon size={14} />
                <span>{item.label}</span>
              </NavLink>
            ))}
            <NavLink
              to="/settings"
              className={({ isActive }) =>
                [
                  "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] transition",
                  isActive ? "bg-white/12 text-white" : "text-slate-400 hover:bg-white/8 hover:text-white",
                ].join(" ")
              }
              title="Settings"
            >
              <Settings size={14} />
              <span>Settings</span>
            </NavLink>
          </div>
        )}
        <div className={[isChatRoute ? "hidden" : "flex", "min-w-0 flex-1 items-center"].join(" ")}>
          <NavLink to="/chat" className="electron-no-drag inline-flex min-w-0 items-center gap-1.5 rounded px-2.5 py-1 text-slate-400 hover:bg-white/8 hover:text-white">
            <FolderOpen size={13} />
            <span className="truncate">{currentWorkspace?.name ?? "No workspace selected"}</span>
            <ChevronDown size={11} />
          </NavLink>
        </div>
        <div
          id="chat-scene-tabs-header-slot"
          className={[isChatRoute ? "flex" : "hidden", "electron-no-drag min-w-0 flex-1 items-center justify-center overflow-hidden"].join(" ")}
        />
        <NavLink to="/chat" className={[isChatRoute ? "hidden" : "inline-flex", "electron-no-drag items-center gap-1 rounded px-2.5 py-1 text-slate-400 hover:bg-white/8 hover:text-white"].join(" ")}>
          <Plus size={13} />
          New chat
        </NavLink>
      </header>

      <div className="flex min-h-0 flex-1">
        {!isDesktopShell && <aside className="flex w-12 shrink-0 flex-col items-center border-r border-white/10 bg-[#141719] py-2">
          <nav className="flex flex-1 flex-col gap-1">
            {mainNavItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.children?.[0]?.to ?? item.to}
                className={[
                  "group flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 transition",
                  activeMain?.to === item.to ? "bg-white/12 text-white" : "text-slate-500 hover:bg-white/8 hover:text-white",
                ].join(" ")}
                title={item.label}
              >
                <item.icon size={18} />
                <span className="text-[9px] leading-none">{item.label}</span>
              </NavLink>
            ))}
          </nav>
          <NavLink
            to="/settings"
            className={({ isActive }) =>
              [
                "group flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 transition",
                isActive ? "bg-white/12 text-white" : "text-slate-500 hover:bg-white/8 hover:text-white",
              ].join(" ")
            }
            title="Settings"
          >
            <Settings size={18} />
            <span className="text-[9px] leading-none">Settings</span>
          </NavLink>
        </aside>}

        <main className="flex min-w-0 flex-1 flex-col overflow-hidden">
          {activeMain?.children && (
            <div className="flex h-10 shrink-0 items-center gap-1 border-b border-white/10 bg-[#101112] px-4">
              {activeMain.children.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  className={({ isActive }) =>
                    [
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition",
                      isActive ? "bg-white/10 text-slate-100" : "text-slate-500 hover:bg-white/8 hover:text-slate-200",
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

      <footer className="flex h-6 shrink-0 items-center justify-between border-t border-white/10 bg-[#0d0f10] px-3 text-[11px] text-slate-400">
        <div>main*</div>
        <div className="flex items-center gap-4">
          <span className="text-emerald-400">Agent: Not selected</span>
          <span>MCP</span>
          <span>Context</span>
        </div>
      </footer>
    </div>
  )
}
