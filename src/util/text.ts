/** Truncate to `max` chars, appending an ellipsis when cut. */
export function truncate(s: string, max: number): string {
  if (s.length <= max) return s
  return s.slice(0, Math.max(0, max - 1)).trimEnd() + '…'
}

/** Collapse all whitespace (incl. newlines) to single spaces — for one-line list rows. */
export function oneLine(s: string): string {
  return s.replace(/\s+/g, ' ').trim()
}
