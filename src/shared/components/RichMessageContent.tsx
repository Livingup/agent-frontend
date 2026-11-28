import ReactMarkdown, { type Components } from "react-markdown"
import { memo, useEffect, useMemo, useRef, useState, type MouseEvent } from "react"
import remarkGfm from "remark-gfm"

import {
  renderSanitizedHtmlIntoElement,
  sanitizeHtmlFragmentString,
} from "@/shared/components/htmlSanitizer"
import {
  getCachedMarkdownRenderCacheHtml,
  getOrCreateMarkdownRenderCacheHtml,
  setMarkdownRenderCacheHtml,
} from "@/shared/components/markdownRenderCache"
import { renderStaticMarkdownHtml } from "@/shared/components/markdownStaticRenderer"
import { renderMarkdownHtmlInWorker } from "@/shared/runtime/markdownRenderWorkerClient"
import { performanceMonitor } from "@/shared/performance/performanceMonitor"

export type RichTextFormat = "plain_text" | "markdown" | "json" | "html" | "diff"
export type LocalImageUrlResolver = (localPath: string) => string

type RichMessageContentProps = {
  text: string
  format: RichTextFormat
  inverted?: boolean
  markdownCacheKey?: string | null
  plainTextVariant?: "block" | "inline"
  resolveLocalImageUrl?: LocalImageUrlResolver
}

const BROWSER_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:"])
const MARKDOWN_REMARK_PLUGINS = [remarkGfm]
const LONG_MARKDOWN_WORKER_THRESHOLD = 8_192
const LONG_MARKDOWN_WORKER_DELAY_MS = 80

/** 仅用于性能埋点的长度分桶；进入本路径的文本已不小于 Worker 阈值。 */
function longMarkdownLengthBucket(text: string): string {
  if (text.length < 10_240) return "8k-10k"
  if (text.length < 102_400) return "10k-100k"
  return ">=100k"
}

function buildMarkdownComponents(resolveLocalImageUrl?: LocalImageUrlResolver): Components {
  return {
    a({ href, children, node: _node, ...props }) {
      const browserUrl = resolveBrowserUrl(href)
      if (browserUrl) {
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
      }
      const localFilePath = resolveLocalFilePath(href)
      if (localFilePath) {
        return (
          <a
            {...props}
            href={href}
            title={`本地路径: ${localFilePath}`}
            onClick={(event) => {
              event.preventDefault()
              openLocalPath(localFilePath)
            }}
          >
            {children}
          </a>
        )
      }
      return <a {...props} href={href}>{children}</a>
    },
    img({ src, alt, ...props }) {
      const effectiveSrc = resolveLocalImageSrc(src, resolveLocalImageUrl) ?? src
      return <img {...props} src={effectiveSrc} alt={alt} />
    },
  }
}

/**
 * 通用按 `text_format` 渲染消息正文（支持 html / markdown / plain_text / json / diff）：
 *
 * - `format="html"` 经过白名单安全净化后渲染为 .html-document 富文本，防止不可信 HTML XSS。
 * - `format="markdown"` 无缓存短文本使用 react-markdown (remark-gfm + skipHtml)；缓存与长文本走 Worker/静态 GFM 管线。
 * - `format="plain_text"` 支持 `block`（独立浅底块）与 `inline`（无外框，贴合气泡配色）。
 */
export const RichMessageContent = memo(function RichMessageContent({
  text,
  format,
  inverted = false,
  markdownCacheKey = null,
  plainTextVariant = "block",
  resolveLocalImageUrl,
}: RichMessageContentProps) {
  const markdownComponents = useMemo(
    () => buildMarkdownComponents(resolveLocalImageUrl),
    [resolveLocalImageUrl],
  )

  if (format === "html") {
    const htmlClassName = inverted
      ? "prose-stream prose prose-invert max-w-none text-sm leading-6 text-white prose-p:my-2 prose-ul:my-2 prose-li:my-1 prose-strong:text-white prose-code:text-slate-100 prose-a:text-white hover:prose-a:text-white"
      : "html-document"
    return (
      <HtmlDocumentContent
        html={text}
        className={htmlClassName}
        resolveLocalImageUrl={resolveLocalImageUrl}
      />
    )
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
    if (plainTextVariant === "inline") {
      return <div className="max-w-full whitespace-pre-wrap break-words text-[13.5px] leading-relaxed text-app-primary">{text}</div>
    }
    return <pre className="overflow-auto whitespace-pre-wrap rounded-lg bg-app-surface-muted p-3 text-sm leading-6 text-app-primary">{text}</pre>
  }

  const markdownClassName = inverted
    ? "prose-stream prose prose-invert max-w-none text-sm leading-6 text-white prose-p:my-2 prose-ul:my-2 prose-li:my-1 prose-strong:text-white prose-code:text-slate-100 prose-a:text-white hover:prose-a:text-white"
    : "html-document"
  if (markdownCacheKey) {
    if (text.length >= LONG_MARKDOWN_WORKER_THRESHOLD) {
      return <DeferredWorkerMarkdownContent text={text} markdownCacheKey={markdownCacheKey} className={markdownClassName} />
    }
    const cachedHtml = getOrCreateMarkdownRenderCacheHtml(markdownCacheKey, () =>
      performanceMonitor.measureSync("markdown.render_static", {
        text_length_bucket: text.length < 1_024 ? "<1k" : text.length < 10_240 ? "1k-10k" : text.length < 102_400 ? "10k-100k" : ">=100k",
      }, () => renderStaticMarkdownHtml(text)),
    )
    return <HtmlDocumentContent html={cachedHtml} className={markdownClassName} resolveLocalImageUrl={resolveLocalImageUrl} />
  }
  return (
    <div className={markdownClassName}>
      <ReactMarkdown remarkPlugins={MARKDOWN_REMARK_PLUGINS} skipHtml components={markdownComponents}>
        {text}
      </ReactMarkdown>
    </div>
  )
})

