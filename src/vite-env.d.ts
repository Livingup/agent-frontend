/// <reference types="vite/client" />

interface SpreadDesktopBridge {
  platform?: string
  isElectron?: boolean
  isDebugMode?: boolean
  openNewWindow?: () => Promise<unknown>
  openPdfWindow?: (targetUrl: string) => Promise<unknown>
  openExternalUrl?: (targetUrl: string) => Promise<unknown>
  getFileUri?: (file: File) => string | null | Promise<string | null>
  appendLlmStreamLog?: (line: string) => Promise<unknown>
  appendNetworkLog?: (records: unknown) => Promise<unknown>
}

interface Window {
  spreadDesktop?: SpreadDesktopBridge
}
