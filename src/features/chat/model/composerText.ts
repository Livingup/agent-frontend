export function insertTextBlockAtRange(
  source: string,
  insertedText: string,
  selectionStart: number,
  selectionEnd: number,
): { text: string; cursorPosition: number } {
  const safeStart = Math.max(0, Math.min(source.length, selectionStart))
  const safeEnd = Math.max(safeStart, Math.min(source.length, selectionEnd))
  const before = source.slice(0, safeStart)
  const after = source.slice(safeEnd)
  const prefix = before.length > 0 && !before.endsWith("\n") ? "\n" : ""
  const suffix = after.length > 0 && !after.startsWith("\n") ? "\n" : ""
  const text = `${before}${prefix}${insertedText}${suffix}${after}`
  return {
    text,
    cursorPosition: before.length + prefix.length + insertedText.length,
  }
}
