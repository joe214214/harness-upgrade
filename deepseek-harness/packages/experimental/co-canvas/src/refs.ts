/**
 * Snapshot references: the agent's browser tools name elements by references such as `e12` taken
 * from the page snapshot in an earlier tool result. The references live in the tool's own
 * connection, so they are resolved here from the snapshot text: role, accessible name, and the
 * element's position among the elements that share both.
 * @module @deepseek-ai/dsh-co-canvas/refs
 */

/** One referenced element of the latest snapshot. */
export interface SnapshotElement {
  readonly role: string
  /** Accessible name; empty when the snapshot gives none. */
  readonly name: string
  /** Position among the snapshot's elements with the same role and name, from zero. */
  readonly index: number
  /** How many elements of the snapshot share this role and name. */
  readonly count: number
}

/** A snapshot line: `- button "Submit order" [ref=e5]`, possibly inside YAML quotes. */
const LINE = /^\s*- ['"]?([a-z]+)(?: "((?:[^"\\]|\\.)*)")?[^\n]*?\[ref=((?:f\d+)?e\d+)\]/u

/**
 * Read the referenced elements out of a tool result.
 * @param text - the tool result's text; anything that is not a snapshot line is skipped.
 * @returns the elements by reference, or undefined when the text holds no snapshot.
 */
export function parseSnapshot(text: string): Map<string, SnapshotElement> | undefined {
  if (!text.includes('[ref=')) return undefined
  const found: { ref: string; role: string; name: string; key: string }[] = []
  for (const line of text.split('\n')) {
    const match = LINE.exec(line)
    if (match === null) continue
    const [, role = '', rawName = '', ref = ''] = match
    const name = rawName.replace(/\\(.)/gu, '$1')
    found.push({ ref, role, name, key: `${role}\n${name}` })
  }
  if (found.length === 0) return undefined
  const totals = new Map<string, number>()
  for (const entry of found) totals.set(entry.key, (totals.get(entry.key) ?? 0) + 1)
  const seen = new Map<string, number>()
  const elements = new Map<string, SnapshotElement>()
  for (const entry of found) {
    const index = seen.get(entry.key) ?? 0
    seen.set(entry.key, index + 1)
    elements.set(entry.ref, { role: entry.role, name: entry.name, index, count: totals.get(entry.key) ?? 1 })
  }
  return elements
}

/**
 * Whether a tool call's target is a snapshot reference and not a selector.
 * @param target - the call's target.
 * @returns true for `e12` and frame-scoped `f1e12`.
 */
export function isSnapshotRef(target: string): boolean {
  return /^(f\d+)?e\d+$/u.test(target.trim())
}
