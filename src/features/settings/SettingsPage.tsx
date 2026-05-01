import { KeyRound, ServerCog, SlidersHorizontal } from "lucide-react"

import { Badge } from "@/shared/components/Badge"
import { Panel, PanelHeader } from "@/shared/components/Panel"

const cards = [
  {
    title: "模型元数据",
    description: "管理模型 ID、上下文窗口、能力标签和默认参数。",
    endpoint: "GET /api/llm-registry/models",
    icon: SlidersHorizontal,
  },
  {
    title: "服务商配置",
    description: "管理 OpenAI、Claude、Gemini 等服务商和模型绑定。",
    endpoint: "GET /api/llm-registry/providers",
    icon: ServerCog,
  },
  {
    title: "API Key",
    description: "第一版预留专门安全接口，避免前端回显完整密钥。",
    endpoint: "待后端提供 masked key API",
    icon: KeyRound,
  },
]

export function SettingsPage() {
  return (
    <div className="h-full overflow-auto px-8 py-7">
      <header className="mb-7">
        <Badge tone="blue">System Settings</Badge>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">系统设置</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
          管理模型、服务商、API Key 等系统资源。第一版先搭建页面结构和后端 REST 接入边界。
        </p>
      </header>

      <div className="grid grid-cols-3 gap-5">
        {cards.map((card) => (
          <Panel key={card.title} className="overflow-hidden">
            <PanelHeader title={card.title} description={card.description} />
            <div className="space-y-4 p-5">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-white/8 text-blue-200">
                <card.icon size={22} />
              </div>
              <div className="rounded-2xl border border-white/10 bg-slate-950/40 px-3 py-2 font-mono text-xs text-slate-300">
                {card.endpoint}
              </div>
            </div>
          </Panel>
        ))}
      </div>
    </div>
  )
}
