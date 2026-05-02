import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import type { TextFormat } from "@/features/chat/model/agentEvents"

export function MarkdownContent({ text, format }: { text: string; format: TextFormat }) {
  if (format === "json") {
    return <pre className="overflow-auto whitespace-pre-wrap rounded-lg bg-stone-900 p-3 text-xs text-stone-100">{text}</pre>
  }

  if (format === "plain_text" || format === "diff") {
    return <pre className="overflow-auto whitespace-pre-wrap rounded-lg bg-stone-100 p-3 text-sm leading-6 text-stone-800">{text}</pre>
  }

  return (
    <div className="prose-stream prose max-w-none text-sm leading-6 text-stone-800 prose-p:my-2 prose-ul:my-2 prose-li:my-1 prose-strong:text-stone-950">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml>
        {text}
      </ReactMarkdown>
    </div>
  )
}