function DeferredWorkerMarkdownContent({ text, markdownCacheKey, className }: { text: string; markdownCacheKey: string; className: string }) {
  const [workerResult, setWorkerResult] = useState<{ cacheKey: string; html: string } | null>(null)
  const cachedHtml = getCachedMarkdownRenderCacheHtml(markdownCacheKey)

  useEffect(() => {
    if (getCachedMarkdownRenderCacheHtml(markdownCacheKey)) return
    let cancelled = false
    const timerId = window.setTimeout(() => {
      const startedAt = performance.now()
      void renderMarkdownHtmlInWorker(text).then((html) => {
        setMarkdownRenderCacheHtml(markdownCacheKey, html)
        performanceMonitor.observe("span", "markdown.render_worker", performance.now() - startedAt, {
          text_length_bucket: longMarkdownLengthBucket(text),
        })
        if (!cancelled) setWorkerResult({ cacheKey: markdownCacheKey, html })
      }).catch((error: unknown) => {
        if (cancelled) return
        console.warn("[rich-text] Markdown Worker rendering failed; falling back to the main thread", error)
        try {
          const html = getOrCreateMarkdownRenderCacheHtml(markdownCacheKey, () =>
            performanceMonitor.measureSync("markdown.render_static_fallback", {
              text_length_bucket: longMarkdownLengthBucket(text),
            }, () => renderStaticMarkdownHtml(text)),
          )
          setWorkerResult({ cacheKey: markdownCacheKey, html })
        } catch (fallbackError) {
          console.warn("[rich-text] Markdown fallback rendering failed; keeping plain text visible", fallbackError)
        }
      })
    }, LONG_MARKDOWN_WORKER_DELAY_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timerId)
    }
  }, [markdownCacheKey, text])

  const html = cachedHtml ?? (workerResult?.cacheKey === markdownCacheKey ? workerResult.html : null)
  if (html !== null) return <HtmlDocumentContent html={html} className={className} />
  return <pre className={`${className} whitespace-pre-wrap`}>{text}</pre>
}

/**
 * HTML 片段安全渲染器：经白名单节点净化后直接替换 DOM 子节点（无 live `innerHTML` mXSS 风险），
 * 并在注入前按需转换本地图片代理路径，统一拦截外部 URL 与本地文件路径点击行为。
 */
export const HtmlDocumentContent = memo(function HtmlDocumentContent({
  html,
  className = "html-document",
  resolveLocalImageUrl,
}: {
  html: string
  className?: string
  resolveLocalImageUrl?: LocalImageUrlResolver
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const transformedHtml = useMemo(
    () => transformHtmlDocumentImages(html, resolveLocalImageUrl),
    [html, resolveLocalImageUrl],
  )
  const ssrFallbackHtml = useMemo(
    () => (typeof DOMParser === "undefined" ? sanitizeHtmlFragmentString(transformedHtml) : null),
    [transformedHtml],
  )

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    renderSanitizedHtmlIntoElement(container, transformedHtml)
    container.querySelectorAll("a[href]").forEach((anchor) => {
      const href = anchor.getAttribute("href")
      const browserUrl = resolveBrowserUrl(href)
      if (browserUrl) {
        anchor.setAttribute("href", browserUrl)
        anchor.setAttribute("target", "_blank")
        anchor.setAttribute("rel", "noopener noreferrer")
        return
      }
      const localFilePath = resolveLocalFilePath(href)
      if (localFilePath) {
        anchor.setAttribute("title", `本地路径: ${localFilePath}`)
      }
    })
  }, [transformedHtml])

  if (ssrFallbackHtml !== null) {
    return (
      <div
        ref={containerRef}
        className={className}
        onClick={handleHtmlDocumentLinkClick}
        dangerouslySetInnerHTML={{ __html: ssrFallbackHtml }}
      />
    )
  }

  return (
    <div
      ref={containerRef}
      className={className}
      onClick={handleHtmlDocumentLinkClick}
    />
  )
})

