import { memo, useEffect, useMemo, useRef, useState, type MouseEvent } from "react"

import {
  renderSanitizedHtmlIntoElement,
  sanitizeHtmlFragmentString,
} from "@/shared/components/htmlSanitizer"
import {
  createMarkdownRenderCacheKey,
  getCachedMarkdownRenderCacheHtml,
  getOrCreateMarkdownRenderCacheHtml,
  isSameMarkdownCacheBubbleSlot,
  setMarkdownRenderCacheHtml,
} from "@/shared/components/markdownRenderCache"
import { renderStaticMarkdownHtml } from "@/shared/components/markdownStaticRenderer"
import { renderMarkdownHtmlInWorker } from "@/shared/runtime/markdownRenderWorkerClient"
import { performanceMonitor } from "@/shared/performance/performanceMonitor"

export type RichTextFormat = "plain_text" | "markdown" | "json" | "html" | "diff"
export type LocalImageUrlResolver = (localPath: string) => string
export type LocalFileLinkClickHandler = (filePath: string, rawHref: string) => void

type RichMessageContentProps = {
  text: string
  format: RichTextFormat
  inverted?: boolean
  markdownCacheKey?: string | null
  markdownCacheScopeId?: string | null
  plainTextVariant?: "block" | "inline"
  resolveLocalImageUrl?: LocalImageUrlResolver
  onLocalFileLinkClick?: LocalFileLinkClickHandler
}

const BROWSER_URL_PROTOCOLS = new Set(["http:", "https:", "mailto:"])

function markdownLengthBucket(text: string): string {
  if (text.length < 1_024) return "<1k"
  if (text.length < 10_240) return "1k-10k"
  if (text.length < 102_400) return "10k-100k"
  return ">=100k"
}

/**
 * 通用按 `text_format` 渲染消息正文（支持 html / markdown / plain_text / json / diff）：
 *
 * - `format="html"` 经过白名单安全净化后渲染为 .html-document 富文本，防止不可信 HTML XSS。
 * - `format="markdown"` 统一经由 Worker/静态 marked 管线与场景 Tab 作用域缓存直接挂载 HTML，无主线程 DOMParser 二次净化。
 * - `format="plain_text"` 支持 `block`（独立浅底块）与 `inline`（无外框，贴合气泡配色）。
 */
