import { Bot, MessageSquareText, Settings, Sparkles } from "lucide-react"
import { NavLink, Outlet } from "react-router-dom"

const navItems = [
  { to: "/chat", label: "AI 对话", description: "工具驱动执行界面", icon: MessageSquareText },
  { to: "/studio", label: "AI Studio", description: "Agent / Skill / MCP", icon: Sparkles },
  { to: "/settings", label: "系统设置", description: "模型 / 服务商 / Key", icon: Settings },
]

export function AppShell() {
  return (
    <div className="flex h-screen overflow-hidden text-slate-100">
      <aside className="flex w-72 shrink-0 flex-col border-r border-white/10 bg-surface-950/80 px-4 py-5 backdrop-blur-xl">
        <div className="mb-8 flex items-center gap-3 px-2">
          <div className="flex size-11 items-center justify-center rounded-2xl bg-blue-500/18 text-blue-200 shadow-glow">
            <Bot size={24} />
          </div>
          <div>
            <div className="text-lg font-semibold tracking-tight">Spread AI</div>
            <div className="text-xs text-slate-400">Agent Runtime Console</div>
          </div>
        </div>

        <nav className="space-y-2">
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) =>
                [
                  "group flex items-center gap-3 rounded-2xl border px-3 py-3 transition",
                  isActive
                    ? "border-blue-400/30 bg-blue-500/14 text-blue-100 shadow-glow"
                    : "border-transparent text-slate-300 hover:border-white/10 hover:bg-white/6",
                ].join(" ")
              }
            >
              <item.icon size={20} />
              <span>
                <span className="block text-sm font-medium">{item.label}</span>
                <span className="block text-xs text-slate-500 group-hover:text-slate-400">{item.description}</span>
              </span>
            </NavLink>
          ))}
        </nav>

        <div className="mt-auto rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-xs leading-5 text-slate-400">
          第一版前端以工具事件、生命周期消息和独立终端流为核心；LLM token 流仅作为兼容能力预留。
        </div>
      </aside>

      <main className="min-w-0 flex-1 overflow-hidden">
        <Outlet />
      </main>
    </div>
  )
}
