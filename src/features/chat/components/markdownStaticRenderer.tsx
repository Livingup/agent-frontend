import ReactMarkdown from "react-markdown"
import { renderToStaticMarkup } from "react-dom/server"
import remarkGfm from "remark-gfm"

const MARKDOWN_REMARK_PLUGINS = [remarkGfm]

/**
 * Pure Markdown-to-HTML rendering shared by the main thread and the dedicated Worker.
 * Raw HTML stays disabled. Links and local image URLs are intentionally left untouched
 * here because HtmlDocumentContent applies the desktop/browser adapters on the main thread.
 */
export function renderStaticMarkdownHtml(text: string): string {
  return renderToStaticMarkup(
    <ReactMarkdown remarkPlugins={MARKDOWN_REMARK_PLUGINS} skipHtml>
      {text}
    </ReactMarkdown>,
  )
}
