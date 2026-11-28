const MARKDOWN_WORKER_TIMEOUT_MS = 15_000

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

export function terminateMarkdownRenderWorker(): void {
  worker?.terminate()
  worker = null
  for (const pending of pendingRenders.values()) {
    window.clearTimeout(pending.timeoutId)
    pending.reject(new Error("Markdown Worker was terminated"))
  }
  pendingRenders.clear()
}

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", terminateMarkdownRenderWorker, { once: true })
}
