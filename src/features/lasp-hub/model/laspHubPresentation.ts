/** The Hub has a different window contract from the main workspace shell. */
export function isMobileHub(kind: string, narrow: boolean, coarseCompact: boolean) {
  return kind === "mobile-web" || narrow || coarseCompact
}

export function projectKey(clientId: string, workspacePath: string) {
  return JSON.stringify([clientId, workspacePath || ""])
}

export function sheetGesture(dx: number, dy: number, cancelled: boolean) {
  if (cancelled || Math.abs(dy) < 32 || Math.abs(dx) >= Math.abs(dy)) return null
  return dy > 0 ? "close" : "expand"
}

export type SheetPhase = "closed" | "opening" | "half" | "expanding" | "full" | "closing"
export type SheetEvent = "open" | "expand" | "close" | "finish" | "discard"

export function nextSheetPhase(phase: SheetPhase, event: SheetEvent): SheetPhase {
  switch (event) {
    case "discard": return "closed"
    case "open": return phase === "closed" ? "opening" : phase
    case "expand": return phase === "half" || phase === "opening" ? "expanding" : phase
    case "close": return phase === "closed" ? phase : "closing"
    case "finish":
      if (phase === "opening") return "half"
      if (phase === "expanding") return "full"
      if (phase === "closing") return "closed"
      return phase
  }
}
