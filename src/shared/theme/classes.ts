import { clsx, type ClassValue } from "clsx"

export function cn(...values: ClassValue[]) {
  return clsx(...values)
}

export const themeClassNames = {
  page: "bg-app-bg text-app-primary",
  shell: {
    root: "bg-app-bg text-app-primary",
    header: "border-b border-app-border/80 bg-app-shell text-app-secondary shadow-[0_1px_0_rgba(255,255,255,0.75)]",
    rail: "border-app-border/80 bg-app-rail",
    subnav: "border-b border-app-border/80 bg-app-bg",
    footer: "border-app-border/80 bg-app-shell text-app-muted",
  },
  surface: {
    card: "rounded-2xl border border-app-border/80 bg-app-surface/88 text-app-primary shadow-card backdrop-blur",
    panel: "rounded-3xl border border-app-border/80 bg-app-surface/88 text-app-primary shadow-card",
    subtle: "rounded-xl border border-app-border/70 bg-app-surface-muted/80 text-app-secondary",
    drawer: "border-app-border/80 bg-app-shell text-app-primary shadow-2xl shadow-slate-900/16",
  },
  button: {
    primary: "inline-flex items-center justify-center rounded-lg bg-app-accent px-3 py-1.5 text-sm font-medium text-white shadow-[0_10px_22px_rgba(38,58,99,0.18)] transition hover:bg-app-accent-hover disabled:cursor-not-allowed disabled:bg-slate-300 disabled:text-white disabled:shadow-none",
    secondary: "inline-flex items-center justify-center rounded-lg border border-app-border bg-app-surface/90 px-3 py-1.5 text-sm font-medium text-app-secondary shadow-sm transition hover:border-app-border-strong hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-50",
    ghost: "inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-sm font-medium text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-50",
    icon: "inline-flex items-center justify-center rounded-md text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary disabled:cursor-not-allowed disabled:opacity-50",
    danger: "inline-flex items-center justify-center rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-sm font-medium text-red-700 transition hover:border-red-300 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-50",
  },
  form: {
    input: "rounded-lg border border-app-border bg-app-surface/90 text-app-primary outline-none transition placeholder:text-app-subtle focus:border-app-accent-muted focus:ring-2 focus:ring-app-accent-muted/10 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-app-subtle",
    textarea: "rounded-lg border border-app-border bg-app-surface/90 text-app-primary outline-none transition placeholder:text-app-subtle focus:border-app-accent-muted focus:ring-2 focus:ring-app-accent-muted/10 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-app-subtle",
    popup: "rounded-lg border border-app-border bg-app-surface p-1 shadow-xl shadow-slate-900/12",
    option: "rounded px-3 py-2.5 text-left text-sm text-app-secondary transition hover:bg-app-surface-hover hover:text-app-primary",
    optionActive: "bg-app-selected text-app-primary",
  },
  code: {
    block: "rounded-lg border border-app-border bg-app-surface-muted p-3 font-mono text-xs leading-relaxed text-app-secondary",
    darkBlock: "rounded-lg bg-slate-950 p-3 font-mono text-xs leading-relaxed text-slate-100",
  },
}
