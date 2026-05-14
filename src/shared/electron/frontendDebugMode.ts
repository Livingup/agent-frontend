import { formatFrontendDebugElementDraft, useChatStore } from "@/features/chat/model/chatStore"
import type { FrontendDebugElementInfo, FrontendDebugElementSelectedPayload } from "@/features/chat/model/agentEvents"

type SpreadDesktopBridge = {
  isElectron?: boolean
  isDebugMode?: boolean
}

type DebugWindow = Window & {
  spreadDesktop?: SpreadDesktopBridge
  __spreadElectronFrontendDebugInstalled?: boolean
}

type ToolbarState = "idle" | "selecting" | "selected" | "sending"

const DEBUG_UI_ATTRIBUTE = "data-spread-electron-debug-ui"
const DEBUG_UI_SELECTOR = `[${DEBUG_UI_ATTRIBUTE}]`

export function installElectronFrontendDebugMode() {
  const debugWindow = window as DebugWindow
  if (debugWindow.__spreadElectronFrontendDebugInstalled) return
  if (!debugWindow.spreadDesktop?.isElectron || !debugWindow.spreadDesktop.isDebugMode) return
  debugWindow.__spreadElectronFrontendDebugInstalled = true

  const sessionId = createSessionId()
  let selecting = false
  let selectedElement: Element | null = null
  let lastHoveredElement: Element | null = null

  const overlay = document.createElement("div")
  overlay.setAttribute(DEBUG_UI_ATTRIBUTE, "overlay")
  applyStyles(overlay, {
    position: "fixed",
    zIndex: "2147483646",
    pointerEvents: "none",
    border: "2px solid #2563eb",
    background: "rgba(37, 99, 235, 0.12)",
    borderRadius: "3px",
    display: "none",
    boxSizing: "border-box",
  })
  document.documentElement.appendChild(overlay)

  const toolbar = document.createElement("div")
  toolbar.setAttribute(DEBUG_UI_ATTRIBUTE, "toolbar")
  applyStyles(toolbar, {
    position: "fixed",
    top: "48px",
    right: "12px",
    zIndex: "2147483647",
    display: "flex",
    alignItems: "center",
    gap: "8px",
    padding: "8px",
    borderRadius: "10px",
    border: "1px solid rgba(15, 23, 42, 0.18)",
    background: "rgba(255, 255, 255, 0.96)",
    boxShadow: "0 12px 30px rgba(15, 23, 42, 0.18)",
    fontFamily: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif",
    fontSize: "12px",
    color: "#0f172a",
  })

  const chooseButton = createButton("选择元素")
  const sendButton = createButton("发送")
  const statusText = document.createElement("span")
  applyStyles(statusText, {
    maxWidth: "220px",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  })
  toolbar.append(chooseButton, sendButton, statusText)
  document.documentElement.appendChild(toolbar)
  renderToolbarState("idle")

  chooseButton.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    if (selecting || selectedElement) {
      cancelSelection()
    } else {
      startSelecting()
    }
  })

  sendButton.addEventListener("click", (event) => {
    event.preventDefault()
    event.stopPropagation()
    sendSelectedElement()
  })

  function renderToolbarState(state: ToolbarState, message?: string) {
    const hasMessage = Boolean(message)
    chooseButton.textContent = state === "idle" ? "选择元素" : "取消选择"
    sendButton.style.display = state === "selected" || state === "sending" ? "inline-flex" : "none"
    sendButton.disabled = state !== "selected"
    statusText.style.display = hasMessage ? "inline" : "none"
    statusText.textContent = hasMessage ? message ?? "" : ""
  }

  function resetSelection() {
    selecting = false
    selectedElement = null
    lastHoveredElement = null
    document.removeEventListener("mousemove", handleMouseMove, true)
    document.removeEventListener("click", handleElementClick, true)
    document.removeEventListener("keydown", handleKeyDown, true)
    hideOverlay()
    renderToolbarState("idle")
  }

  function cancelSelection() {
    resetSelection()
  }

  function startSelecting() {
    selecting = true
    selectedElement = null
    lastHoveredElement = null
    hideOverlay()
    renderToolbarState("selecting", "移动鼠标选择元素")
    document.addEventListener("mousemove", handleMouseMove, true)
    document.addEventListener("click", handleElementClick, true)
    document.addEventListener("keydown", handleKeyDown, true)
  }

  function stopSelecting() {
    selecting = false
    document.removeEventListener("mousemove", handleMouseMove, true)
    document.removeEventListener("click", handleElementClick, true)
    document.removeEventListener("keydown", handleKeyDown, true)
  }

  function handleMouseMove(event: MouseEvent) {
    if (!selecting) return
    const element = findSelectableElement(event.target)
    if (!element || element === lastHoveredElement) return
    lastHoveredElement = element
    showOverlay(element)
    renderToolbarState("selecting", describeElement(element))
  }

  function handleElementClick(event: MouseEvent) {
    if (!selecting) return
    const element = findSelectableElement(event.target)
    if (!element) return
    event.preventDefault()
    event.stopPropagation()
    selectedElement = element
    showOverlay(element)
    stopSelecting()
    renderToolbarState("selected", `已选择 ${describeElement(element)}，点击发送到聊天框`)
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape") return
    event.preventDefault()
    event.stopPropagation()
    cancelSelection()
  }

  function sendSelectedElement() {
    if (!selectedElement) return
    const state = useChatStore.getState()
    const sceneId = state.activeSceneId
    if (!sceneId) {
      renderToolbarState("selected", "请先打开一个聊天场景")
      return
    }
    renderToolbarState("sending", "正在填入聊天输入框...")
    const payload = buildElementSelectedPayload(sessionId, selectedElement)
    state.setComposerDraft(sceneId, formatFrontendDebugElementDraft(payload))
    resetSelection()
    renderToolbarState("idle", "已填入聊天输入框")
    focusLikelyComposer()
  }

  function findSelectableElement(candidate: EventTarget | null): Element | null {
    if (!(candidate instanceof Element)) return null
    if (candidate.closest(DEBUG_UI_SELECTOR)) return null
    return candidate
  }

  function showOverlay(element: Element) {
    const rect = element.getBoundingClientRect()
    applyStyles(overlay, {
      display: "block",
      left: `${Math.max(rect.left, 0)}px`,
      top: `${Math.max(rect.top, 0)}px`,
      width: `${Math.max(rect.width, 0)}px`,
      height: `${Math.max(rect.height, 0)}px`,
    })
  }

  function hideOverlay() {
    overlay.style.display = "none"
  }
}

