import ReactMarkdown, { type Components } from "react-markdown"
import { memo, useEffect, useRef, type MouseEvent } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import remarkGfm from "remark-gfm"

import { getOrCreateMarkdownRenderCacheHtml } from "@/features/chat/components/markdownRenderCache"
import type { TextFormat } from "@/features/chat/model/agentEvents"

type MessageContentProps = {
  text: string
  format: TextFormat
  inverted?: boolean
  markdownCacheKey?: string | null
}

const BROWSER_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:"])
const MARKDOWN_REMARK_PLUGINS = [remarkGfm]

const markdownComponents: Components = {
  a({ href, children, node: _node, ...props }) {
    const browserUrl = resolveBrowserUrl(href)
    if (!browserUrl) {
      return <a {...props} href={href}>{children}</a>
    }
    return (
      <a
        {...props}
        href={browserUrl}
        target="_blank"
        rel="noopener noreferrer"
        onClick={(event) => {
          event.preventDefault()
          openUrlInBrowser(browserUrl)
        }}
      >
        {children}
      </a>
    )
  },
}

/**
 * 按 Runtime text_format 渲染聊天消息内容。
 *
 * - `format="html"` 直接渲染 message_user 等 Runtime 已声明为 HTML fragment 的内容，不经过 Markdown 解析。
 * - `format="markdown"` 使用 react-markdown + remark-gfm；非深色气泡复用统一 `.html-document` 文档样式。
 * - `format="json"` 使用 <pre> 代码块；用户侧 `plain_text` / `diff` 直接显示原文本，不再套内层代码块。
 *
 * `inverted=true` 表示消息渲染在深色背景上（如品牌靖蓝用户气泡），
 * 样式翻转为浅色文字 + 白色 strong/code，避免深底深字不可读。
 */
export const MessageContent = memo(function MessageContent({ text, format, inverted = false, markdownCacheKey = null }: MessageContentProps) {
  if (format === "html") {
    return <HtmlDocumentContent html={text} />
  }

  if (format === "json") {
    const className = inverted
      ? "overflow-auto whitespace-pre-wrap rounded-lg bg-app-accent-hover/70 p-3 text-xs text-white"
      : "overflow-auto whitespace-pre-wrap rounded-lg bg-surface-950 p-3 text-xs text-slate-100"
    return <pre className={className}>{text}</pre>
  }

  if (format === "plain_text" || format === "diff") {
    if (inverted) {
      return <div className="max-w-full whitespace-pre-wrap break-words text-sm leading-6 text-white">{text}</div>
    }
    return <pre className="overflow-auto whitespace-pre-wrap rounded-lg bg-app-surface-muted p-3 text-sm leading-6 text-app-primary">{text}</pre>
  }

  const markdownClassName = inverted
    ? "prose-stream prose prose-invert max-w-none text-sm leading-6 text-white prose-p:my-2 prose-ul:my-2 prose-li:my-1 prose-strong:text-white prose-code:text-slate-100 prose-a:text-white hover:prose-a:text-white"
    : "html-document"
  if (markdownCacheKey) {
    const cachedHtml = getOrCreateMarkdownRenderCacheHtml(markdownCacheKey, () => renderMarkdownHtml(text))
    return <HtmlDocumentContent html={cachedHtml} className={markdownClassName} />
  }
  return (
    <div className={markdownClassName}>
      <ReactMarkdown remarkPlugins={MARKDOWN_REMARK_PLUGINS} skipHtml components={markdownComponents}>
        {text}
      </ReactMarkdown>
    </div>
  )
})

function renderMarkdownHtml(text: string): string {
  return renderToStaticMarkup(
    <ReactMarkdown remarkPlugins={MARKDOWN_REMARK_PLUGINS} skipHtml components={markdownComponents}>
      {text}
    </ReactMarkdown>,
  )
}

/**
 * HTML 文档内容渲染器。React 会把普通字符串子节点作为文本转义，
 * 因此 HTML fragment 必须通过 dangerouslySetInnerHTML 注入为真实 DOM。
 *
 * HTML/Markdown 里外部 URL 统一在浏览器打开，避免当前 Chat renderer 被链接导航覆盖。
 */
export const HtmlDocumentContent = memo(function HtmlDocumentContent({ html, className = "html-document" }: { html: string; className?: string }) {
  const containerRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    container.querySelectorAll("a[href]").forEach((anchor) => {
      const browserUrl = resolveBrowserUrl(anchor.getAttribute("href"))
      if (!browserUrl) return
      anchor.setAttribute("href", browserUrl)
      anchor.setAttribute("target", "_blank")
      anchor.setAttribute("rel", "noopener noreferrer")
    })
  }, [html])

  return (
    <div
      ref={containerRef}
      className={className}
      onClick={handleHtmlDocumentLinkClick}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
})

function handleHtmlDocumentLinkClick(event: MouseEvent<HTMLDivElement>) {
  const target = event.target
  if (!(target instanceof Element)) return
  const anchor = target.closest("a[href]")
  if (!(anchor instanceof HTMLAnchorElement) || !event.currentTarget.contains(anchor)) return

  const browserUrl = resolveBrowserUrl(anchor.getAttribute("href"))
  if (!browserUrl) return

  event.preventDefault()
  event.stopPropagation()
  openUrlInBrowser(browserUrl)
}

function resolveBrowserUrl(href: string | null | undefined): string | null {
  const trimmed = href?.trim()
  if (!trimmed || trimmed.startsWith("#")) return null

  try {
    const parsed = new URL(trimmed, window.location.href)
    if (!BROWSER_URL_PROTOCOLS.has(parsed.protocol)) return null
    return parsed.toString()
  } catch {
    return null
  }
}

function openUrlInBrowser(url: string) {
  const bridge = window.spreadDesktop
  if (bridge?.openExternalUrl) {
    void bridge.openExternalUrl(url).catch((error) => {
      console.warn("[chat] open external url failed:", error)
      openUrlWithWindowOpen(url)
    })
    return
  }
  openUrlWithWindowOpen(url)
}

function openUrlWithWindowOpen(url: string) {
  const opened = window.open(url, "_blank", "noopener,noreferrer")
  if (opened) opened.opener = null
}
