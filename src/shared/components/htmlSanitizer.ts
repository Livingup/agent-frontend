const ALLOWED_HTML_TAGS = new Set([
  "a",
  "abbr",
  "article",
  "aside",
  "b",
  "blockquote",
  "br",
  "caption",
  "cite",
  "code",
  "col",
  "colgroup",
  "data",
  "dd",
  "del",
  "details",
  "div",
  "dl",
  "dt",
  "em",
  "figcaption",
  "figure",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "i",
  "img",
  "ins",
  "kbd",
  "li",
  "main",
  "mark",
  "nav",
  "ol",
  "p",
  "pre",
  "q",
  "s",
  "samp",
  "section",
  "small",
  "span",
  "strong",
  "sub",
  "summary",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "time",
  "tr",
  "u",
  "ul",
  "var",
])

/** 必须连同子树整体移除的高危或非富文本展示标签。 */
const DROP_WITH_CONTENT_TAGS = new Set([
  "applet",
  "base",
  "button",
  "embed",
  "form",
  "frame",
  "frameset",
  "iframe",
  "input",
  "link",
  "math",
  "meta",
  "noembed",
  "noscript",
  "object",
  "option",
  "script",
  "select",
  "style",
  "svg",
  "template",
  "textarea",
  "title",
])

const GLOBAL_SAFE_ATTRS = new Set(["class", "dir", "lang", "title"])
const SAFE_RASTER_DATA_IMAGE_RE = /^data:image\/(?:png|jpeg|jpg|gif|webp);base64,[a-z0-9+/=]+$/i
const SAFE_HTTP_PROTOCOLS = new Set(["http:", "https:", "mailto:"])
const SAFE_REFERRER_POLICIES = new Set([
  "no-referrer",
  "no-referrer-when-downgrade",
  "origin",
  "origin-when-cross-origin",
  "same-origin",
  "strict-origin",
  "strict-origin-when-cross-origin",
  "unsafe-url",
])

