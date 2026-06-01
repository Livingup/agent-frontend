/**
 * 前后端通信健康状态机（pure / 无 React 依赖）。
 *
 * 角色定位
 * - 给定一个 scene 的 SSE 长连接 / HTTP heartbeat 保活 / re-attach 流程的子状态，
 *   显式建模为 `CommunicationHealthState`：三轴独立维护，但对用户来说就是
 *   「与后端的通信是否健康」单一概念。
 * - `getCommunicationView(state)`：按事件严重度由高到低折叠成单个
 *   `StatusViewModel`，避免多个浮层互相覆盖；同时承担用户可读文案的统一来源。
 * - `shouldRecoverStaleHeartbeat(state, now)`：stale watchdog 复用的判定函数，
 *   保证 attach 后首次 heartbeat 就失败、lastHeartbeatAt 为空的 corner case 也能
 *   触发恢复（依次退避取 lastHeartbeatAt → lastErrorAt → attachedAt）。
 *
 * 该模块**只暴露纯函数 + 类型 + 常量**；scene 维度的 React 状态（Record<sceneId,
 * State>）仍由 ChatPage 内部 useState 管理，避免在 React 之外再造一个隐式 store。
 */

import { HEARTBEAT_STALE_TIMEOUT_MS } from "@/features/chat/runtime/runtimeConfig"

export type CommunicationSseStatus =
  | "idle"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "error"
  | "stale"

export type CommunicationHeartbeatStatus = "idle" | "ok" | "error" | "expired"

export type CommunicationRestoreStatus = "idle" | "reattaching" | "failed"

export type CommunicationBackendStatus = "unknown" | "ok" | "unhealthy"

export type CommunicationHealthState = {
  sseStatus: CommunicationSseStatus
  heartbeatStatus: CommunicationHeartbeatStatus
  restoreStatus: CommunicationRestoreStatus
  backendStatus: CommunicationBackendStatus
  lastEventAt?: string
  lastHeartbeatAt?: string
  lastErrorAt?: string
  errorMessage?: string
  reconnectAttempt: number
  /** 连续 heartbeat error 计数；ok 时重置。达到阈值升级为 re-attach。 */
  consecutiveHeartbeatErrors: number
  /** attach 成功时间戳；供 stale watchdog 在 lastHeartbeatAt 缺失时作 fallback。 */
  attachedAt?: string
}

export type StatusTone = "ok" | "pending" | "warning" | "danger" | "neutral"

export type StatusViewModel = {
  label: string
  detail: string
  tone: StatusTone
  bannerText?: string
  isBusy?: boolean
  canRetry?: boolean
}

export const IDLE_COMMUNICATION_HEALTH_STATE: CommunicationHealthState = {
  sseStatus: "idle",
  heartbeatStatus: "idle",
  restoreStatus: "idle",
  backendStatus: "unknown",
  reconnectAttempt: 0,
  consecutiveHeartbeatErrors: 0,
}

/**
 * Scene 级前后端通信健康度统一视图。
 *
 * 底层维护 sseStatus / heartbeatStatus / restoreStatus 三个独立子状态，分别表示
 * SSE 长连接、HTTP heartbeat 保活、re-attach 流程的进度。它们对应的是同一条
 * 前后端通信链路，对前端用户来说就是「与后端的通信是否健康」一件事，因此
 * 这里按事件严重度自上而下的优先级折叠为单个 ViewModel，避免出现多个相互
 * 重叠的状态浮层。
 */
