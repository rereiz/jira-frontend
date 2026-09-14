import type { BoardConfig, Issue, Status, Transition } from './api'

export type Column = { name: string; statusIds: string[]; statusNames: string[]; issues: Issue[] }

/** Board columns with their issues in the given order; issues whose status is in no column are returned separately. */
export function placeIssues(config: BoardConfig, issues: Issue[], statusesById: Map<string, Status>): { columns: Column[]; unmapped: Issue[] } {
  const columns: Column[] = config.columnConfig.columns.map((c) => ({
    name: c.name,
    statusIds: c.statuses.map((s) => s.id),
    statusNames: c.statuses.map((s) => statusesById.get(s.id)?.name ?? s.id),
    issues: [],
  }))
  const byStatus = new Map<string, Column>()
  for (const c of columns) for (const id of c.statusIds) byStatus.set(id, c)
  const unmapped: Issue[] = []
  for (const i of issues) {
    const col = byStatus.get(i.fields.status.id)
    if (col) col.issues.push(i)
    else unmapped.push(i)
  }
  return { columns, unmapped }
}

/** Transition that lands in the target column, preferring the column's statuses in configured order. */
export function pickTransition(transitions: Transition[], targetStatusIds: string[]): Transition | undefined {
  for (const id of targetStatusIds) {
    const t = transitions.find((t) => t.to.id === id)
    if (t) return t
  }
  return undefined
}

/** Client-side quick filter for cards. `assignee`: 'any' | 'unassigned' | an accountId. */
export function matchesQuick(issue: Issue, text: string, assignee: string): boolean {
  const a = issue.fields.assignee?.accountId
  if (assignee === 'unassigned' ? a !== undefined : assignee !== 'any' && a !== assignee) return false
  const q = text.trim().toLowerCase()
  if (!q) return true
  const f = issue.fields
  return [issue.key, f.summary, f.assignee?.displayName ?? '', ...f.labels, f.parent?.fields.summary ?? ''].some((s) => s.toLowerCase().includes(q))
}
