import { marked } from "marked"

/**
 * Pure Markdown-to-HTML rendering shared by the main thread and the dedicated Worker.
 * No ReactDOM, micromark or DOM API is allowed in this module or its dependency graph.
 * Raw HTML is discarded and dangerous link/image protocols are removed before HTML injection.
 * Safe links and local image URLs are left for HtmlDocumentContent's main-thread adapters.
 */
const safeProtocol = /^(https?|ircs?|mailto|xmpp)$/i

marked.use({
  gfm: true,
  renderer: {
    html: () => "",
  },
  walkTokens(token) {
    if (token.type === "link" || token.type === "image") {
      token.href = safeMarkdownUrl(token.href)
    }
  },
})

export function renderStaticMarkdownHtml(text: string): string {
  return marked.parse(text, { async: false })
}

/** Matches react-markdown's default URL policy without importing its React dependency graph. */
function safeMarkdownUrl(value: string): string {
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
    || safeProtocol.test(policyValue.slice(0, colon))
  ) {
    return value
  }
  return ""
}