function buildElementSelectedPayload(sessionId: string, element: Element): FrontendDebugElementSelectedPayload {
  return {
    session_id: sessionId,
    session_name: "Electron 调试模式",
    target_url: location.href,
    debug_url: location.href,
    selected_at: new Date().toISOString(),
    element: serializeElement(sessionId, element),
  }
}

function serializeElement(sessionId: string, element: Element): FrontendDebugElementInfo {
  const rect = element.getBoundingClientRect()
  const attributes: Record<string, string> = {}
  for (const attr of Array.from(element.attributes || []).slice(0, 30)) {
    attributes[attr.name] = limit(attr.value, 1000)
  }
  return {
    session_id: sessionId,
    page_url: location.href,
    document_title: document.title,
    selector: buildCssSelector(element),
    xpath: buildXPath(element),
    tag_name: element.tagName.toLowerCase(),
    id: element.id || null,
    class_name: elementClassName(element),
    text: limit(elementText(element).trim(), 2000),
    outer_html: limit(element.outerHTML || "", 8000),
    attributes,
    bounding_rect: {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      top: Math.round(rect.top),
      left: Math.round(rect.left),
      bottom: Math.round(rect.bottom),
      right: Math.round(rect.right),
    },
    viewport: { width: window.innerWidth, height: window.innerHeight },
  }
}

function createButton(text: string): HTMLButtonElement {
  const button = document.createElement("button")
  button.type = "button"
  button.textContent = text
  applyStyles(button, {
    border: "1px solid #cbd5e1",
    borderRadius: "7px",
    padding: "5px 9px",
    background: "#ffffff",
    color: "#0f172a",
    cursor: "pointer",
    fontSize: "12px",
    lineHeight: "16px",
  })
  button.addEventListener("mouseenter", () => {
    if (!button.disabled) button.style.background = "#f1f5f9"
  })
  button.addEventListener("mouseleave", () => {
    button.style.background = "#ffffff"
  })
  return button
}

function applyStyles<TElement extends HTMLElement>(element: TElement, styles: Partial<CSSStyleDeclaration>): TElement {
  Object.assign(element.style, styles)
  return element
}

function elementText(element: Element): string {
  if (element instanceof HTMLElement) return element.innerText || element.textContent || ""
  return element.textContent || ""
}

function elementClassName(element: Element): string | null {
  return typeof element.className === "string" && element.className ? element.className : null
}

function describeElement(element: Element): string {
  const id = element.id ? `#${element.id}` : ""
  const className = elementClassName(element)
  const cls = className?.trim()
    ? `.${className.trim().split(/\s+/).slice(0, 3).join(".")}`
    : ""
  return `${element.tagName.toLowerCase()}${id}${cls}`
}

function buildCssSelector(element: Element): string {
  const escapeCss = (value: string) =>
    window.CSS && typeof CSS.escape === "function"
      ? CSS.escape(value)
      : String(value).replace(/[^a-zA-Z0-9_-]/g, "\\$&")
  if (element.id) return `#${escapeCss(element.id)}`
  const parts: string[] = []
  let current: Element | null = element
  while (current && current.nodeType === Node.ELEMENT_NODE && current !== document.documentElement) {
    let part = current.tagName.toLowerCase()
    const classList = Array.from(current.classList || []).slice(0, 3)
    if (classList.length) part += `.${classList.map((item) => escapeCss(item)).join(".")}`
    const parent: Element | null = current.parentElement
    if (parent) {
      const currentTagName = current.tagName
      const sameTagSiblings: Element[] = []
      for (const child of Array.from(parent.children) as Element[]) {
        if (child.tagName === currentTagName) sameTagSiblings.push(child)
      }
      if (sameTagSiblings.length > 1) part += `:nth-of-type(${sameTagSiblings.indexOf(current) + 1})`
    }
    parts.unshift(part)
    current = parent
    if (parts.length >= 6) break
  }
  return parts.join(" > ")
}

function buildXPath(element: Element): string {
  const parts: string[] = []
  let current: Element | null = element
  while (current && current.nodeType === Node.ELEMENT_NODE) {
    let index = 1
    let sibling = current.previousElementSibling
    while (sibling) {
      if (sibling.tagName === current.tagName) index += 1
      sibling = sibling.previousElementSibling
    }
    parts.unshift(`${current.tagName.toLowerCase()}[${index}]`)
    current = current.parentElement
  }
  return `/${parts.join("/")}`
}

function focusLikelyComposer() {
  const textareas = Array.from(document.querySelectorAll("textarea"))
  textareas[textareas.length - 1]?.focus()
}

function createSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `electron-debug-${crypto.randomUUID()}`
  }
  return `electron-debug-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function limit(value: string | null | undefined, maxLength: number): string {
  const text = value || ""
  if (text.length <= maxLength) return text
  return `${text.slice(0, maxLength)}...<truncated ${text.length - maxLength} chars>`
}
