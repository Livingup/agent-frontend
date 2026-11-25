import type { TerminalOutputDeltaPayload } from "@/features/chat/model/agentEvents"

type Budget = { bytes: number; chunks: number; lines: number }
const encoder = new TextEncoder()
const decoder = new TextDecoder("utf-8", { ignoreBOM: true })
const costs = new WeakMap<TerminalOutputDeltaPayload, { bytes: number; breaks: number }>()

function cost(chunk: TerminalOutputDeltaPayload) {
  let entry = costs.get(chunk)
  if (!entry) {
    let breaks = 0
    for (let i = 0; i < chunk.chunk.length; i++) {
      const c = chunk.chunk.charCodeAt(i)
      if (c === 13 || (c === 10 && chunk.chunk.charCodeAt(i - 1) !== 13)) breaks++
    }
    entry = { bytes: encoder.encode(chunk.chunk).length, breaks }
    costs.set(chunk, entry)
  }
  return entry
}

/** Keep a contiguous suffix, without retaining the backing string of a discarded giant chunk. */
export function retainTerminalOutput(output: TerminalOutputDeltaPayload[], budget: Budget): TerminalOutputDeltaPayload[] {
  if (!output.length) return output
  if (budget.bytes <= 0 || budget.chunks <= 0 || budget.lines <= 0) return []
  let start = output.length
  let partial: TerminalOutputDeltaPayload | undefined
  let breaks = budget.lines - 1
  while (start > 0 && budget.chunks > 0 && budget.bytes > 0) {
    const original = output[start - 1]
    let chunk = original
    const maxBytes = budget.bytes
    if (chunk.chunk.length > maxBytes || cost(chunk).bytes > maxBytes) {
      // At most maxBytes UTF-16 units can contribute to a maxBytes UTF-8 suffix.
      let pos = Math.max(0, chunk.chunk.length - maxBytes)
      if (pos && chunk.chunk.charCodeAt(pos) >= 0xdc00 && chunk.chunk.charCodeAt(pos) <= 0xdfff) pos++
      const bytes = encoder.encode(chunk.chunk.slice(pos))
      let offset = Math.max(0, bytes.length - maxBytes)
      while (offset < bytes.length && (bytes[offset] & 0xc0) === 0x80) offset++
      chunk = { ...chunk, chunk: decoder.decode(bytes.subarray(offset)) }
    }
    if (cost(chunk).breaks > breaks) {
      let i = chunk.chunk.length
      let keep = breaks
      while (i > 0) {
        const end = i
        const c = chunk.chunk.charCodeAt(--i)
        if (c !== 10 && c !== 13) continue
        if (c === 10 && i > 0 && chunk.chunk.charCodeAt(i - 1) === 13) i--
        if (keep-- === 0) {
          chunk = { ...chunk, chunk: decoder.decode(encoder.encode(chunk.chunk.slice(end))) }
          break
        }
      }
    }
    const used = cost(chunk)
    budget.bytes -= used.bytes
    budget.chunks--
    breaks -= used.breaks
    start--
    if (chunk !== original) {
      partial = chunk
      // A partially retained record is the beginning of scrollback; never skip to older output.
      budget.bytes = 0
      break
    }
  }
  budget.lines = breaks
  if (start === 0 && !partial) return output
  const result = output.slice(start)
  if (partial) result[0] = partial
  return result
}
