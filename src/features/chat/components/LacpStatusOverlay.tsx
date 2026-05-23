import { RadioTower } from "lucide-react"

import type { LacpClientStatusResponse } from "@/features/chat/api/agentRuntimeApi"
import type { StatusTone } from "@/features/chat/runtime/communicationHealth"

export function LacpStatusOverlay({
  status,
  stacked = false,
}: {
  status: LacpClientStatusResponse | null | undefined
  stacked?: boolean
}) {
  const view = lacpStatusView(status)
  return (
    <span
      className={`pointer-events-auto absolute ${stacked ? "left-3 top-16" : "left-10 top-3"} z-10 inline-flex items-center justify-center rounded-full p-1 transition-colors hover:bg-white/70 hover:shadow-sm hover:backdrop-blur-sm ${lacpIconColorForTone(view.tone)}`}
      title={`LACP WS：${view.detail}`}
      aria-label={`LACP WS：${view.label}`}
      role="status"
    >
      <RadioTower className={`size-4 ${view.isBusy ? "animate-pulse" : ""}`} aria-hidden="true" />
    </span>
  )
}

function lacpStatusView(status: LacpClientStatusResponse | null | undefined): {
  label: string
  detail: string
  tone: StatusTone
  isBusy?: boolean
} {
  if (!status) {
    return {
      label: "未知",
      detail: "LACP WebSocket 状态尚未加载。",
      tone: "neutral",
    }
  }
  if (!status.enabled) {
    return {
      label: "未启用",
      detail: "LACP 客户端未启用。",
      tone: "neutral",
    }
  }
  if (status.connected) {
    return {
      label: "已连接",
      detail: `LACP WebSocket 已连接，已注册 ${status.registered_count}/${status.registration_count} 个实例。`,
      tone: "ok",
    }
  }
  if (status.last_error) {
    return {
      label: "连接异常",
      detail: `LACP WebSocket 连接异常：${status.last_error}`,
      tone: "danger",
    }
  }
  return {
    label: "连接中",
    detail: status.reconnect_attempt > 0
      ? `LACP WebSocket 正在第 ${status.reconnect_attempt} 次重连。`
      : "LACP WebSocket 正在连接。",
    tone: "pending",
    isBusy: true,
  }
}

function lacpIconColorForTone(tone: StatusTone): string {
  if (tone === "ok") return "text-cyan-600"
  if (tone === "pending") return "text-amber-500"
  if (tone === "warning") return "text-amber-600"
  if (tone === "danger") return "text-red-600"
  return "text-stone-400"
}
