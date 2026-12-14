import { statusToneClasses } from "@/features/chat/components/statusTone"
import type { StatusTone } from "@/features/chat/runtime/communicationHealth"
import type { InstanceStatus, Unavailable } from "@/features/chat/model/instanceStatus.rules"

export type AgentInstanceStatusViewModel = {
  label: string
  tone: StatusTone
}

const unavailable = {
  missing: "无实例", loading: "正在获取状态", error: "状态获取失败", unknown: "状态未知",
} as const

export function getAgentInstanceStatusView(value: InstanceStatus | Unavailable): AgentInstanceStatusViewModel {
  if (typeof value === "string") return { label: unavailable[value], tone: "neutral" }
  if (value.status === "running") return { label: "执行中", tone: "ok" }
  if (value.waiting_reason === "user_input") return { label: "等待用户", tone: "warning" }
  if (value.waiting_reason === "external_event") return { label: "等待中（外部事件）", tone: "pending" }
  return { label: "空闲", tone: "neutral" }
}

export function AgentStatusBadge({ view }: { view: AgentInstanceStatusViewModel }) {
  return (
    <span
      className={`inline-block size-2 shrink-0 rounded-full ${statusToneClasses(view.tone).dot}`}
      title={`Agent 实例状态：${view.label}`}
      aria-hidden="true"
    />
  )
}