export const RichMessageContent = memo(function RichMessageContent({
  text,
  format,
  inverted = false,
  markdownCacheKey = null,
  markdownCacheScopeId = null,
  plainTextVariant = "block",
  resolveLocalImageUrl,
  onLocalFileLinkClick,
}: RichMessageContentProps) {
  if (format === "html") {
    const htmlClassName = inverted
      ? "prose-stream prose prose-invert max-w-none text-sm leading-6 text-white prose-p:my-2 prose-ul:my-2 prose-li:my-1 prose-strong:text-white prose-code:text-slate-100 prose-a:text-white hover:prose-a:text-white"
      : "html-document"
    return (
      <HtmlDocumentContent
        html={text}
        className={htmlClassName}
        resolveLocalImageUrl={resolveLocalImageUrl}
        onLocalFileLinkClick={onLocalFileLinkClick}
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
  return (
    <WorkerMarkdownContent
      text={text}
      inverted={inverted}
      markdownCacheKey={markdownCacheKey}
      markdownCacheScopeId={markdownCacheScopeId}
      className={markdownClassName}
      resolveLocalImageUrl={resolveLocalImageUrl}
      onLocalFileLinkClick={onLocalFileLinkClick}
    />
  )
})

const MarkdownHtmlContent = memo(function MarkdownHtmlContent({
  html,
  className,
  resolveLocalImageUrl,
  onLocalFileLinkClick,
}: {
  html: string
  className: string
  resolveLocalImageUrl?: LocalImageUrlResolver
  onLocalFileLinkClick?: LocalFileLinkClickHandler
}) {
  const transformedHtml = useMemo(
    () => transformHtmlDocumentImages(html, resolveLocalImageUrl),
    [html, resolveLocalImageUrl],
  )
  return (
    <div
      className={className}
      onClick={(event) => handleHtmlDocumentLinkClick(event, onLocalFileLinkClick)}
      dangerouslySetInnerHTML={{ __html: transformedHtml }}
    />
  )
})

function WorkerMarkdownContent({
  text,
  inverted,
  markdownCacheKey,
  markdownCacheScopeId,
  className,
  resolveLocalImageUrl,
  onLocalFileLinkClick,
}: {
  text: string
  inverted: boolean
  markdownCacheKey?: string | null
  markdownCacheScopeId?: string | null
  className: string
  resolveLocalImageUrl?: LocalImageUrlResolver
  onLocalFileLinkClick?: LocalFileLinkClickHandler
}) {
  const resolvedCacheKey = useMemo(
    () =>
      markdownCacheKey
      || createMarkdownRenderCacheKey({
        ownerId: markdownCacheScopeId || "inline",
        slot: "content",
        text,
        inverted,
      }),
    [inverted, markdownCacheKey, markdownCacheScopeId, text],
  )
  const [workerResult, setWorkerResult] = useState<{ cacheKey: string; scopeId: string | null; html: string } | null>(
    null,
  )
  const cachedHtml = getCachedMarkdownRenderCacheHtml(resolvedCacheKey, markdownCacheScopeId)
  const workerUnavailable = typeof Worker === "undefined" || typeof window === "undefined"
  const synchronousFallbackHtml =
    cachedHtml === null && workerUnavailable
      ? getOrCreateMarkdownRenderCacheHtml(
          resolvedCacheKey,
          () => renderStaticMarkdownHtml(text),
          markdownCacheScopeId,
        )
      : null

  useEffect(() => {
    if (getCachedMarkdownRenderCacheHtml(resolvedCacheKey, markdownCacheScopeId) !== null) return
    if (typeof Worker === "undefined" || typeof window === "undefined") return
    let cancelled = false
    const startedAt = performance.now()
    void renderMarkdownHtmlInWorker(text)
      .then((html) => {
        setMarkdownRenderCacheHtml(resolvedCacheKey, html, markdownCacheScopeId)
        performanceMonitor.observe("span", "markdown.render_worker", performance.now() - startedAt, {
          text_length_bucket: markdownLengthBucket(text),
        })
        if (!cancelled) {
          setWorkerResult({
            cacheKey: resolvedCacheKey,
            scopeId: markdownCacheScopeId ?? null,
            html,
          })
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return
        console.warn("[rich-text] Markdown Worker rendering failed; falling back to the main thread", error)
        try {
          const html = getOrCreateMarkdownRenderCacheHtml(
            resolvedCacheKey,
            () =>
              performanceMonitor.measureSync(
                "markdown.render_static_fallback",
                {
                  text_length_bucket: markdownLengthBucket(text),
                },
                () => renderStaticMarkdownHtml(text),
              ),
            markdownCacheScopeId,
          )
          setWorkerResult({
            cacheKey: resolvedCacheKey,
            scopeId: markdownCacheScopeId ?? null,
            html,
          })
        } catch (fallbackError) {
          console.warn("[rich-text] Markdown fallback rendering failed; keeping plain text visible", fallbackError)
        }
      })
    return () => {
      cancelled = true
    }
  }, [markdownCacheScopeId, resolvedCacheKey, text])

  const retainedWorkerHtml =
    workerResult &&
    workerResult.scopeId === (markdownCacheScopeId ?? null) &&
    (workerResult.cacheKey === resolvedCacheKey ||
      isSameMarkdownCacheBubbleSlot(workerResult.cacheKey, resolvedCacheKey))
      ? workerResult.html
      : null

  const html = cachedHtml ?? synchronousFallbackHtml ?? retainedWorkerHtml
  if (html !== null) {
    return (
      <MarkdownHtmlContent
        html={html}
        className={className}
        resolveLocalImageUrl={resolveLocalImageUrl}
        onLocalFileLinkClick={onLocalFileLinkClick}
      />
    )
  }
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
  onLocalFileLinkClick,
}: {
  html: string
  className?: string
  resolveLocalImageUrl?: LocalImageUrlResolver
  onLocalFileLinkClick?: LocalFileLinkClickHandler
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
        onClick={(event) => handleHtmlDocumentLinkClick(event, onLocalFileLinkClick)}
        dangerouslySetInnerHTML={{ __html: ssrFallbackHtml }}
      />
    )
  }

  return (
    <div
      ref={containerRef}
      className={className}
      onClick={(event) => handleHtmlDocumentLinkClick(event, onLocalFileLinkClick)}
    />
  )
})

function handleHtmlDocumentLinkClick(
  event: MouseEvent<HTMLDivElement>,
  onLocalFileLinkClick?: LocalFileLinkClickHandler,
) {
  const target = event.target
  if (!(target instanceof Element)) return
  const anchor = target.closest("a[href]")
  if (!(anchor instanceof HTMLAnchorElement) || !event.currentTarget.contains(anchor)) return

  const rawHref = anchor.getAttribute("href")
  if (!rawHref || !rawHref.trim()) {
    event.preventDefault()
    event.stopPropagation()
    return
  }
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
    if (onLocalFileLinkClick) {
      onLocalFileLinkClick(localFilePath, rawHref)
      return
    }
    openLocalPath(localFilePath)
    return
  }

  if (!rawHref.trim().startsWith("#")) {
    event.preventDefault()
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
      let clean = trimmed.replace(/^file:\/{2,3}/i, "").replace(/#.*$/, "")
      clean = decodeURIComponent(clean)
      return clean.replace(/\//g, "\\")
    }
  }

  const withoutHash = trimmed.replace(/#.*$/, "")
  if (/^[a-zA-Z]:[/\\]/.test(withoutHash)) {
    return withoutHash.replace(/\//g, "\\")
  }

  if (withoutHash.startsWith("/") && !withoutHash.startsWith("//")) {
    return withoutHash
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
