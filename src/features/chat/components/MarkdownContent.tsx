import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"

import type { TextFormat } from "@/features/chat/model/agentEvents"

export function MarkdownContent({ text, format }: { text: string; format: TextFormat }) {
  if (format === "json") {
    return <pre className="overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-950/70 p-3 text-xs text-slate-200">{text}</pre>
  }

  if (format === "plain_text" || format === "diff") {
    return <pre className="overflow-auto whitespace-pre-wrap rounded-2xl bg-slate-950/50 p-3 text-sm leading-6 text-slate-200">{text}</pre>
  }

  return (
    <div className="prose-stream prose prose-invert max-w-none text-sm leading-6 text-slate-200 prose-p:my-2 prose-ul:my-2 prose-li:my-1">
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml>
        {text}
      </ReactMarkdown>
    </div>
  )
}
