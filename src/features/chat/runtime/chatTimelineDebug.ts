import { CHAT_DEBUG_STORAGE_KEY } from "./runtimeConfig"

type ChatTimelineDebugPayload = Record<string, unknown>

// Capture once per page load: never read synchronous storage on each SSE or timeline update.
export const chatStreamDiagnosticsEnabled = (() => {
  try {
    return typeof window !== "undefined" && ["1", "true", "yes"].includes(window.localStorage.getItem(CHAT_DEBUG_STORAGE_KEY) ?? "")
  } catch {
    return false
  }
})()

const VERBOSE_STAGES = new Set([
  "sse.event", "coordinator.live_batch", "coordinator.event_owner", "coordinator.scope_buffer",
  "coordinator.execution_match", "coordinator.execution_bubble", "router.execution_route",
  "timeline_store.upsert_initial", "timeline_store.upsert_complete", "timeline_panel.snapshot",
])

const PREFIX = "[chat-debug][timeline-recovery]"
const MAX_BUFFERED_LINES = 200
const recentTimelineDebugLines: string[] = []
let nextLine = 0

export function chatTimelineDebug(stage: string, payload: ChatTimelineDebugPayload = {}): void {
  if (!chatStreamDiagnosticsEnabled && VERBOSE_STAGES.has(stage)) return
  const safePayload = sanitizePayload(payload)
  const line = `${PREFIX} ${stage} ${JSON.stringify(safePayload)}`
  if (typeof console !== "undefined") console.debug(line)
  recentTimelineDebugLines[nextLine] = `${new Date().toISOString()} ${line}`
  nextLine = (nextLine + 1) % MAX_BUFFERED_LINES
}

export async function flushChatTimelineDebug(): Promise<void> {
  return Promise.resolve()
}

function sanitizePayload(payload: ChatTimelineDebugPayload): ChatTimelineDebugPayload {
  const result: ChatTimelineDebugPayload = {}
  for (const [key, value] of Object.entries(payload)) {
    if (isSensitiveKey(key)) continue
    if (typeof value === "string") {
      result[key] = safeIdentifier(value)
    } else if (typeof value === "number" || typeof value === "boolean" || value === null) {
      result[key] = value
    } else if (Array.isArray(value)) {
      result[key] = value.length
    } else if (value && typeof value === "object") {
      result[key] = "[object]"
    }
  }
  return result
}

function isSensitiveKey(key: string): boolean {
  return /(?:text|content|message|token|prompt|arguments|result|payload|authorization|credential|secret|password)/i.test(key)
}

function safeIdentifier(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length <= 18) return trimmed
  return `${trimmed.slice(0, 8)}...${trimmed.slice(-8)}`
}
