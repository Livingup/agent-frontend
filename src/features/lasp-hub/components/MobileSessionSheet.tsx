import { X } from "lucide-react"
import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react"

import { cn } from "@/shared/theme/classes"
import type { ManagedTreeView } from "../hooks/useManagedTreeView"
import { sheetGesture } from "../model/laspHubPresentation"
import { getInstanceActionAvailability, instanceDisplayName, type InstanceAction } from "../model/laspHubRules"
import { ManagedSessionTree } from "./ManagedSessionTree"

type MenuAnchor = { id: string; button: HTMLButtonElement }
type PointerStart = { id: number; x: number; y: number; time: number; element: HTMLElement; moved: boolean }
const actions: [InstanceAction, string][] = [
  ["mention", "@ 此会话"], ["interrupt", "中断"], ["reset", "结束并重置"], ["delete", "删除"],
]

function focus(element: HTMLElement | null) {
  element?.focus({ preventScroll: true })
}

function enabledButtons(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"))
    .filter((button) => button.getClientRects().length > 0)
}

function useSheetMotion({ phase, transition }: ManagedTreeView) {
  const sheet = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const panel = sheet.current!
    const shade = backdrop.current!
    const expanding = phase === "expanding"
    const closing = phase === "closing"
    if (!closing) panel.style.height = expanding || phase === "full" ? "92%" : "50%"
    if (phase === "half" || phase === "full") return
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)")
    const finish = () => transition("finish")
    if (reduce?.matches || !panel.animate) {
      finish()
      return
    }
    const options: KeyframeAnimationOptions = {
      duration: expanding ? 180 : closing ? 160 : 200,
      easing: closing ? "ease-in" : "ease-out",
      fill: "both",
    }
    const slide = [{ transform: "translateY(100%)" }, { transform: "translateY(0)" }]
    const fade = [{ opacity: 0 }, { opacity: 1 }]
    const motion = expanding
      ? panel.animate([{ height: "50%" }, { height: "92%" }], options)
      : panel.animate(closing ? slide.reverse() : slide, options)
    const overlay = expanding ? null : shade.animate(closing ? fade.reverse() : fade, options)
    motion.onfinish = finish
    const fallback = window.setTimeout(finish, Number(options.duration) + 100)
    reduce?.addEventListener?.("change", finish)
    return () => {
      motion.onfinish = null
      motion.cancel()
      overlay?.cancel()
      window.clearTimeout(fallback)
      reduce?.removeEventListener?.("change", finish)
    }
  }, [phase, transition])
  return { sheet, backdrop }
}

