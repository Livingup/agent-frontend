import { useQuery } from "@tanstack/react-query"
import { useMemo, useState } from "react"

import { listAgents, type AgentDefinition } from "@/features/studio/studioApi"
import { Badge } from "@/shared/components/Badge"
import {
  ResourceCard,
  ResourceGrid,
  ResourceManagementLayout,
  StatusText,
  countBy,
  filterOptionsFromCounts,
  matchesQuery,
} from "@/shared/components/ResourceManagement"

export function AgentsPage() {
  const { data, isLoading, error } = useQuery({ queryKey: ["agents"], queryFn: listAgents })
  const agents = data ?? []
  const [search, setSearch] = useState("")
  const [activeGroup, setActiveGroup] = useState<string | null>(null)
  const [activeState, setActiveState] = useState<string | null>(null)

  const groupOptions = useMemo(() => filterOptionsFromCounts(countBy(agents, (agent) => agent.group), agents.length), [agents])
  const stateOptions = useMemo(
    () => [
      { value: "__all", label: "全部状态", count: agents.length },
      { value: "enabled", label: "启用", count: agents.filter((agent) => !agent.disabled).length },
      { value: "disabled", label: "禁用", count: agents.filter((agent) => agent.disabled).length },
      { value: "builtin", label: "系统内置", count: agents.filter((agent) => agent.builtin_background_agent).length },
    ],
    [agents],
  )

  const filtered = useMemo(
    () =>
      agents.filter((agent) => {
        if (activeGroup && agent.group !== activeGroup) return false
        if (activeState === "enabled" && agent.disabled) return false
        if (activeState === "disabled" && !agent.disabled) return false
        if (activeState === "builtin" && !agent.builtin_background_agent) return false
        return matchesQuery(
          [
            agent.agent_id,
            agent.name,
            agent.description,
            agent.group,
            agent.disabled ? "禁用 disabled" : "启用 enabled",
            agent.builtin_background_agent ? "系统内置 builtin" : "",
          ],
          search,
        )
      }),
    [activeGroup, activeState, agents, search],
  )

  return (
    <ResourceManagementLayout
      title="Agent 定义"
      count={agents.length}
      searchValue={search}
      onSearchChange={setSearch}
      searchPlaceholder="搜索 Agent 名称 / ID / 描述 / 分组..."
      primaryFilters={groupOptions}
      activePrimary={activeGroup}
      onPrimaryChange={setActiveGroup}
      secondaryFilters={stateOptions}
      activeSecondary={activeState}
      onSecondaryChange={setActiveState}
    >
      <StatusText isLoading={isLoading} error={error} empty={!isLoading && !error && filtered.length === 0} />
      <ResourceGrid>
        {filtered.map((agent) => (
          <AgentCard key={agent.agent_id} agent={agent} />
        ))}
      </ResourceGrid>
    </ResourceManagementLayout>
  )
}

function AgentCard({ agent }: { agent: AgentDefinition }) {
  return (
    <ResourceCard
      title={agent.name ?? agent.agent_id}
      identifier={agent.agent_id}
      description={agent.description}
      actions={<Badge tone={agent.disabled ? "red" : "green"}>{agent.disabled ? "禁用" : "启用"}</Badge>}
      badges={
        <>
          <span>分组 {agent.group}</span>
          <span>工具 {agent.tool_ids.length}</span>
          <span>MCP {agent.mcp_tools.length}</span>
          <span>Skill {agent.skill_ids.length}</span>
          <span>子Agent {agent.available_sub_agent_ids.length}</span>
          {agent.builtin_background_agent && <Badge tone="purple">系统内置</Badge>}
        </>
      }
    />
  )
}
