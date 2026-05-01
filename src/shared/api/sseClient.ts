export type SseEventHandler<TEvent> = (event: TEvent) => void

export type SseClientOptions<TEvent> = {
  url: string
  eventTypes?: string[]
  onEvent: SseEventHandler<TEvent>
  onOpen?: () => void
  onError?: (error: Event) => void
}

export class SseClient<TEvent> {
  private source: EventSource | null = null
  private readonly options: SseClientOptions<TEvent>

  constructor(options: SseClientOptions<TEvent>) {
    this.options = options
  }

  connect() {
    this.close()
    const source = new EventSource(this.options.url)
    this.source = source

    source.onopen = () => this.options.onOpen?.()
    source.onerror = (error) => this.options.onError?.(error)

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
    this.source?.close()
    this.source = null
  }
}