export function MobileSessionSheet({ view }: { view: ManagedTreeView }) {
  const { tree, background, phase, close, transition } = view
  const { sheet, backdrop } = useSheetMotion(view)
  const titleId = useId()
  const menuId = useId()
  const closeButton = useRef<HTMLButtonElement>(null)
  const listBox = useRef<HTMLDivElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const [anchor, setAnchor] = useState<MenuAnchor | null>(null)
  const start = useRef<PointerStart | null>(null)
  const tapped = useRef(false)
  const closing = phase === "closing"
  const filtered = tree.instances.find((item) => item.instance_id === tree.filterInstanceId)
  const target = anchor && tree.instances.find((item) => !item.deleted && item.instance_id === anchor.id)
  const allowed = target && getInstanceActionAvailability(tree.clients.find((c) => c.client_id === target.client_id), target)

  const release = useCallback(() => {
    const pointer = start.current
    start.current = null
    if (pointer?.element.hasPointerCapture(pointer.id)) pointer.element.releasePointerCapture(pointer.id)
  }, [])

  useLayoutEffect(() => {
    const content = background.current!
    const panel = sheet.current!
    const wasInert = content.inert
    content.inert = true
    focus(closeButton.current)
    const guard = (event: FocusEvent) => {
      const node = event.target
      if (node instanceof Element && !panel.contains(node) && !node.closest('[aria-modal="true"]')) {
        focus(closeButton.current)
      }
    }
    document.addEventListener("focusin", guard)
    return () => {
      release()
      document.removeEventListener("focusin", guard)
      content.inert = wasInert
    }
  }, [background, sheet, release])

  const dismissMenu = useCallback(() => {
    setAnchor(null)
    focus(anchor?.button.isConnected ? anchor.button : closeButton.current)
  }, [anchor])

  // The menu stays within the visible list, including on short half sheets and viewport resize.
  useLayoutEffect(() => {
    if (!anchor) return
    const popup = menu.current
    const box = listBox.current!
    if (!popup || !target || !anchor.button.isConnected || closing) {
      dismissMenu()
      return
    }
    const place = () => {
      const bounds = box.getBoundingClientRect()
      const row = anchor.button.getBoundingClientRect()
      if (!anchor.button.isConnected || row.bottom <= bounds.top || row.top >= bounds.bottom) {
        setAnchor(null)
        focus(closeButton.current)
        return
      }
      const above = row.top - bounds.top
      const below = bounds.bottom - row.bottom
      const space = Math.max(above, below)
      const compact = space < 182
      popup.style.gridTemplateColumns = compact ? "repeat(2, minmax(0, 1fr))" : "minmax(0, 1fr)"
      popup.style.width = compact ? "min(100%, 268px)" : "min(100%, 168px)"
      popup.style.maxHeight = `${Math.max(0, space - 2)}px`
      popup.style.top = `${above > below ? above - popup.offsetHeight - 2 : row.bottom - bounds.top + 2}px`
    }
    place()
    if (!popup.contains(document.activeElement)) focus(enabledButtons(popup)[0] ?? anchor.button)
    const observer = new ResizeObserver(place)
    observer.observe(box)
    box.addEventListener("scroll", place, true)
    return () => {
      observer.disconnect()
      box.removeEventListener("scroll", place, true)
    }
  }, [anchor, closing, dismissMenu, target, tree.clients, tree.instances, tree.busyInstanceIds])

  useLayoutEffect(() => {
    if (document.activeElement === document.body) focus(closeButton.current)
  })

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation()
      event.preventDefault()
      if (anchor) dismissMenu()
      else close()
      return
    }
    const arrow = menu.current && ["ArrowDown", "ArrowUp", "ArrowRight", "ArrowLeft"].includes(event.key)
    if (event.key !== "Tab" && !arrow) return
    const items = enabledButtons(menu.current ?? sheet.current!)
    event.preventDefault()
    if (!items.length || closing) return
    const index = items.findIndex((item) => item === document.activeElement)
    const backwards = event.shiftKey || event.key === "ArrowUp" || event.key === "ArrowLeft"
    const next = items[(index + (backwards ? -1 : 1) + items.length) % items.length]
    next.focus()
  }

  function begin(event: PointerEvent<HTMLDivElement>) {
    if (anchor || closing || !event.isPrimary || event.button !== 0) return
    const element = event.currentTarget
    tapped.current = false
    start.current = {
      id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, element, moved: false,
    }
    if (element !== backdrop.current) element.setPointerCapture(event.pointerId)
  }

  function end(event: PointerEvent<HTMLDivElement>) {
    const pointer = start.current
    if (!pointer || pointer.id !== event.pointerId) return
    release()
    if (closing || anchor || pointer.element !== event.currentTarget) return
    const dx = event.clientX - pointer.x
    const dy = event.clientY - pointer.y
    if (pointer.element === backdrop.current) {
      tapped.current = !pointer.moved && Math.hypot(dx, dy) <= 8 && event.timeStamp - pointer.time < 500
        && document.elementFromPoint(event.clientX, event.clientY) === pointer.element
      return
    }
    const gesture = sheetGesture(dx, dy, !event.isPrimary)
    if (gesture === "close") close()
    if (gesture === "expand") transition("expand")
  }

  return (
    <div
      className="electron-no-drag absolute inset-0 z-[60] overflow-hidden overscroll-none"
      onKeyDown={onKey}
      onPointerDownCapture={(event) => {
        if (!event.isPrimary || start.current) release()
        if (anchor && !menu.current?.contains(event.target as Node)) event.preventDefault()
      }}
      onClickCapture={(event) => {
        if (closing || (anchor && !menu.current?.contains(event.target as Node))) {
          event.preventDefault()
          event.stopPropagation()
          if (anchor) dismissMenu()
        }
      }}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <div
        ref={backdrop}
        aria-hidden="true"
        className="absolute inset-0 touch-none bg-app-overlay/[0.36]"
        onPointerDown={begin}
        onPointerMove={(event) => {
          const pointer = start.current
          if (pointer && Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) > 8) pointer.moved = true
        }}
        onPointerUp={end}
        onClick={() => { if (tapped.current) close() }}
        onContextMenu={(event) => event.preventDefault()}
      />
      <div
        ref={sheet}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="absolute inset-x-0 bottom-0 box-border flex h-1/2 flex-col overflow-hidden rounded-t-2xl bg-app-surface pb-[env(safe-area-inset-bottom,0px)] pl-[calc(16px+env(safe-area-inset-left,0px))] pr-[calc(16px+env(safe-area-inset-right,0px))] [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:-outline-offset-2 [&_button:focus-visible]:outline-app-accent"
      >
        <div
          className="flex h-6 shrink-0 touch-none select-none items-center justify-center"
          aria-hidden="true"
          onPointerDown={begin}
          onPointerUp={end}
        >
          <div className="h-1 w-10 rounded-full bg-app-border-strong" />
        </div>
        <div className="flex shrink-0 items-center justify-between border-b border-app-border/80">
          <h2 id={titleId} className="text-lg font-semibold text-app-primary">客户端与会话</h2>
          <button
            ref={closeButton}
            type="button"
            aria-label="关闭会话状态"
            className="inline-flex size-11 items-center justify-center rounded-lg text-app-secondary hover:bg-app-surface-hover"
            onClick={() => close()}
          >
            <X size={21} />
          </button>
        </div>
        {tree.filterInstanceId && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-app-border/70 text-sm">
            <span className="min-w-0 truncate">当前仅看：{filtered ? instanceDisplayName(filtered) : tree.filterInstanceId}</span>
            <button type="button" className="h-11 shrink-0 px-1 font-medium text-app-accent" onClick={() => tree.selectFilter(null)}>
              恢复全部
            </button>
          </div>
        )}
        <div ref={listBox} className="relative flex min-h-0 flex-1 flex-col">
          <ManagedSessionTree mobile tree={tree} menuId={menuId} activeId={anchor?.id}
            onMenu={(id, button) => setAnchor({ id, button })} />
          {anchor && target && allowed && (
            <div
              ref={menu}
              id={menuId}
              role="menu"
              aria-label={`${instanceDisplayName(target)} 的会话操作`}
              className="absolute right-0 z-10 grid overflow-y-auto overscroll-contain rounded-lg border border-app-border bg-app-surface shadow-card-soft"
            >
              {actions.map(([action, label]) => (
                <button
                  key={action}
                  type="button"
                  role="menuitem"
                  disabled={!allowed[action] || tree.busyInstanceIds.has(anchor.id)}
                  onClick={() => {
                    if (!allowed[action] || tree.busyInstanceIds.has(anchor.id)) return
                    dismissMenu()
                    tree.act(action, anchor.id)
                  }}
                  className={cn(
                    "min-h-11 whitespace-nowrap px-3 text-left text-sm hover:bg-app-surface-hover disabled:cursor-not-allowed disabled:opacity-40",
                    action === "delete" ? "text-app-danger" : "text-app-primary",
                  )}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
