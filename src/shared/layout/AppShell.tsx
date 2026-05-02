import { Bot, BookOpen, Brain, ChevronDown, FolderOpen, MessageSquareText, Plug, Plus, Settings, Wrench } from "lucide-react"
import { NavLink, Outlet } from "react-router-dom"

const mainNavItems = [
  { to: "/chat", label: "对话", icon: MessageSquareText },
  { to: "/agents", label: "Agent", icon: Bot },
  { to: "/mcp", label: "MCP", icon: Plug },
  { to: "/skills", label: "Skill", icon: BookOpen },
  { to: "/llm", label: "LLM", icon: Brain },
  { to: "/tools", label: "工具", icon: Wrench },
]

export function AppShell() {
  return (
    <div className="fixed inset-0 flex flex-col overflow-hidden bg-[#101112] text-slate-100">
      <header className="flex h-9 shrink-0 items-center border-b border-white/10 bg-[#1a1c1e] px-3 text-xs">
        <div className="flex min-w-0 flex-1 items-center">
          <button className="inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-slate-400 hover:bg-white/8 hover:text-white">
            <FolderOpen size={13} />
            <span>workspace-demo</span>
            <ChevronDown size={11} />
          </button>
        </div>
        <button className="inline-flex items-center gap-1 rounded px-2.5 py-1 text-slate-400 hover:bg-white/8 hover:text-white">
          <Plus size={13} />
          新对话
        </button>
      </header>

      <div className="flex min-h-0 flex-1">
        <aside className="flex w-12 shrink-0 flex-col items-center border-r border-white/10 bg-[#141719] py-2">
          <nav className="flex flex-1 flex-col gap-1">
          {mainNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                [
                  "group flex flex-col items-center justify-center gap-0.5 rounded-lg px-1 py-1.5 transition",
                  isActive
                    ? "bg-white/12 text-white"
                    : "text-slate-500 hover:bg-white/8 hover:text-white",
                ].join(" ")
              }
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
                isActive
                  ? "bg-white/12 text-white"
                  : "text-slate-500 hover:bg-white/8 hover:text-white",
              ].join(" ")
            }
            title="设置"
          >
            <Settings size={18} />
            <span className="text-[9px] leading-none">设置</span>
          </NavLink>
        </aside>

        <main className="min-w-0 flex-1 overflow-hidden">
          <Outlet />
        </main>
      </div>

      <footer className="flex h-6 shrink-0 items-center justify-between border-t border-white/10 bg-[#0d0f10] px-3 text-[11px] text-slate-400">
        <div>main*</div>
        <div className="flex items-center gap-4">
          <span className="text-emerald-400">Agent: research_assistant</span>
          <span>MCP 3/3</span>
          <span>上下文: 128K / 200K</span>
        </div>
      </footer>
    </div>
  )
}

