import { useEffect, useRef, useState } from "react"

/**
 * Scene 单例占用 hook —— 防止同一浏览器中多个 Tab 同时打开同一个 (workspace_path, scene_id)。
 *
 * 设计目标（"单人单工作站"产品定位下的软拦截）：
 * - 后端 attach_scene 是幂等的，多 Tab attach 同一 scene 会拿到同一份 instance / stream，但
 *   并行写入同一 conversation 会让用户困惑（双端各自打字、ask_user 谁先点中谁生效等）。
 * - 这里在前端用 BroadcastChannel 做"同浏览器内单 Owner"协调，不替代后端独占锁。
 *   跨浏览器 / 跨机器场景不在拦截范围内。
 *
 * 协议（BroadcastChannel name = `spread-ai-scene-claim-v1`）：
 * - `query`     : 新 Tab 询问"key 当前是否有 owner"。requesterTabId + requestId 用于响应回址。
 * - `claim`     : 当前 owner 回应 query / 主动宣告 / 仲裁让位后他人接手时使用。
 * - `heartbeat` : owner 周期性广播自己仍存活（5s）。
 * - `release`   : owner 主动释放（key 切换 / 组件卸载 / beforeunload）。
 *
 * 仲裁 split-brain：
 * 两个 Tab 几乎同时 query 同一 key 时，处于 claiming 状态的 Tab 收到他人的 query 后
 * 比较 tab_id 字典序：自己更小则继续等待自己变 owned，更大则立即让位为 occupied。
 *
 * 心跳超时：
 * occupied 状态下连续超过 STALE_THRESHOLD_MS（12s）未收到 owner heartbeat，视为 owner 已崩，
 * 自动重新发起 query 重新占用。
 */

export type SceneClaimState =
  | { status: "idle" }
  | { status: "claiming" }
  | { status: "owned" }
  | { status: "occupied"; ownerTabId: string }

type ClaimMessage =
  | { type: "query"; key: string; requesterTabId: string; requestId: string }
  | { type: "claim"; key: string; ownerTabId: string; replyToRequestId?: string }
  | { type: "heartbeat"; key: string; ownerTabId: string; ts: number }
  | { type: "release"; key: string; ownerTabId: string }

const CHANNEL_NAME = "spread-ai-scene-claim-v1"
const QUERY_TIMEOUT_MS = 300
const HEARTBEAT_INTERVAL_MS = 5_000
const STALE_THRESHOLD_MS = 12_000

/**
 * 监听 / 声明 (workspace_path, scene_id) 在同一浏览器内的单 owner 状态。
 *
 * @param key 占用键，传 null 表示尚未需要占用（未选定 scene）。建议格式 `${workspacePath}::${sceneId}`。
 *            内部对 key 字符串敏感：key 变化会触发"释放旧 key + 占用新 key"流程。
 * @returns
 *   - `state`：当前占用状态。
 *   - `retake()`：在 occupied 状态下让用户主动重新发起 query（语义上"我要接管"，
 *     若旧 owner 已不存在则自然成为 owner；若旧 owner 仍活着则收到其 claim 后回到 occupied）。
 */
