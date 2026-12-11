import { marked, type Tokens } from "marked"

/**
 * Pure Markdown-to-HTML rendering shared by the main thread and the dedicated Worker.
 * No ReactDOM, micromark or DOM API is allowed in this module or its dependency graph.
 * Raw HTML is discarded and dangerous link/image protocols are removed before HTML injection.
 * Safe link attributes are stamped here directly so Markdown bubbles avoid main-thread DOMParser passes.
 */
const safeLinkProtocol = /^(https?|ircs?|mailto|xmpp|file)$/i
const safeImageProtocol = /^(https?|ircs?|mailto|xmpp)$/i
const BROWSER_LINK_PROTOCOL_RE = /^(https?|mailto):/i

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

function resolveStaticLocalFilePath(href: string): string | null {
  const trimmed = href.trim()
  if (!trimmed || trimmed.startsWith("#")) return null
  if (/^(https?|mailto|data|blob|javascript):/i.test(trimmed)) return null
  if (/^file:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed)
      let pathname = decodeURIComponent(url.pathname)
      if (/^\/[a-zA-Z]:[/|\\]/.test(pathname)) {
        pathname = pathname.slice(1)
      }
      return pathname.replace(/\//g, "\\")
    } catch {
      const clean = decodeURIComponent(trimmed.replace(/^file:\/{2,3}/i, ""))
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

marked.use({
  gfm: true,
  renderer: {
    html: () => "",
    link({ href, title, tokens }: Tokens.Link) {
      const innerHtml = this.parser.parseInline(tokens)
      const safeHref = href || ""
      const attrs = [`href="${escapeHtmlAttr(safeHref)}"`]
      if (BROWSER_LINK_PROTOCOL_RE.test(safeHref)) {
        attrs.push('target="_blank"', 'rel="noopener noreferrer"')
        if (title) {
          attrs.push(`title="${escapeHtmlAttr(title)}"`)
        }
      } else {
        const localPath = safeHref ? resolveStaticLocalFilePath(safeHref) : null
        const resolvedTitle = title || (localPath ? `本地路径: ${localPath}` : null)
        if (resolvedTitle) {
          attrs.push(`title="${escapeHtmlAttr(resolvedTitle)}"`)
        }
      }
      return `<a ${attrs.join(" ")}>${innerHtml}</a>`
    },
  },
  walkTokens(token) {
    if (token.type === "link" || token.type === "image") {
      token.href = safeMarkdownUrl(token.href, token.type)
    }
  },
})

export function renderStaticMarkdownHtml(text: string): string {
  return marked.parse(text, { async: false })
}

/** Matches react-markdown's URL policy for images, while allowing `file:` and Windows drive paths on links for host interception. */
function safeMarkdownUrl(value: string, tokenType: "link" | "image"): string {
  const policyValue = value.replace(/&colon;|&#0*58;|&#x0*3a;/gi, ":")
  const colon = policyValue.indexOf(":")
  const questionMark = policyValue.indexOf("?")
  const numberSign = policyValue.indexOf("#")
  const slash = policyValue.indexOf("/")
  if (
    colon === -1
    || (slash !== -1 && colon > slash)
    || (questionMark !== -1 && colon > questionMark)
    || (numberSign !== -1 && colon > numberSign)
  ) {
    return value
  }
  const scheme = policyValue.slice(0, colon)
  if (tokenType === "link") {
    if (safeLinkProtocol.test(scheme) || /^[a-z]$/i.test(scheme)) {
      return value
    }
    return ""
  }
  return safeImageProtocol.test(scheme) ? value : ""
}
