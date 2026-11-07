import { useEffect, useMemo } from "react"

import {
  CHAT_BUBBLE_PERSISTENCE_RETRY_DELAY_MS,
  CHAT_BUBBLE_PERSISTENCE_RETRY_LIMIT,
  CHAT_BUBBLE_PERSISTENCE_TIMEOUT_MS,
} from "@/features/chat/runtime/runtimeConfig"
import {
  createChatBubblePersistenceQueue,
  type ChatBubblePersistenceQueue,
} from "@/features/chat/runtime/chatBubblePersistenceQueue"

/**
 * 在 React 组件树中持有一个稳定的 Chat Bubble 持久化队列实例。
 *
 * - 使用 useMemo 保证整个组件生命周期内引用稳定，避免事件回调闭包逐帧失效。
 * - pagehide / 隐藏 / unmount 时先固化最新 pending Outbox，再 clearAll() 释放
 *   AbortController 与 Map 引用；刷新后可由既有 Outbox replay 补发，不新增网络旁路。
 */
export function useChatBubblePersistence(): ChatBubblePersistenceQueue {
  const queue = useMemo(
    () => createChatBubblePersistenceQueue({
      timeoutMs: CHAT_BUBBLE_PERSISTENCE_TIMEOUT_MS,
      retryLimit: CHAT_BUBBLE_PERSISTENCE_RETRY_LIMIT,
      retryDelayMs: CHAT_BUBBLE_PERSISTENCE_RETRY_DELAY_MS,
    }),
    [],
  )
  useEffect(() => {
    const materializePending = () => queue.materializePending()
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") materializePending()
    }
    window.addEventListener("pagehide", materializePending)
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => {
      window.removeEventListener("pagehide", materializePending)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
      queue.materializePending()
      queue.clearAll()
    }
  }, [queue])
  return queue
}
