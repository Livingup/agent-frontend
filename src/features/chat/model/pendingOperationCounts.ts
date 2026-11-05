export type PendingOperationCounts = Record<string, number>

export function incrementPendingOperationCount(counts: PendingOperationCounts, key: string): PendingOperationCounts {
  return { ...counts, [key]: (counts[key] ?? 0) + 1 }
}

export function decrementPendingOperationCount(counts: PendingOperationCounts, key: string): PendingOperationCounts {
  const currentCount = counts[key] ?? 0
  if (currentCount <= 1) {
    const next = { ...counts }
    delete next[key]
    return next
  }
  return { ...counts, [key]: currentCount - 1 }
}
