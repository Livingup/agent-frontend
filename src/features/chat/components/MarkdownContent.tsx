import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import type { TextFormat } from "@/features/chat/model/agentEvents"

/**
 * 渲染一个消息内容块。
 *
 * - `format="markdown"` 下使用 react-markdown + remark-gfm。
 * - `format="json"` / `"plain_text"` / `"diff"` 使用 <pre> 代码块。
 *
 * `inverted=true` 表示消息渲染在深色背景上（如品牌靖蓝用户气泡），
 * 样式翻转为浅色文字 + 白色 strong/code，避免深底深字不可读。
 * `prose-invert` 是 Tailwind Typography 内置的反色变体，会为标题、链接、
 * 代码、引用等提供一致的浅色调色。
 */
export function MarkdownContent({ text, format, inverted = false }: { text: string; format: TextFormat; inverted?: boolean }) {
  if (format === "html") {
    return <div className="html-document" dangerouslySetInnerHTML={{ __html: text }} />
  }

  if (format === "json") {
    const className = inverted
      ? "overflow-auto whitespace-pre-wrap rounded-lg bg-indigo-900/40 p-3 text-xs text-indigo-50"
      : "overflow-auto whitespace-pre-wrap rounded-lg bg-stone-900 p-3 text-xs text-stone-100"
    return <pre className={className}>{text}</pre>
  }

  if (format === "plain_text" || format === "diff") {
    const className = inverted
      ? "overflow-auto whitespace-pre-wrap rounded-lg bg-indigo-900/30 p-3 text-sm leading-6 text-indigo-50"
      : "overflow-auto whitespace-pre-wrap rounded-lg bg-stone-100 p-3 text-sm leading-6 text-stone-800"
    return <pre className={className}>{text}</pre>
  }

  const proseClassName = inverted
    ? "prose-stream prose prose-invert max-w-none text-sm leading-6 text-indigo-50 prose-p:my-2 prose-ul:my-2 prose-li:my-1 prose-strong:text-white prose-code:text-indigo-100 prose-a:text-indigo-200 hover:prose-a:text-white"
    : "prose-stream prose max-w-none text-sm leading-6 text-stone-800 prose-p:my-2 prose-ul:my-2 prose-li:my-1 prose-strong:text-stone-950"
  return (
    <div className={proseClassName}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml>
        {text}
      </ReactMarkdown>
    </div>
  )
}
