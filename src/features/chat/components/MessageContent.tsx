import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import type { TextFormat } from "@/features/chat/model/agentEvents"

type MessageContentProps = {
  text: string
  format: TextFormat
  inverted?: boolean
}

/**
 * 按 Runtime text_format 渲染聊天消息内容。
 *
 * - `format="html"` 直接渲染 message_user 等 Runtime 已声明为 HTML fragment 的内容，不经过 Markdown 解析。
 * - `format="markdown"` 使用 react-markdown + remark-gfm。
 * - `format="json"` 使用 <pre> 代码块；用户侧 `plain_text` / `diff` 直接显示原文本，不再套内层代码块。
 *
 * `inverted=true` 表示消息渲染在深色背景上（如品牌靖蓝用户气泡），
 * 样式翻转为浅色文字 + 白色 strong/code，避免深底深字不可读。
 */
export function MessageContent({ text, format, inverted = false }: MessageContentProps) {
  if (format === "html") {
    return <HtmlMessageContent html={text} />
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

  const proseClassName = inverted
    ? "prose-stream prose prose-invert max-w-none text-sm leading-6 text-white prose-p:my-2 prose-ul:my-2 prose-li:my-1 prose-strong:text-white prose-code:text-slate-100 prose-a:text-white hover:prose-a:text-white"
    : "prose-stream prose max-w-none text-sm leading-6 text-app-primary prose-p:my-2 prose-ul:my-2 prose-li:my-1 prose-strong:text-app-primary prose-headings:text-app-primary prose-a:text-app-accent hover:prose-a:text-app-accent-hover"
  return (
    <div className={proseClassName}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml>
        {text}
      </ReactMarkdown>
    </div>
  )
}

/**
 * HTML 消息内容渲染器。React 会把普通字符串子节点作为文本转义，
 * 因此 HTML fragment 必须通过 dangerouslySetInnerHTML 注入为真实 DOM。
 */
function HtmlMessageContent({ html }: { html: string }) {
  return <div className="html-document" dangerouslySetInnerHTML={{ __html: html }} />
}
