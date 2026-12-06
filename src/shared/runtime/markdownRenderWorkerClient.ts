import {
  getCachedMarkdownRenderCacheHtml,
  setMarkdownRenderCacheHtml,
} from "@/shared/components/markdownRenderCache"

const MARKDOWN_WORKER_TIMEOUT_MS = 15_000
const PREWARM_CONCURRENCY = 2

type PendingMarkdownRender = {
  resolve: (html: string) => void
  reject: (error: Error) => void
  timeoutId: number
}

let worker: Worker | null = null
let nextRequestId = 1
const pendingRenders = new Map<number, PendingMarkdownRender>()

function ensureWorker(): Worker {
  if (worker) return worker
  worker = new Worker(new URL("../workers/markdownRender.worker.ts", import.meta.url), { type: "module" })
  worker.onmessage = (event: MessageEvent<{ requestId: number; html?: string; error?: string }>) => {
    const { requestId, html, error } = event.data
    const pending = pendingRenders.get(requestId)
    if (!pending) return
    pendingRenders.delete(requestId)
    window.clearTimeout(pending.timeoutId)
    if (typeof html === "string") pending.resolve(html)
    else pending.reject(new Error(error || "Markdown rendering failed"))
  }
  worker.onerror = () => {
    const currentWorker = worker
    worker = null
    currentWorker?.terminate()
    for (const pending of pendingRenders.values()) {
      window.clearTimeout(pending.timeoutId)
      pending.reject(new Error("Markdown worker stopped unexpectedly"))
    }
    pendingRenders.clear()
  }
  return worker
}

export function renderMarkdownHtmlInWorker(text: string): Promise<string> {
  if (typeof Worker === "undefined" || typeof window === "undefined") {
    return Promise.reject(new Error("Markdown Worker is unavailable"))
  }
  const requestId = nextRequestId++
  return new Promise<string>((resolve, reject) => {
    const timeoutId = window.setTimeout(() => {
      pendingRenders.delete(requestId)
      reject(new Error("Markdown Worker rendering timed out"))
    }, MARKDOWN_WORKER_TIMEOUT_MS)
    pendingRenders.set(requestId, { resolve, reject, timeoutId })
    ensureWorker().postMessage({ requestId, text })
  })
}

const prewarmInFlightKeys = new Set<string>()
const prewarmQueue: Array<{ scopeId?: string | null; cacheKey: string; text: string }> = []
let activePrewarmCount = 0

function pumpPrewarmQueue(): void {
  if (typeof Worker === "undefined" || typeof window === "undefined") {
    prewarmQueue.length = 0
    return
  }
  while (activePrewarmCount < PREWARM_CONCURRENCY && prewarmQueue.length > 0) {
    const nextItem = prewarmQueue.shift()
    if (!nextItem) break
    const compositeKey = `${nextItem.scopeId ?? "__default__"}::${nextItem.cacheKey}`
    if (getCachedMarkdownRenderCacheHtml(nextItem.cacheKey, nextItem.scopeId) !== null) {
      prewarmInFlightKeys.delete(compositeKey)
      continue
    }
    activePrewarmCount += 1
    void renderMarkdownHtmlInWorker(nextItem.text)
      .then((html) => {
        setMarkdownRenderCacheHtml(nextItem.cacheKey, html, nextItem.scopeId)
      })
      .catch(() => {
        // Best-effort prewarm; visible mount handles fallback cleanly if Worker rejects.
      })
      .finally(() => {
        prewarmInFlightKeys.delete(compositeKey)
        activePrewarmCount = Math.max(0, activePrewarmCount - 1)
        pumpPrewarmQueue()
      })
  }
}

export function prewarmMarkdownRenderCache(
  items: ReadonlyArray<{ scopeId?: string | null; cacheKey: string; text: string }>,
): void {
  if (typeof Worker === "undefined" || typeof window === "undefined") return
  for (const item of items) {
    if (!item.cacheKey || !item.text) continue
    if (getCachedMarkdownRenderCacheHtml(item.cacheKey, item.scopeId) !== null) continue
    const compositeKey = `${item.scopeId ?? "__default__"}::${item.cacheKey}`
    if (prewarmInFlightKeys.has(compositeKey)) continue
    prewarmInFlightKeys.add(compositeKey)
    prewarmQueue.push(item)
  }
  pumpPrewarmQueue()
}

export function terminateMarkdownRenderWorker(): void {
  worker?.terminate()
  worker = null
  prewarmQueue.length = 0
  prewarmInFlightKeys.clear()
  activePrewarmCount = 0
  for (const pending of pendingRenders.values()) {
    window.clearTimeout(pending.timeoutId)
    pending.reject(new Error("Markdown Worker was terminated"))
  }
  pendingRenders.clear()
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", terminateMarkdownRenderWorker, { once: true })
}
