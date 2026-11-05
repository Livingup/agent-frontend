import { ChevronDown, LogOut, UserCircle } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import type { useRuntimeSession } from "@/shared/runtime/RuntimeAuthGate"

type RuntimeSession = ReturnType<typeof useRuntimeSession>

export function ShellAccountMenu({
  isMobileShell,
  runtimeSession,
}: {
  isMobileShell: boolean
  runtimeSession: RuntimeSession
}) {
  const [accountMenuOpen, setAccountMenuOpen] = useState(false)
  const accountMenuRef = useRef<HTMLDivElement | null>(null)
  const accountLabel = runtimeSession.account?.username?.trim() || "已登录"

  useEffect(() => {
    if (!accountMenuOpen) return
    if (typeof document === "undefined") return
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target
      if (!(target instanceof Node)) return
      if (!accountMenuRef.current?.contains(target)) setAccountMenuOpen(false)
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setAccountMenuOpen(false)
    }
    document.addEventListener("pointerdown", handlePointerDown)
    document.addEventListener("keydown", handleKeyDown)
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown)
      document.removeEventListener("keydown", handleKeyDown)
    }
  }, [accountMenuOpen])

  if (!runtimeSession.authenticated) return null
  return (
    <div ref={accountMenuRef} className="relative">
      <button
        type="button"
        onClick={() => setAccountMenuOpen((open) => !open)}
        title={`当前账号：${accountLabel}`}
        aria-label={`当前账号：${accountLabel}`}
        aria-haspopup="menu"
        aria-expanded={accountMenuOpen}
        className={[
          "inline-flex items-center rounded-md text-[11px] text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary",
          isMobileShell ? "h-8 w-8 justify-center" : "h-7 max-w-40 gap-1 px-2",
        ].join(" ")}
      >
        <UserCircle size={isMobileShell ? 16 : 14} />
        {!isMobileShell ? (
          <>
            <span className="max-w-24 truncate">{accountLabel}</span>
            <ChevronDown size={12} className={accountMenuOpen ? "rotate-180 transition" : "transition"} />
          </>
        ) : null}
      </button>
      {accountMenuOpen && (
        <div
          role="menu"
          className="absolute right-0 top-8 z-50 w-48 rounded-xl border border-app-border/80 bg-app-surface/95 p-1.5 text-xs text-app-secondary shadow-card backdrop-blur"
        >
          <div className="px-2 py-1.5">
            <div className="text-[10px] uppercase tracking-[0.16em] text-app-subtle">当前账号</div>
            <div className="mt-0.5 truncate font-medium text-app-primary" title={accountLabel}>{accountLabel}</div>
          </div>
          <div className="my-1 h-px bg-app-border/70" />
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setAccountMenuOpen(false)
              void runtimeSession.logout()
            }}
            disabled={runtimeSession.logoutPending}
            className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-app-muted transition hover:bg-app-surface-hover hover:text-app-primary disabled:cursor-wait disabled:opacity-50"
          >
            <LogOut size={13} />
            <span>{runtimeSession.logoutPending ? "退出中..." : "退出登录"}</span>
          </button>
        </div>
      )}
    </div>
  )
}