function decodeEntitiesForSchemeCheck(raw: string): string {
  return raw
    .replace(/&colon;/gi, ":")
    .replace(/&#0*58;?/gi, ":")
    .replace(/&#x0*3a;?/gi, ":")
    .replace(/[\u0000-\u0020]+/g, "")
}

export function isSafeHtmlHref(rawHref: string | null | undefined): boolean {
  if (!rawHref) return false
  const trimmed = rawHref.trim()
  if (!trimmed) return false
  if (trimmed.startsWith("#")) return true

  const normalized = decodeEntitiesForSchemeCheck(trimmed)
  if (/^(?:javascript|vbscript|data):/i.test(normalized)) {
    return false
  }
  const colonIdx = normalized.indexOf(":")
  const slashIdx = normalized.indexOf("/")
  const queryIdx = normalized.indexOf("?")
  const hashIdx = normalized.indexOf("#")
  const hasSchemeBeforeDelim =
    colonIdx !== -1
    && (slashIdx === -1 || colonIdx < slashIdx)
    && (queryIdx === -1 || colonIdx < queryIdx)
    && (hashIdx === -1 || colonIdx < hashIdx)

  if (!hasSchemeBeforeDelim) {
    return true
  }
  const scheme = normalized.slice(0, colonIdx + 1).toLowerCase()
  if (SAFE_HTTP_PROTOCOLS.has(scheme) || scheme === "file:") {
    return true
  }
  // Windows 盘符绝对路径（如 C:\foo）允许留给主线程本地路径拦截器处理
  return /^[a-z]:/i.test(scheme)
}

export function isSafeHtmlImageSrc(rawSrc: string | null | undefined): boolean {
  if (!rawSrc) return false
  const trimmed = rawSrc.trim()
  if (!trimmed) return false
  const normalized = decodeEntitiesForSchemeCheck(trimmed)
  if (SAFE_RASTER_DATA_IMAGE_RE.test(normalized)) {
    return true
  }
  if (/^(?:javascript|vbscript|data|blob|filesystem):/i.test(normalized)) {
    return false
  }
  if (
    trimmed.startsWith("/")
    || trimmed.startsWith("./")
    || trimmed.startsWith("../")
  ) {
    return true
  }
  try {
    const parsed = new URL(trimmed)
    return parsed.protocol === "http:" || parsed.protocol === "https:"
  } catch {
    return false
  }
}

function sanitizeAllowedAttribute(tag: string, name: string, value: string): string | null {
  const attr = name.toLowerCase()
  if (attr.startsWith("on") || attr === "style" || attr === "srcdoc") {
    return null
  }
  if (GLOBAL_SAFE_ATTRS.has(attr)) {
    return value
  }
  if (tag === "a") {
    if (attr === "href") return isSafeHtmlHref(value) ? value.trim() : null
    if (attr === "target") return value === "_blank" || value === "_self" ? value : null
    if (attr === "rel") return value
  }
  if (tag === "img") {
    if (attr === "src") return isSafeHtmlImageSrc(value) ? value.trim() : null
    if (attr === "alt" || attr === "loading") return value
    if (attr === "referrerpolicy") {
      const normalized = value.trim().toLowerCase()
      return SAFE_REFERRER_POLICIES.has(normalized) ? normalized : null
    }
    if ((attr === "width" || attr === "height") && /^\d{1,5}(?:px|%)?$/i.test(value.trim())) {
      return value.trim()
    }
  }
  if ((tag === "td" || tag === "th") && (attr === "colspan" || attr === "rowspan")) {
    return /^\d{1,3}$/.test(value.trim()) ? value.trim() : null
  }
  if (tag === "th" && attr === "scope" && /^(col|row|colgroup|rowgroup)$/i.test(value.trim())) {
    return value.trim().toLowerCase()
  }
  if ((tag === "td" || tag === "th") && attr === "align" && /^(left|center|right|justify)$/i.test(value.trim())) {
    return value.trim().toLowerCase()
  }
  if (tag === "ol" && (attr === "start" || attr === "type" || attr === "reversed")) {
    return value
  }
  if (tag === "details" && attr === "open") {
    return value
  }
  if (tag === "time" && attr === "datetime") {
    return value
  }
  if ((tag === "blockquote" || tag === "q") && attr === "cite") {
    return isSafeHtmlHref(value) ? value.trim() : null
  }
  return null
}

function sanitizeDomNode(node: Node, targetDoc: Document): Node | null {
  if (node.nodeType === 3) {
    return targetDoc.createTextNode(node.nodeValue ?? "")
  }
  if (node.nodeType !== 1) {
    return null
  }
  const sourceEl = node as Element
  const tag = sourceEl.tagName.toLowerCase()
  if (DROP_WITH_CONTENT_TAGS.has(tag)) {
    return null
  }
  if (!ALLOWED_HTML_TAGS.has(tag)) {
    const frag = targetDoc.createDocumentFragment()
    sourceEl.childNodes.forEach((child) => {
      const cleaned = sanitizeDomNode(child, targetDoc)
      if (cleaned) frag.appendChild(cleaned)
    })
    return frag
  }

  const el = targetDoc.createElement(tag)
  for (const attr of Array.from(sourceEl.attributes)) {
    const safeVal = sanitizeAllowedAttribute(tag, attr.name, attr.value)
    if (safeVal !== null) {
      el.setAttribute(attr.name.toLowerCase(), safeVal)
    }
  }
  if (tag === "a" && el.getAttribute("target") === "_blank") {
    el.setAttribute("rel", "noopener noreferrer")
  }
  sourceEl.childNodes.forEach((child) => {
    const cleaned = sanitizeDomNode(child, targetDoc)
    if (cleaned) el.appendChild(cleaned)
  })
  return el
}

/**
 * 浏览器端防 XSS / mXSS 的 DOM 安全净化渲染：
 * 在惰性 `DOMParser` 中解析后按白名单节点重建并直接 `replaceChildren`，不经 live DOM `innerHTML`。
 */
export function renderSanitizedHtmlIntoElement(container: HTMLElement, rawHtml: string): void {
  if (!rawHtml) {
    container.replaceChildren()
    return
  }
  if (typeof DOMParser === "undefined") {
    container.textContent = rawHtml
    return
  }
  const parser = new DOMParser()
  const parsed = parser.parseFromString(rawHtml, "text/html")
  const ownerDoc = container.ownerDocument ?? document
  const nodes: Node[] = []
  parsed.body.childNodes.forEach((child) => {
    const cleaned = sanitizeDomNode(child, ownerDoc)
    if (cleaned) nodes.push(cleaned)
  })
  container.replaceChildren(...nodes)
}

function escapeAttrValue(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
}

/**
 * Node/SSR 降级净化器（无 DOM 环境与单测使用）；与浏览器 DOM 白名单规则一致。
 */
export function sanitizeHtmlFragmentString(rawHtml: string): string {
  if (!rawHtml) return ""
  let cleaned = rawHtml
  for (const blocked of DROP_WITH_CONTENT_TAGS) {
    const pairRe = new RegExp(`<${blocked}\\b[^>]*>[\\s\\S]*?<\\/${blocked}>`, "gi")
    const selfRe = new RegExp(`<${blocked}\\b[^>]*\\/?>`, "gi")
    cleaned = cleaned.replace(pairRe, "").replace(selfRe, "")
  }
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, "")

  return cleaned.replace(
    /<(\/?)([a-zA-Z0-9:-]+)((?:\s+[^<>]*)?)\s*(\/?)>/g,
    (_full, closingSlash: string, rawTag: string, rawAttrs: string, selfClose: string) => {
      const tag = rawTag.toLowerCase()
      if (!ALLOWED_HTML_TAGS.has(tag)) {
        return ""
      }
      if (closingSlash) {
        return `</${tag}>`
      }
      const keptAttrs: string[] = []
      const attrRe = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
      let match: RegExpExecArray | null
      while ((match = attrRe.exec(rawAttrs)) !== null) {
        const attrName = match[1].toLowerCase()
        const attrVal = match[2] ?? match[3] ?? match[4] ?? ""
        const safeVal = sanitizeAllowedAttribute(tag, attrName, attrVal)
        if (safeVal !== null) {
          keptAttrs.push(`${attrName}="${escapeAttrValue(safeVal)}"`)
        }
      }
      const attrPart = keptAttrs.length > 0 ? ` ${keptAttrs.join(" ")}` : ""
      return `<${tag}${attrPart}${selfClose ? "/" : ""}>`
    },
  )
}