export function getCommunicationView(state: CommunicationHealthState): StatusViewModel {
  // 1. 正在恢复：scene 存活期间 transient 故障优先展示为后台自动恢复，而不是手动-only 失败。
  if (state.restoreStatus === "reattaching") {
    return {
      label: "自动恢复中",
      detail: state.errorMessage ?? "前后端通信会话恢复中，正在后台重新连接并按通信游标同步消息。",
      tone: state.backendStatus === "unhealthy" ? "warning" : "pending",
      bannerText: state.errorMessage ?? "前后端通信会话恢复中，正在后台重新连接并同步消息。",
      isBusy: true,
      canRetry: true,
    }
  }
  // 2. 致命恢复失败：只有缺 scene/stream、权限或协议不兼容等不可自动恢复错误才应进入。
  if (state.restoreStatus === "failed") {
    return {
      label: "连接失败",
      detail: state.errorMessage ?? "前后端通信恢复失败，请手动重新连接。",
      tone: "danger",
      bannerText: state.errorMessage ?? "前后端通信恢复失败，请手动重新连接。",
      canRetry: true,
    }
  }
  if (state.backendStatus === "unhealthy") {
    return {
      label: "后端暂不可用",
      detail: state.errorMessage ?? "后端控制面暂时无响应，系统会在通信恢复链路中继续自动重试。",
      tone: "warning",
      bannerText: state.errorMessage ?? "后端控制面暂时无响应，正在等待恢复；恢复后会自动同步消息。",
      isBusy: true,
      canRetry: true,
    }
  }
  // 3. heartbeat 已过期但 reattach 尚未启动的短暂窗口期
  if (state.heartbeatStatus === "expired") {
    return {
      label: "会话过期",
      detail: state.errorMessage ?? "Scene 会话已过期，正在尝试重新连接。",
      tone: "warning",
      bannerText: state.errorMessage ?? "Scene 会话已过期，正在尝试重新连接。",
      isBusy: true,
    }
  }
  // 4. heartbeat 通信失败：先按瞬时本地卡顿处理，由快重试/恢复 supervisor 自动推进。
  if (state.heartbeatStatus === "error") {
    return {
      label: "通信波动",
      detail: state.errorMessage ?? "前后端通信保活暂时失败，正在自动检查并恢复。",
      tone: "warning",
      bannerText: state.errorMessage ?? "前后端通信保活暂时失败，正在自动检查并恢复。",
      isBusy: true,
      canRetry: true,
    }
  }
  // 5. SSE 连接错误（首次 attach 失败、heartbeat 尚未启动的场景最常见）
  if (state.sseStatus === "error") {
    return {
      label: "连接失败",
      detail: state.errorMessage ?? "SSE 实时事件流连接失败。",
      tone: "danger",
      bannerText: state.errorMessage ?? "SSE 实时事件流连接失败，请重新连接。",
      canRetry: true,
    }
  }
  // 6. SSE 状态不可信（heartbeat 短暂报错或 SSE gap 回放失败）：等待 supervisor 自动恢复。
  if (state.sseStatus === "stale") {
    return {
      label: "待自动恢复",
      detail: state.errorMessage ?? "SSE 实时事件流状态不再可信，正在等待自动恢复。",
      tone: "warning",
      bannerText: state.errorMessage ?? "SSE 实时事件流状态不再可信，恢复后会自动同步消息。",
      isBusy: true,
      canRetry: true,
    }
  }
  // 7. SSE 长连接自动重连中。若控制面与 heartbeat 均正常，只是物理 SSE 刷新，不显示强断开 banner。
  if (state.sseStatus === "reconnecting") {
    if (state.backendStatus === "ok" && state.heartbeatStatus === "ok") {
      return {
        label: "实时流刷新中",
        detail: "后端与会话保活正常，实时事件流正在后台刷新；消息会继续按通信游标同步。",
        tone: "neutral",
        isBusy: true,
      }
    }
    return {
      label: "重连中",
      detail: `SSE 实时事件流连接异常，正在第 ${state.reconnectAttempt} 次重连。`,
      tone: "warning",
      bannerText: "SSE 实时事件流中断，正在重连。Agent 可能仍在后端运行，恢复后会自动同步消息。",
      isBusy: true,
    }
  }
  // 8. SSE 连接中（attach 成功后首次连接尚未建立完成）
  if (state.sseStatus === "connecting") {
    return {
      label: "连接中",
      detail: "正在建立前后端通信连接。",
      tone: "pending",
      isBusy: true,
    }
  }
  // 9. SSE 尚未连接（scene 已打开但还未 attach）
  if (state.sseStatus === "idle") {
    return {
      label: "未连接",
      detail: "前后端通信尚未建立。",
      tone: "neutral",
    }
  }
  // 10. 正常
  return {
    label: "正常",
    detail: state.lastEventAt
      ? `前后端通信正常，最近事件 ${formatConnectionTime(state.lastEventAt)}。`
      : "前后端通信正常。",
    tone: "ok",
  }
}

/**
 * Stale watchdog：在 lastHeartbeatAt 长时间未更新时判定通信已 stale，触发恢复。
 *
 * 取值顺序：lastHeartbeatAt → lastErrorAt → attachedAt。
 * 修复点：attach 后首次 heartbeat 就失败的场景，原实现因 lastHeartbeatAt 为空
 * 导致 watchdog 永远不触发；现在 fallback 到 lastErrorAt/attachedAt 任一有值即可
 * 作为时间基准。
 */
export function shouldRecoverStaleHeartbeat(state: CommunicationHealthState, now: number): boolean {
  if (state.restoreStatus !== "idle") return false
  if (state.heartbeatStatus !== "ok" && state.heartbeatStatus !== "error") return false
  const referenceText = state.lastHeartbeatAt ?? state.lastErrorAt ?? state.attachedAt
  if (!referenceText) return false
  const referenceAt = Date.parse(referenceText)
  return Number.isFinite(referenceAt) && now - referenceAt > HEARTBEAT_STALE_TIMEOUT_MS
}

function formatConnectionTime(value: string): string {
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })
}
