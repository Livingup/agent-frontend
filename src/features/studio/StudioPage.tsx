import { Bot, Boxes, FileText, PlugZap, Wrench } from "lucide-react"

import { Badge } from "@/shared/components/Badge"
import { Panel, PanelHeader } from "@/shared/components/Panel"

const sections = [
  { title: "Agent 定义", description: "创建、编辑、启用和禁用 AgentDefinition。", endpoint: "/api/agents", icon: Bot },
  { title: "Skill 查看", description: "查看已发现的 Skill 仓库和元数据。", endpoint: "/api/skills", icon: Boxes },
  { title: "MCP 服务", description: "配置 MCP 服务并检查工具和资源能力。", endpoint: "/api/mcp-config", icon: PlugZap },
  { title: "提示词模板", description: "管理系统提示词片段和可复用模板。", endpoint: "/api/prompt-snippets", icon: FileText },
  { title: "工具目录", description: "查看本地工具、Schema、生命周期元数据。", endpoint: "/api/tools", icon: Wrench },
]

export function StudioPage() {
  return (
    <div className="h-full overflow-auto px-8 py-7">
      <header className="mb-7">
        <Badge tone="purple">AI Studio</Badge>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">AI Studio</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-slate-400">
          Studio 负责 Agent 定义管理、Skill 查看、MCP 服务配置、系统提示词模板配置和工具目录查看。
        </p>
      </header>

      <div className="grid grid-cols-2 gap-5 2xl:grid-cols-3">
        {sections.map((section) => (
          <Panel key={section.title} className="overflow-hidden">
            <PanelHeader title={section.title} description={section.description} />
            <div className="flex items-center justify-between p-5">
              <div className="flex size-12 items-center justify-center rounded-2xl bg-white/8 text-purple-200">
                <section.icon size={22} />
              </div>
              <code className="rounded-xl border border-white/10 bg-slate-950/50 px-3 py-2 text-xs text-slate-300">
                {section.endpoint}
              </code>
            </div>
          </Panel>
        ))}
      </div>
    </div>
  )
}
