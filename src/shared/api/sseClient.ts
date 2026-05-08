export type SseEventHandler<TEvent> = (event: TEvent) => void

export type SseClientOptions<TEvent> = {
  /**
   * 静态 URL。与 `buildUrl` 二选一；优先级低于 `buildUrl`。
   * 在需要在重连时携带最新 `after_seq` 等状态参数的场景，请使用 `buildUrl`。
   */
  url?: string
  /**
   * 每次连接（含重连）前调用以得到最新 URL。
   * 用于追加 `?after_seq=<latestSeq>` 从上次中断点续传。
   */
  buildUrl?: () => string
  eventTypes?: string[]
  onEvent: SseEventHandler<TEvent>
  onOpen?: () => void
  onError?: (error: Event) => void
  /** 检测到不可恢复关闭后是否自动重连。默认 true。 */
  autoReconnect?: boolean
  /** 初始重连延迟（毫秒），默认 1000。 */
  initialReconnectDelayMs?: number
  /** 重连延迟上限（毫秒），默认 15000。 */
  maxReconnectDelayMs?: number
}

export class SseClient<TEvent> {
  private source: EventSource | null = null
  private readonly options: SseClientOptions<TEvent>
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private currentReconnectDelayMs: number
  private readonly maxReconnectDelayMs: number
  private readonly autoReconnect: boolean
  private closedByUser = false

  constructor(options: SseClientOptions<TEvent>) {
    if (!options.url && !options.buildUrl) {
      throw new Error("SseClient 需要提供 url 或 buildUrl。")
    }
    this.options = options
    this.autoReconnect = options.autoReconnect ?? true
    this.currentReconnectDelayMs = options.initialReconnectDelayMs ?? 1000
    this.maxReconnectDelayMs = options.maxReconnectDelayMs ?? 15000
  }

  connect() {
    this.cancelReconnect()
    this.closeSource()
    this.closedByUser = false
    const url = this.options.buildUrl ? this.options.buildUrl() : this.options.url!
    const source = new EventSource(url)
    this.source = source

    source.onopen = () => {
      this.currentReconnectDelayMs = this.options.initialReconnectDelayMs ?? 1000
      this.options.onOpen?.()
    }
    source.onerror = (error) => {
      this.options.onError?.(error)
      if (this.closedByUser) return
      // EventSource 自带重连无法携带最新 after_seq；需手动重建。
      if (source.readyState === EventSource.CLOSED) {
        this.scheduleReconnect()
      } else if (this.autoReconnect && source.readyState !== EventSource.OPEN) {
        // 处于 CONNECTING 但多次报错时，主动关闭后带 after_seq 重连，避免重复从 0 拉取。
        this.closeSource()
        this.scheduleReconnect()
      }
    }

    if (this.options.eventTypes?.length) {
      for (const eventType of this.options.eventTypes) {
        source.addEventListener(eventType, (message) => {
          this.options.onEvent(JSON.parse((message as MessageEvent<string>).data) as TEvent)
        })
      }
    } else {
      source.onmessage = (message) => {
        this.options.onEvent(JSON.parse(message.data) as TEvent)
      }
    }
  }

  close() {
    this.closedByUser = true
    this.cancelReconnect()
    this.closeSource()
  }

  private closeSource() {
    this.source?.close()
    this.source = null
  }

  private cancelReconnect() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
  }

  private scheduleReconnect() {
    if (!this.autoReconnect || this.closedByUser || this.reconnectTimer) return
    const delay = this.currentReconnectDelayMs
    this.currentReconnectDelayMs = Math.min(delay * 2, this.maxReconnectDelayMs)
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      this.connect()
    }, delay)
  }
}
