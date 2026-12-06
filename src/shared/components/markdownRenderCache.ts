const DEFAULT_MARKDOWN_CACHE_SCOPE_ID = "__default__"

type MarkdownScopeCacheBucket = {
  entries: Map<string, string>
  slotToKey: Map<string, string>
}

const markdownRenderCacheBuckets = new Map<string, MarkdownScopeCacheBucket>()

function resolveCacheScopeId(scopeId?: string | null): string {
  const trimmed = scopeId?.trim()
  return trimmed ? trimmed : DEFAULT_MARKDOWN_CACHE_SCOPE_ID
}

function extractSlotPrefix(cacheKey: string): string | null {
  if (!cacheKey.startsWith("markdown:")) return null
  const parts = cacheKey.split(":")
  return parts.length >= 6 ? parts.slice(0, 4).join(":") : null
}

function getOrCreateScopeBucket(scopeId?: string | null): MarkdownScopeCacheBucket {
  const resolvedScopeId = resolveCacheScopeId(scopeId)
  let bucket = markdownRenderCacheBuckets.get(resolvedScopeId)
  if (!bucket) {
    bucket = {
      entries: new Map(),
      slotToKey: new Map(),
    }
    markdownRenderCacheBuckets.set(resolvedScopeId, bucket)
  }
  return bucket
}

export function createMarkdownRenderCacheKey({
  ownerId,
  slot,
  text,
  inverted = false,
}: {
  ownerId: string
  slot: string
  text: string
  inverted?: boolean
}): string {
  return [
    "markdown",
    encodeCacheSegment(ownerId),
    encodeCacheSegment(slot),
    inverted ? "inverted" : "normal",
    text.length.toString(36),
    hashText(text),
  ].join(":")
}

export function isSameMarkdownCacheBubbleSlot(leftKey: string | null | undefined, rightKey: string | null | undefined): boolean {
  if (!leftKey || !rightKey) return false
  if (leftKey === rightKey) return true
  const leftSlot = extractSlotPrefix(leftKey)
  const rightSlot = extractSlotPrefix(rightKey)
  return Boolean(leftSlot && rightSlot && leftSlot === rightSlot)
}

export function getCachedMarkdownRenderCacheHtml(cacheKey: string, scopeId?: string | null): string | null {
  const bucket = markdownRenderCacheBuckets.get(resolveCacheScopeId(scopeId))
  return bucket?.entries.get(cacheKey) ?? null
}

export function getOrCreateMarkdownRenderCacheHtml(
  cacheKey: string,
  renderHtml: () => string,
  scopeId?: string | null,
): string {
  const existing = getCachedMarkdownRenderCacheHtml(cacheKey, scopeId)
  if (existing !== null) return existing
  return setMarkdownRenderCacheHtml(cacheKey, renderHtml(), scopeId)
}

export function setMarkdownRenderCacheHtml(cacheKey: string, html: string, scopeId?: string | null): string {
  const bucket = getOrCreateScopeBucket(scopeId)
  const slotPrefix = extractSlotPrefix(cacheKey)
  if (slotPrefix) {
    const previousKey = bucket.slotToKey.get(slotPrefix)
    if (previousKey && previousKey !== cacheKey) {
      bucket.entries.delete(previousKey)
    }
    bucket.slotToKey.set(slotPrefix, cacheKey)
  }
  bucket.entries.set(cacheKey, html)
  return html
}

export function getMarkdownRenderCacheSize(scopeId?: string | null): number {
  if (scopeId !== undefined) {
    return markdownRenderCacheBuckets.get(resolveCacheScopeId(scopeId))?.entries.size ?? 0
  }
  let total = 0
  markdownRenderCacheBuckets.forEach((bucket) => {
    total += bucket.entries.size
  })
  return total
}

export function clearMarkdownRenderCacheScope(scopeId: string): void {
  const trimmed = scopeId.trim()
  if (!trimmed) return
  markdownRenderCacheBuckets.delete(trimmed)
}

export function clearMarkdownRenderCache(): void {
  markdownRenderCacheBuckets.clear()
}

function encodeCacheSegment(value: string): string {
  return encodeURIComponent(value)
}

function hashText(text: string): string {
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return (hash >>> 0).toString(36)
}
