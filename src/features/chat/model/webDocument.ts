import { sanitizeHtmlFragmentString } from "@/shared/components/htmlSanitizer"
import { renderStaticMarkdownHtml } from "@/shared/components/markdownStaticRenderer"

const LEGACY_PRE_WRAP_PARAGRAPH_RE = /<p\s+style=(["'])white-space:\s*pre-wrap;?\1[^>]*>([\s\S]*?)<\/p>/gi
const TRAILING_SUP_RE = /(<sup\b[^>]*>[\s\S]*?<\/sup>)\s*$/i
const LEGACY_META_DIV_RE = /<div\s+style=(["'])font-size:\s*12px;\s*color:\s*#64748b;\s*margin-top:\s*4px;?\1[^>]*>/gi
const LEGACY_ERROR_P_RE = /<p\s+style=(["'])color:\s*#ef4444;?\1[^>]*>/gi
const LEGACY_GALLERY_DIV_RE = /<div\s+style=(["'])display:\s*flex;\s*flex-wrap:\s*wrap;\s*gap:\s*12px;\s*margin-top:\s*8px;?\1[^>]*>/gi
const LEGACY_FIGURE_RE = /<figure\s+style=(["'])margin:\s*8px 0;\s*display:\s*inline-block;\s*max-width:\s*100%;?\1[^>]*>/gi
const LEGACY_FIGCAPTION_RE = /<figcaption\s+style=(["'])font-size:\s*12px;\s*color:\s*#64748b;\s*margin-top:\s*4px;?\1[^>]*>/gi
const LEGACY_IMG_STYLE_RE = /(<img\b[^>]*?)\s+style=(["'])[^"']*\2([^>]*>)/gi

const VOID_HTML_TAGS = new Set(["br", "hr", "img", "col", "input", "meta", "link"])
const BLOCK_CONTAINER_TAGS = new Set([
  "article",
  "aside",
  "div",
  "figcaption",
  "figure",
  "footer",
  "header",
  "main",
  "nav",
  "section",
])

type HtmlAstNode =
  | { kind: "text"; text: string }
  | { kind: "element"; tag: string; attrs: Record<string, string>; children: HtmlAstNode[] }

/**
 * 规范化网络工具返回的 HTML 文档：
 * - 新版后端产出的语义化 HTML（无 `white-space: pre-wrap` / 内联 `style`）直接原样透传；
 * - 历史持久化气泡中的 `<p style="white-space: pre-wrap;">` 与旧版内联样式自动升级为渲染后的 Markdown HTML 与 `.web-doc-*` 语义类。
 */
export function normalizeWebDocumentHtml(rawHtml: string): string {
  if (!rawHtml || (!rawHtml.includes("white-space: pre-wrap") && !rawHtml.includes("style="))) {
    return rawHtml
  }

  let normalized = rawHtml
    .replace(LEGACY_META_DIV_RE, '<div class="web-doc-meta">')
    .replace(LEGACY_ERROR_P_RE, '<p class="web-doc-error">')
    .replace(LEGACY_GALLERY_DIV_RE, '<div class="web-doc-gallery">')
    .replace(LEGACY_FIGURE_RE, '<figure class="web-doc-figure">')
    .replace(LEGACY_FIGCAPTION_RE, '<figcaption class="web-doc-caption">')
    .replace(LEGACY_IMG_STYLE_RE, (_match, before: string, _quote: string, after: string) => {
      if (/\bclass=/.test(before) || /\bclass=/.test(after)) {
        return `${before}${after}`
      }
      return `${before} class="web-doc-image"${after}`
    })

  normalized = normalized.replace(LEGACY_PRE_WRAP_PARAGRAPH_RE, (_match, _quote: string, innerHtml: string) => {
    let bodyHtml = innerHtml
    let trailingSup = ""
    const supMatch = TRAILING_SUP_RE.exec(bodyHtml)
    if (supMatch) {
      trailingSup = supMatch[1]
      bodyHtml = bodyHtml.slice(0, supMatch.index)
    }
    const markdownSource = decodeHtmlEntities(bodyHtml).trim()
    if (!markdownSource && !trailingSup) {
      return ""
    }
    let rendered = markdownSource ? shiftHtmlHeadings(renderStaticMarkdownHtml(markdownSource).trim(), 2) : ""
    if (trailingSup) {
      if (rendered.endsWith("</p>")) {
        rendered = `${rendered.slice(0, -4)}${trailingSup}</p>`
      } else if (rendered) {
        rendered = `${rendered}\n<p class="web-doc-refs">${trailingSup}</p>`
      } else {
        rendered = `<p class="web-doc-refs">${trailingSup}</p>`
      }
    }
    return `<div class="web-doc-markdown">${rendered}</div>`
  })

  return normalized
}

/**
 * 从网络工具 HTML 结果提取完整可读的 Markdown 文本供气泡复制按钮使用。
 * 会先兼容升级历史持久化气泡中的未渲染 Markdown 段落，再把整份结构化结果转为 Markdown。
 */
export function extractWebDocumentCopyText(htmlContent: string): string {
  if (!htmlContent || !htmlContent.trim()) return ""
  const normalized = normalizeWebDocumentHtml(htmlContent)
  const sanitized = sanitizeHtmlFragmentString(normalized)
  const rootChildren = parseHtmlFragmentToAst(sanitized)
  const markdown = serializeBlocksToMarkdown(rootChildren, 0)
  return markdown.replace(/\n{3,}/g, "\n\n").trim()
}

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(?:#(\d+)|#x([0-9a-fA-F]+)|(lt|gt|quot|apos|nbsp|amp));/gi, (match, dec, hex, named) => {
    if (dec !== undefined) {
      const code = Number.parseInt(dec, 10)
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)) {
        return String.fromCodePoint(code)
      }
      return match
    }
    if (hex !== undefined) {
      const code = Number.parseInt(hex, 16)
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff && (code < 0xd800 || code > 0xdfff)) {
        return String.fromCodePoint(code)
      }
      return match
    }
    switch (named.toLowerCase()) {
      case "lt":
        return "<"
      case "gt":
        return ">"
      case "quot":
        return '"'
      case "apos":
        return "'"
      case "nbsp":
        return " "
      case "amp":
        return "&"
      default:
        return match
    }
  })
}

function shiftHtmlHeadings(html: string, offset: number): string {
  if (!html || offset === 0) return html
  return html.replace(/<(\/?)h([1-6])(\b[^>]*)>/gi, (_match, slash: string, levelText: string, attrs: string) => {
    const nextLevel = Math.min(6, Math.max(1, Number(levelText) + offset))
    return `<${slash}h${nextLevel}${attrs}>`
  })
}

function parseAttributes(rawAttrs: string): Record<string, string> {
  const attrs: Record<string, string> = {}
  const attrRe = /([a-zA-Z0-9:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g
  let match: RegExpExecArray | null
  while ((match = attrRe.exec(rawAttrs)) !== null) {
    const name = match[1].toLowerCase()
    const val = match[2] ?? match[3] ?? match[4] ?? ""
    attrs[name] = decodeHtmlEntities(val)
  }
  return attrs
}

function parseHtmlFragmentToAst(html: string): HtmlAstNode[] {
  const root: HtmlAstNode[] = []
  const stack: Array<{ tag: string; attrs: Record<string, string>; children: HtmlAstNode[] }> = []
  const tagRe = /<(\/?)([a-zA-Z0-9:-]+)((?:\s+[^<>]*)?)\s*(\/?)>/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  const currentChildren = () => (stack.length > 0 ? stack[stack.length - 1].children : root)

  while ((match = tagRe.exec(html)) !== null) {
    if (match.index > lastIndex) {
      const rawText = html.slice(lastIndex, match.index)
      if (rawText) {
        currentChildren().push({ kind: "text", text: decodeHtmlEntities(rawText) })
      }
    }
    lastIndex = tagRe.lastIndex

    const isClosing = match[1] === "/"
    const tag = match[2].toLowerCase()
    const rawAttrs = match[3] ?? ""
    const isSelfClosing = match[4] === "/" || VOID_HTML_TAGS.has(tag)

    if (isClosing) {
      for (let i = stack.length - 1; i >= 0; i -= 1) {
        if (stack[i].tag === tag) {
          stack.length = i
          break
        }
      }
      continue
    }

    const element: { kind: "element"; tag: string; attrs: Record<string, string>; children: HtmlAstNode[] } = {
      kind: "element",
      tag,
      attrs: parseAttributes(rawAttrs),
      children: [],
    }
    currentChildren().push(element)
    if (!isSelfClosing) {
      stack.push(element)
    }
  }

  if (lastIndex < html.length) {
    const tail = html.slice(lastIndex)
    if (tail) {
      currentChildren().push({ kind: "text", text: decodeHtmlEntities(tail) })
    }
  }

  return root
}

function serializeBlocksToMarkdown(nodes: HtmlAstNode[], listDepth: number): string {
  const blocks: string[] = []
  let inlineBuffer: HtmlAstNode[] = []

  const flushInline = () => {
    if (inlineBuffer.length === 0) return
    const text = normalizeInlineText(serializeInlineNodes(inlineBuffer))
    inlineBuffer = []
    if (text) {
      blocks.push(text)
    }
  }

  for (const node of nodes) {
    if (node.kind === "text") {
      if (node.text.trim().length > 0 || inlineBuffer.length > 0) {
        inlineBuffer.push(node)
      }
      continue
    }

    const { tag } = node
    if (tag === "h1" || tag === "h2" || tag === "h3" || tag === "h4" || tag === "h5" || tag === "h6") {
      flushInline()
      const level = Number(tag[1])
      const title = normalizeInlineText(serializeInlineNodes(node.children))
      if (title) {
        blocks.push(`${"#".repeat(level)} ${title}`)
      }
      continue
    }

    if (tag === "p") {
      flushInline()
      const para = normalizeInlineText(serializeInlineNodes(node.children))
      if (para) {
        blocks.push(para)
      }
      continue
    }

    if (tag === "hr") {
      flushInline()
      blocks.push("---")
      continue
    }

    if (tag === "pre") {
      flushInline()
      const codeNode = node.children.find((child) => child.kind === "element" && child.tag === "code")
      const rawCode = codeNode && codeNode.kind === "element"
        ? collectRawText(codeNode.children)
        : collectRawText(node.children)
      const classAttr = codeNode && codeNode.kind === "element" ? (codeNode.attrs.class ?? "") : ""
      const langMatch = /(?:^|\s)language-([A-Za-z0-9_+-]+)/.exec(classAttr)
      const lang = langMatch ? langMatch[1] : ""
      const fence = rawCode.includes("```") ? "````" : "```"
      blocks.push(`${fence}${lang}\n${rawCode.replace(/\n+$/, "")}\n${fence}`)
      continue
    }

    if (tag === "blockquote") {
      flushInline()
      const inner = serializeBlocksToMarkdown(node.children, listDepth).trim()
      if (inner) {
        const quoted = inner
          .split("\n")
          .map((line) => (line.length > 0 ? `> ${line}` : ">"))
          .join("\n")
        blocks.push(quoted)
      }
      continue
    }

    if (tag === "ul" || tag === "ol") {
      flushInline()
      const listText = serializeListToMarkdown(node, listDepth)
      if (listText) {
        blocks.push(listText)
      }
      continue
    }

    if (tag === "table") {
      flushInline()
      const tableText = serializeTableToMarkdown(node)
      if (tableText) {
        blocks.push(tableText)
      }
      continue
    }

    if (tag === "dl") {
      flushInline()
      const dlText = serializeDefinitionListToMarkdown(node)
      if (dlText) {
        blocks.push(dlText)
      }
      continue
    }

    if (BLOCK_CONTAINER_TAGS.has(tag)) {
      flushInline()
      const inner = serializeBlocksToMarkdown(node.children, listDepth)
      if (inner) {
        blocks.push(inner)
      }
      continue
    }

    inlineBuffer.push(node)
  }

  flushInline()
  return blocks.join("\n\n")
}

function serializeListToMarkdown(listNode: Extract<HtmlAstNode, { kind: "element" }>, depth: number): string {
  const ordered = listNode.tag === "ol"
  const startParsed = ordered ? Number.parseInt(listNode.attrs.start ?? "1", 10) : 1
  let index = Number.isFinite(startParsed) && startParsed > 0 ? startParsed : 1
  const lines: string[] = []
  const indent = "  ".repeat(depth)

  for (const child of listNode.children) {
    if (child.kind !== "element" || child.tag !== "li") continue
    const prefix = ordered ? `${index}. ` : "- "
    index += 1

    const inlineParts: HtmlAstNode[] = []
    const nestedBlocks: string[] = []
    for (const liChild of child.children) {
      if (liChild.kind === "element" && (liChild.tag === "ul" || liChild.tag === "ol")) {
        const nested = serializeListToMarkdown(liChild, depth + 1)
        if (nested) nestedBlocks.push(nested)
      } else if (liChild.kind === "element" && (liChild.tag === "h3" || liChild.tag === "p" || liChild.tag === "div")) {
        const blockText = serializeBlocksToMarkdown([liChild], depth + 1)
        if (blockText) nestedBlocks.push(blockText)
      } else {
        inlineParts.push(liChild)
      }
    }

    const headText = normalizeInlineText(serializeInlineNodes(inlineParts))
    if (headText) {
      lines.push(`${indent}${prefix}${headText}`)
    } else if (nestedBlocks.length > 0) {
      const firstBlock = nestedBlocks.shift() ?? ""
      const firstLine = firstBlock.split("\n").join(`\n${indent}  `)
      lines.push(`${indent}${prefix}${firstLine}`)
    }

    for (const block of nestedBlocks) {
      if (block.startsWith(`${"  ".repeat(depth + 1)}`)) {
        lines.push(block)
      } else {
        lines.push(
          block
            .split("\n")
            .map((line) => (line ? `${indent}  ${line}` : ""))
            .join("\n"),
        )
      }
    }
  }

  return lines.join("\n")
}

function serializeTableToMarkdown(tableNode: Extract<HtmlAstNode, { kind: "element" }>): string {
  const rows: Array<{ cells: Array<{ text: string; align?: string }>; isHeader: boolean }> = []

  const collectRows = (nodes: HtmlAstNode[], inThead: boolean) => {
    for (const node of nodes) {
      if (node.kind !== "element") continue
      if (node.tag === "thead") {
        collectRows(node.children, true)
      } else if (node.tag === "tbody" || node.tag === "tfoot") {
        collectRows(node.children, false)
      } else if (node.tag === "tr") {
        const cells: Array<{ text: string; align?: string }> = []
        let rowIsHeader = inThead
        for (const cell of node.children) {
          if (cell.kind !== "element" || (cell.tag !== "th" && cell.tag !== "td")) continue
          if (cell.tag === "th") rowIsHeader = true
          const text = normalizeInlineText(serializeInlineNodes(cell.children))
            .replace(/\s*\n+\s*/g, " ")
            .replace(/\|/g, "\\|")
          cells.push({ text, align: cell.attrs.align })
        }
        if (cells.length > 0) {
          rows.push({ cells, isHeader: rowIsHeader })
        }
      }
    }
  }

  collectRows(tableNode.children, false)
  if (rows.length === 0) return ""

  const colCount = Math.max(...rows.map((r) => r.cells.length))
  const padRow = (cells: Array<{ text: string }>) => {
    const padded = [...cells.map((c) => c.text)]
    while (padded.length < colCount) padded.push("")
    return `| ${padded.join(" | ")} |`
  }

  const headerRow = rows[0]
  const sepRow = Array.from({ length: colCount }, (_, colIdx) => {
    const align = headerRow.cells[colIdx]?.align
    if (align === "center") return ":---:"
    if (align === "right") return "---:"
    if (align === "left") return ":---"
    return "---"
  })

  const lines = [padRow(headerRow.cells), `| ${sepRow.join(" | ")} |`]
  for (let i = 1; i < rows.length; i += 1) {
    lines.push(padRow(rows[i].cells))
  }
  return lines.join("\n")
}

function serializeDefinitionListToMarkdown(dlNode: Extract<HtmlAstNode, { kind: "element" }>): string {
  const entries: string[] = []
  let currentTerm = ""

  const visit = (nodes: HtmlAstNode[]) => {
    for (const node of nodes) {
      if (node.kind !== "element") continue
      if (node.tag === "div") {
        visit(node.children)
        continue
      }
      if (node.tag === "dt") {
        currentTerm = normalizeInlineText(serializeInlineNodes(node.children))
        continue
      }
      if (node.tag === "dd") {
        const value = serializeBlocksToMarkdown(node.children, 0).trim()
        if (currentTerm && value) {
          entries.push(value.includes("\n") ? `**${currentTerm}**:\n${value}` : `**${currentTerm}**: ${value}`)
        } else if (value) {
          entries.push(value)
        }
        currentTerm = ""
      }
    }
  }

  visit(dlNode.children)
  return entries.join("\n\n")
}

function serializeInlineNodes(nodes: HtmlAstNode[]): string {
  const parts: string[] = []
  for (const node of nodes) {
    if (node.kind === "text") {
      parts.push(node.text.replace(/\s+/g, " "))
      continue
    }
    const { tag, attrs, children } = node
    if (tag === "br") {
      parts.push("\n")
      continue
    }
    if (tag === "img") {
      const src = attrs.src?.trim()
      if (src) {
        const alt = (attrs.alt ?? "").trim()
        parts.push(`![${alt}](${src})`)
      }
      continue
    }
    if (tag === "a") {
      const href = attrs.href?.trim()
      const label = normalizeInlineText(serializeInlineNodes(children))
      if (href) {
        parts.push(label && label !== href ? `[${label}](${href})` : href)
      } else {
        parts.push(label)
      }
      continue
    }
    if (tag === "code") {
      const raw = collectRawText(children).replace(/\s+/g, " ").trim()
      if (raw) {
        parts.push(raw.includes("`") ? `\`\` ${raw} \`\`` : `\`${raw}\``)
      }
      continue
    }
    if (tag === "strong" || tag === "b") {
      const inner = normalizeInlineText(serializeInlineNodes(children))
      if (inner) parts.push(`**${inner}**`)
      continue
    }
    if (tag === "em" || tag === "i") {
      const inner = normalizeInlineText(serializeInlineNodes(children))
      if (inner) parts.push(`*${inner}*`)
      continue
    }
    if (tag === "del" || tag === "s") {
      const inner = normalizeInlineText(serializeInlineNodes(children))
      if (inner) parts.push(`~~${inner}~~`)
      continue
    }
    if (tag === "sup") {
      const inner = normalizeInlineText(serializeInlineNodes(children))
      if (inner) parts.push(` ${inner}`)
      continue
    }
    parts.push(serializeInlineNodes(children))
  }
  return parts.join("")
}

function collectRawText(nodes: HtmlAstNode[]): string {
  return nodes
    .map((node) => (node.kind === "text" ? node.text : node.tag === "br" ? "\n" : collectRawText(node.children)))
    .join("")
}

function normalizeInlineText(text: string): string {
  return text
    .split("\n")
    .map((line) => line.replace(/[ \t]{2,}/g, " ").trim())
    .join("\n")
    .trim()
}