export function useSceneSingleton(key: string | null): {
  state: SceneClaimState
  retake: () => void
} {
  const [state, setState] = useState<SceneClaimState>({ status: "idle" })
  const tabIdRef = useRef<string>("")
  if (!tabIdRef.current) {
    tabIdRef.current = `tab-${crypto.randomUUID()}`
  }
  const retakeNonceRef = useRef(0)
  const [retakeNonce, setRetakeNonce] = useState(0)

  useEffect(() => {
    if (!key) {
      setState({ status: "idle" })
      return
    }

    const tabId = tabIdRef.current
    const channel = new BroadcastChannel(CHANNEL_NAME)
    let cancelled = false

    // 当前发起的 query 元数据：用于在 claiming 期间识别"是否轮到自己 owned"。
    let pendingRequestId: string | null = null
    let queryTimeoutId: ReturnType<typeof setTimeout> | null = null
    // owner 心跳定时器。
    let heartbeatIntervalId: ReturnType<typeof setInterval> | null = null
    // owner 健康监测：occupied 状态下记录最近一次 owner heartbeat 时间戳。
    let lastOwnerHeartbeatAt: number | null = null
    let staleCheckIntervalId: ReturnType<typeof setInterval> | null = null
    let currentLocalState: SceneClaimState = { status: "idle" }

    const updateState = (next: SceneClaimState) => {
      currentLocalState = next
      if (!cancelled) setState(next)
    }

    const post = (message: ClaimMessage) => {
      try {
        channel.postMessage(message)
      } catch {
        // BroadcastChannel 在 tab 卸载阶段可能抛错，吞掉。
      }
    }

    const stopHeartbeat = () => {
      if (heartbeatIntervalId !== null) {
        clearInterval(heartbeatIntervalId)
        heartbeatIntervalId = null
      }
    }

    const stopStaleCheck = () => {
      if (staleCheckIntervalId !== null) {
        clearInterval(staleCheckIntervalId)
        staleCheckIntervalId = null
      }
    }

    const becomeOwner = () => {
      pendingRequestId = null
      if (queryTimeoutId !== null) {
        clearTimeout(queryTimeoutId)
        queryTimeoutId = null
      }
      stopStaleCheck()
      lastOwnerHeartbeatAt = null
      updateState({ status: "owned" })
      // 立即广播一次 claim，让任何并发 claiming 的 Tab 立刻让位。
      post({ type: "claim", key, ownerTabId: tabId })
      stopHeartbeat()
      heartbeatIntervalId = setInterval(() => {
        post({ type: "heartbeat", key, ownerTabId: tabId, ts: Date.now() })
      }, HEARTBEAT_INTERVAL_MS)
    }

    const becomeOccupied = (ownerTabId: string) => {
      pendingRequestId = null
      if (queryTimeoutId !== null) {
        clearTimeout(queryTimeoutId)
        queryTimeoutId = null
      }
      stopHeartbeat()
      lastOwnerHeartbeatAt = Date.now()
      updateState({ status: "occupied", ownerTabId })
      // 监测 owner 心跳超时，超时后自动重新发起 query。
      stopStaleCheck()
      staleCheckIntervalId = setInterval(() => {
        if (
          currentLocalState.status === "occupied"
          && lastOwnerHeartbeatAt !== null
          && Date.now() - lastOwnerHeartbeatAt > STALE_THRESHOLD_MS
        ) {
          startClaim()
        }
      }, HEARTBEAT_INTERVAL_MS)
    }

    const startClaim = () => {
      stopHeartbeat()
      stopStaleCheck()
      const requestId = `req-${crypto.randomUUID()}`
      pendingRequestId = requestId
      updateState({ status: "claiming" })
      post({ type: "query", key, requesterTabId: tabId, requestId })
      if (queryTimeoutId !== null) clearTimeout(queryTimeoutId)
      queryTimeoutId = setTimeout(() => {
        // 超时无响应：视为无人占用，自己接管。
        if (currentLocalState.status === "claiming") becomeOwner()
      }, QUERY_TIMEOUT_MS)
    }

    const handleMessage = (event: MessageEvent<ClaimMessage>) => {
      const data = event.data
      if (!data || data.key !== key) return
      switch (data.type) {
        case "query": {
          if (data.requesterTabId === tabId) return
          if (currentLocalState.status === "owned") {
            // 我是 owner：立即回 claim。
            post({
              type: "claim",
              key,
              ownerTabId: tabId,
              replyToRequestId: data.requestId,
            })
            return
          }
          if (currentLocalState.status === "claiming") {
            // 双方并发 query：字典序仲裁，更大的让位。
            if (tabId > data.requesterTabId) {
              becomeOccupied(data.requesterTabId)
            }
            // 否则继续 claiming，等待对方 query 超时让位 / 看到我们的 claim。
          }
          return
        }
        case "claim": {
          if (data.ownerTabId === tabId) return
          // 任何状态下看到他人 claim 该 key → 让位为 occupied。
          becomeOccupied(data.ownerTabId)
          return
        }
        case "heartbeat": {
          if (data.ownerTabId === tabId) return
          if (currentLocalState.status === "occupied" && currentLocalState.ownerTabId === data.ownerTabId) {
            lastOwnerHeartbeatAt = Date.now()
          } else if (currentLocalState.status !== "owned") {
            // 看到陌生 owner 心跳：让位。
            becomeOccupied(data.ownerTabId)
          }
          return
        }
        case "release": {
          if (data.ownerTabId === tabId) return
          if (currentLocalState.status === "occupied" && currentLocalState.ownerTabId === data.ownerTabId) {
            // 旧 owner 释放：重新尝试占用。
            startClaim()
          }
          return
        }
      }
    }

    channel.addEventListener("message", handleMessage)
    // beforeunload 时主动 release，让兄弟 Tab 立刻接管而不必等心跳超时。
    const handleBeforeUnload = () => {
      if (currentLocalState.status === "owned") {
        post({ type: "release", key, ownerTabId: tabId })
      }
    }
    window.addEventListener("beforeunload", handleBeforeUnload)

    startClaim()

    return () => {
      cancelled = true
      window.removeEventListener("beforeunload", handleBeforeUnload)
      channel.removeEventListener("message", handleMessage)
      if (queryTimeoutId !== null) clearTimeout(queryTimeoutId)
      stopHeartbeat()
      stopStaleCheck()
      if (currentLocalState.status === "owned") {
        post({ type: "release", key, ownerTabId: tabId })
      }
      channel.close()
    }
  }, [key, retakeNonce])

  const retake = () => {
    retakeNonceRef.current += 1
    setRetakeNonce(retakeNonceRef.current)
  }

  return { state, retake }
}
