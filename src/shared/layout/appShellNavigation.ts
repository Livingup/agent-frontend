import {
  Archive,
  Bot,
  BookOpen,
  Braces,
  Brain,
  Cpu,
  Database,
  FileSearch,
  FileText,
  Plug,
  RadioTower,
  Server,
  Settings,
  Sparkles,
  Wrench,
  type LucideIcon,
} from "lucide-react"

export type AppShellNavigationItem = {
  to: string
  label: string
  icon: LucideIcon
  children?: AppShellNavigationItem[]
}

/**
 * 系统配置导航只有一份权威定义。桌面端完整展示；移动端只保留 Chat/Scene Tabs，
 * 不把配置页入口复制到另一套移动菜单，也不通过 CSS 留下不可见但可聚焦的链接。
 */
export const mainNavItems: AppShellNavigationItem[] = [
  {
    to: "/agents",
    label: "Agent",
    icon: Bot,
    children: [
      { to: "/agents/definitions", label: "Agent Definitions", icon: Sparkles },
      { to: "/agents/prompts", label: "Prompt Templates", icon: FileText },
      { to: "/agents/variables", label: "系统变量", icon: Braces },
    ],
  },
  { to: "/mcp", label: "MCP", icon: Plug },
  { to: "/skills", label: "Skill", icon: BookOpen },
  { to: "/memory", label: "Memory", icon: Database },
  {
    to: "/llm",
    label: "LLM",
    icon: Brain,
    children: [
      { to: "/llm/policies", label: "Policies", icon: FileText },
      { to: "/llm/providers", label: "Providers", icon: Server },
      { to: "/llm/models", label: "Models", icon: Cpu },
    ],
  },
  { to: "/context-compression", label: "Compression", icon: Archive },
  { to: "/lacp", label: "LACP", icon: RadioTower },
  { to: "/tools", label: "Tools", icon: Wrench },
]

export const utilityNavItems: AppShellNavigationItem[] = [
  { to: "/settings", label: "Settings", icon: Settings },
  { to: "/logs", label: "log", icon: FileSearch },
]

export function getAppShellNavigation(isMobileShell: boolean) {
  const showConfigurationNavigation = !isMobileShell
  return {
    mainItems: showConfigurationNavigation ? mainNavItems : [],
    utilityItems: showConfigurationNavigation ? utilityNavItems : [],
    showSecondaryNavigation: showConfigurationNavigation,
  }
}
