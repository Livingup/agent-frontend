/** Per-scene, per-queue watermarks. Charge both records and a conservative byte estimate.
 * Input is parsed JSON. Three bytes per UTF-16 unit bounds UTF-8 text as well as JS string
 * storage. Also charge object, property and array slots; never stringify/copy a giant frame. */
export const BUFFER_RECORD_LIMIT = 1024
export const BUFFER_BYTE_LIMIT = 2 * 1024 * 1024
const sizes = new WeakMap<object, number>()

function charge(value: unknown, remaining: number, depth: number): number {
  if (typeof value === "string") return 24 + 3 * value.length
  if (!value || typeof value !== "object") return 16
  if (remaining <= 0 || depth > 48) return BUFFER_BYTE_LIMIT + 1
  let bytes = 64
  for (const key in value) {
    if (!Object.prototype.hasOwnProperty.call(value, key)) continue
    bytes += 32 + key.length * 3 + charge((value as Record<string, unknown>)[key], remaining - bytes, depth + 1)
    if (bytes > remaining) break
  }
  return bytes
}

export function retainedPayloadBytes(item: object): number {
  const known = sizes.get(item)
  if (known !== undefined) return known
  const bytes = Math.min(BUFFER_BYTE_LIMIT + 1, charge(item, BUFFER_BYTE_LIMIT, 0))
  sizes.set(item, bytes) // Transport DTOs are immutable; this never keeps a DTO alive.
  return bytes
}

export function fitsRetainedPayloads(items: readonly object[], bytes = 0, count = 0): boolean {
  if (items.length + count > BUFFER_RECORD_LIMIT) return false
  for (const item of items) if ((bytes += retainedPayloadBytes(item)) > BUFFER_BYTE_LIMIT) return false
  return true
}
