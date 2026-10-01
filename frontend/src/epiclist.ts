/** Helpers for epics: narrowing the epic filter by labels, and counting an epic's children. */
import type { Issue } from './api'

/** Epics matching the label filter (any / all, or none of them when negated), case-insensitively.
 *  Epics in `keep` (already chosen) stay listed whatever their labels. */
export function epicsForLabels(epics: Issue[], labels: string[], mode: 'any' | 'all', negated: boolean, keep: string[] = []): Issue[] {
  if (!labels.length) return epics
  const want = labels.map((l) => l.toLowerCase())
  return epics.filter((e) => {
    if (keep.includes(e.key)) return true
    const have = new Set(e.fields.labels.map((l) => l.toLowerCase()))
    const hit = mode === 'all' ? want.every((l) => have.has(l)) : want.some((l) => have.has(l))
    return negated ? !want.some((l) => have.has(l)) : hit
  })
}

export type ChildCount = { done: number; total: number }

/** Done / total children per parent key. */
export function countChildren(children: Issue[]): Map<string, ChildCount> {
  const out = new Map<string, ChildCount>()
  for (const c of children) {
    const p = c.fields.parent?.key
    if (!p) continue
    const n = out.get(p) ?? { done: 0, total: 0 }
    n.total++
    if (c.fields.status.statusCategory.key === 'done') n.done++
    out.set(p, n)
  }
  return out
}
