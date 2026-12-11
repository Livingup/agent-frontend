/// <reference types="vite/client" />

declare const __APP_VERSION__: string

declare module "react-dom/profiling" {
  export * from "react-dom"
  export { createRoot, hydrateRoot } from "react-dom/client"
  import ReactDOM from "react-dom"
  export default ReactDOM
}

type SpreadDesktopPathOperationResult = {
  ok: boolean
  error?: string
}

interface SpreadDesktopBridge {
  platform?: string
  isElectron?: boolean
  isDebugMode?: boolean
  openNewWindow?: () => Promise<unknown>
  openLaspHubWindow?: () => Promise<unknown>
  openMainWindowRoute?: (targetPath: string) => Promise<unknown>
  onNavigateRoute?: (handler: (route: string) => void) => () => void
  openPdfWindow?: (targetUrl: string) => Promise<unknown>
  openExternalUrl?: (targetUrl: string) => Promise<unknown>
  openSystemPath?: (targetPath: string) => Promise<SpreadDesktopPathOperationResult>
  revealSystemPath?: (targetPath: string) => Promise<SpreadDesktopPathOperationResult>
  getFilePath?: (file: File) => string | null | Promise<string | null>
  getFileUri?: (file: File) => string | null | Promise<string | null>
  appendPerformanceLog?: (records: unknown) => Promise<{ ok?: boolean; error?: string; queued?: number }>
  getRuntimeApiBaseUrl?: () => string | null
  syncDesktopAuthState?: (state: { ready: boolean; accessToken: string | null }) => Promise<{ ok: boolean }>
  reportWorkspaceState?: (state: { workspacePath: string | null }) => Promise<{ ok: boolean }>
  claimProjectWorkspace?: (workspacePath: string) => Promise<{
    ok: boolean
    focusedExisting: boolean
    existingWebContentsId?: number
  }>
  reportLaspSessionReady?: (ready: boolean) => Promise<{ ok: boolean }>
  onLaspBridgeRequest?: (
    handler: (request: { rpcId: string; requestType: string; payload: Record<string, unknown> }) => void,
  ) => () => void
  sendLaspBridgeResult?: (result: {
    rpcId: string
    success: boolean
    result?: Record<string, unknown>
    error_code?: string
    message?: string
  }) => void
}

interface Window {
  spreadDesktop?: SpreadDesktopBridge
}
