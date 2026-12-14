import { useLayoutEffect, useRef, useSyncExternalStore } from "react"

import { detectRuntimeClientKind } from "@/shared/api/runtimeAccess"
import { isMobileHub } from "../model/laspHubPresentation"

const narrow = "(max-width: 1023px)"
const coarseCompact = "(pointer: coarse) and (max-width: 1024px)"

function sample() {
  if (typeof window === "undefined") return false
  return isMobileHub(
    detectRuntimeClientKind(),
    window.matchMedia?.(narrow).matches ?? window.innerWidth <= 1023,
    window.matchMedia?.(coarseCompact).matches ?? false,
  )
}

function subscribe(onChange: () => void) {
  const lists = window.matchMedia ? [window.matchMedia(narrow), window.matchMedia(coarseCompact)] : []
  for (const media of lists) {
    if (media.addEventListener) media.addEventListener("change", onChange)
    else media.addListener(onChange)
  }
  window.addEventListener("resize", onChange)
  window.addEventListener("orientationchange", onChange)
  return () => {
    for (const media of lists) {
      if (media.removeEventListener) media.removeEventListener("change", onChange)
      else media.removeListener(onChange)
    }
    window.removeEventListener("resize", onChange)
    window.removeEventListener("orientationchange", onChange)
  }
}

export function useLaspHubPresentationMode() {
  const mobile = useSyncExternalStore(subscribe, sample, () => false)
  const root = useRef<HTMLDivElement>(null)

  // The keyboard changes the visible box, not the layout decision. Leave pinch zoom to the UA.
  useLayoutEffect(() => {
    const viewport = window.visualViewport
    const element = root.current
    if (!mobile || !element || !viewport) return
    let frame = 0
    const apply = () => {
      frame = 0
      const normal = viewport.scale === 1 && viewport.height > 0
      const top = normal ? `${viewport.offsetTop}px` : ""
      const height = normal ? `${viewport.height}px` : ""
      if (element.style.top !== top) element.style.top = top
      if (element.style.getPropertyValue("--hub-height") !== height) {
        element.style.setProperty("--hub-height", height)
      }
    }
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(apply)
    }
    apply()
    viewport.addEventListener("resize", schedule)
    viewport.addEventListener("scroll", schedule)
    window.addEventListener("resize", schedule)
    return () => {
      window.cancelAnimationFrame(frame)
      viewport.removeEventListener("resize", schedule)
      viewport.removeEventListener("scroll", schedule)
      window.removeEventListener("resize", schedule)
      element.style.removeProperty("--hub-height")
      element.style.removeProperty("top")
    }
  }, [mobile])

  return { mobile, root }
}
