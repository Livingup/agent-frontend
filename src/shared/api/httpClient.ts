export class HttpError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(message: string, status: number, body: unknown) {
    super(message)
    this.name = "HttpError"
    this.status = status
    this.body = body
  }
}

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE"

export async function requestJson<TResponse>(
  path: string,
  options: {
    method?: HttpMethod
    body?: unknown
    signal?: AbortSignal
  } = {},
): Promise<TResponse> {
  const response = await fetch(path, {
    method: options.method ?? "GET",
    headers: options.body === undefined ? undefined : { "Content-Type": "application/json" },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: options.signal,
  })

  const text = await response.text()
  const body = parseResponseBody(text)

  if (!response.ok) {
    throw new HttpError(errorMessageFromBody(body) ?? (response.statusText || "HTTP request failed"), response.status, body)
  }

  return body as TResponse
}

function parseResponseBody(text: string): unknown {
  if (!text) return null
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

function errorMessageFromBody(body: unknown): string | null {
  if (typeof body === "string" && body.trim()) return body
  if (!body || typeof body !== "object") return null
  const record = body as Record<string, unknown>
  const detail = record.detail
  if (typeof detail === "string" && detail.trim()) return detail
  if (Array.isArray(detail) && detail.length > 0) {
    return detail.map((item) => {
      if (!item || typeof item !== "object") return String(item)
      const detailRecord = item as Record<string, unknown>
      const message = typeof detailRecord.msg === "string" ? detailRecord.msg : JSON.stringify(detailRecord)
      const location = Array.isArray(detailRecord.loc) ? detailRecord.loc.join(".") : null
      return location ? `${location}: ${message}` : message
    }).join("; ")
  }
  const message = record.message
  if (typeof message === "string" && message.trim()) return message
  return null
}