function handleHtmlDocumentLinkClick(event: MouseEvent<HTMLDivElement>) {
  const target = event.target
  if (!(target instanceof Element)) return
  const anchor = target.closest("a[href]")
  if (!(anchor instanceof HTMLAnchorElement) || !event.currentTarget.contains(anchor)) return

  const rawHref = anchor.getAttribute("href")
  const browserUrl = resolveBrowserUrl(rawHref)
  if (browserUrl) {
    event.preventDefault()
    event.stopPropagation()
    openUrlInBrowser(browserUrl)
    return
  }

  const localFilePath = resolveLocalFilePath(rawHref)
  if (localFilePath) {
    event.preventDefault()
    event.stopPropagation()
    openLocalPath(localFilePath)
  }
}

export function transformHtmlDocumentImages(
  html: string,
  resolveLocalImageUrl?: LocalImageUrlResolver,
): string {
  if (!html || !html.includes("<img") || !resolveLocalImageUrl) return html
  return html.replace(/<img\b([^>]*?)\bsrc=(["']?)([^"'\s>]+)\2([^>]*?)>/gi, (match, prefix, quote, src, suffix) => {
    const converted = resolveLocalImageSrc(src, resolveLocalImageUrl)
    if (converted) {
      const q = quote || '"'
      return `<img${prefix}src=${q}${converted}${q}${suffix}>`
    }
    return match
  })
}

export function resolveLocalFilePath(href: string | null | undefined): string | null {
  const trimmed = href?.trim()
  if (!trimmed || trimmed.startsWith("#")) return null

  if (/^(https?|mailto|data|blob|javascript):/i.test(trimmed)) {
    return null
  }

  if (/^file:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed)
      let pathname = decodeURIComponent(url.pathname)
      if (/^\/[a-zA-Z]:[/|\\]/.test(pathname)) {
        pathname = pathname.slice(1)
      }
      return pathname.replace(/\//g, "\\")
    } catch {
      let clean = trimmed.replace(/^file:\/{2,3}/i, "")
      clean = decodeURIComponent(clean)
      return clean.replace(/\//g, "\\")
    }
  }

  if (/^[a-zA-Z]:[/\\]/.test(trimmed)) {
    return trimmed.replace(/\//g, "\\")
  }

  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    return trimmed
  }

  return null
}

export function resolveLocalImageSrc(
  src: string | null | undefined,
  resolveLocalImageUrl?: LocalImageUrlResolver,
): string | null {
  if (!src || !resolveLocalImageUrl) return null
  const trimmed = src.trim()
  if (/^(https?:\/\/|data:|blob:)/i.test(trimmed)) {
    return null
  }
  const localPath = resolveLocalFilePath(trimmed)
  if (localPath) {
    return resolveLocalImageUrl(localPath)
  }
  return null
}

function resolveBrowserUrl(href: string | null | undefined): string | null {
  const trimmed = href?.trim()
  if (!trimmed || trimmed.startsWith("#")) return null

  try {
    const base = typeof window !== "undefined" ? window.location.href : "http://127.0.0.1/"
    const parsed = new URL(trimmed, base)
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
      console.warn("[rich-text] open external url failed:", error)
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

function openLocalPath(filePath: string) {
  const bridge = window.spreadDesktop
  if (bridge?.isElectron && typeof bridge.openSystemPath === "function") {
    void bridge.openSystemPath(filePath).then((result) => {
      if (!result?.ok && typeof bridge.revealSystemPath === "function") {
        void bridge.revealSystemPath(filePath)
      }
    }).catch((error) => {
      console.warn("[rich-text] open system path failed:", error)
      if (typeof bridge.revealSystemPath === "function") {
        void bridge.revealSystemPath(filePath)
      }
    })
    return
  }
  if (typeof navigator !== "undefined" && navigator?.clipboard?.writeText) {
    void navigator.clipboard.writeText(filePath).then(() => {
      console.info("[rich-text] local file path copied to clipboard:", filePath)
    }).catch((error) => {
      console.warn("[rich-text] copy local file path failed:", error)
    })
  }
}
