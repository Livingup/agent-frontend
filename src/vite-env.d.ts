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
  openPdfWindow?: (targetUrl: string) => Promise<unknown>
  openExternalUrl?: (targetUrl: string) => Promise<unknown>
  openSystemPath?: (targetPath: string) => Promise<SpreadDesktopPathOperationResult>
  revealSystemPath?: (targetPath: string) => Promise<SpreadDesktopPathOperationResult>
  getFileUri?: (file: File) => string | null | Promise<string | null>
  appendLlmStreamLog?: (line: string) => Promise<unknown>
  appendNetworkLog?: (records: unknown) => Promise<unknown>
  appendPerformanceLog?: (records: unknown) => Promise<{ ok?: boolean; error?: string; queued?: number }>
  getRuntimeApiBaseUrl?: () => string | null
}

interface Window {
  spreadDesktop?: SpreadDesktopBridge
}
