import { clsx } from "clsx"
import type { ReactNode } from "react"

type BadgeTone = "slate" | "blue" | "green" | "amber" | "red" | "purple"

const toneClasses: Record<BadgeTone, string> = {
  slate: "border-slate-600/40 bg-slate-800/60 text-slate-200",
  blue: "border-blue-500/30 bg-blue-500/12 text-blue-200",
  green: "border-emerald-500/30 bg-emerald-500/12 text-emerald-200",
  amber: "border-amber-500/30 bg-amber-500/12 text-amber-100",
  red: "border-red-500/30 bg-red-500/12 text-red-200",
  purple: "border-purple-500/30 bg-purple-500/12 text-purple-200",
}

export function Badge({ children, tone = "slate" }: { children: ReactNode; tone?: BadgeTone }) {
  return (
    <span className={clsx("inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium", toneClasses[tone])}>
      {children}
    </span>
  )
}
