import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import type { TextFormat } from "@/features/chat/model/agentEvents"

/**
 * 渲染一个消息内容块。
 *
 * - `format="markdown"` 下使用 react-markdown + remark-gfm。
 * - `format="json"` 使用 <pre> 代码块；用户侧 `plain_text` / `diff` 直接显示原文本，不再套内层代码块。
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
      ? "overflow-auto whitespace-pre-wrap rounded-lg bg-[#1d3158]/70 p-3 text-xs text-slate-50"
      : "overflow-auto whitespace-pre-wrap rounded-lg bg-slate-950 p-3 text-xs text-slate-100"
    return <pre className={className}>{text}</pre>
  }

  if (format === "plain_text" || format === "diff") {
    if (inverted) {
      return <div className="max-w-full whitespace-pre-wrap break-words text-sm leading-6 text-slate-50">{text}</div>
    }
    return <pre className="overflow-auto whitespace-pre-wrap rounded-lg bg-slate-100 p-3 text-sm leading-6 text-slate-800">{text}</pre>
  }

  const proseClassName = inverted
    ? "prose-stream prose prose-invert max-w-none text-sm leading-6 text-slate-50 prose-p:my-2 prose-ul:my-2 prose-li:my-1 prose-strong:text-white prose-code:text-slate-100 prose-a:text-slate-100 hover:prose-a:text-white"
    : "prose-stream prose max-w-none text-sm leading-6 text-slate-800 prose-p:my-2 prose-ul:my-2 prose-li:my-1 prose-strong:text-slate-950"
  return (
    <div className={proseClassName}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml>
        {text}
      </ReactMarkdown>
    </div>
  )
}
