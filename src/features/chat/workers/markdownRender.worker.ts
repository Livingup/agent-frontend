import { renderStaticMarkdownHtml } from "@/features/chat/components/markdownStaticRenderer"

type MarkdownRenderWorkerRequest = {
  requestId: number
  text: string
}

type MarkdownRenderWorkerResponse = {
  requestId: number
  html?: string
  error?: string
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<MarkdownRenderWorkerRequest>) => void) | null
  postMessage: (message: MarkdownRenderWorkerResponse) => void
}

workerScope.onmessage = (event) => {
  const { requestId, text } = event.data
  try {
    workerScope.postMessage({ requestId, html: renderStaticMarkdownHtml(text) })
  } catch (error) {
    workerScope.postMessage({
      requestId,
      error: error instanceof Error ? error.message : "Markdown rendering failed",
    })
  }
}
