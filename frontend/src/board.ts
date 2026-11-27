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

export type QuickFilter = {
  text: string
  assignees: string[] // any of: 'unassigned' or an accountId; empty = anyone
  epics: string[] // parent keys; 'none' = no parent; empty = any
  labels: string[] // any of, case-insensitive; empty = any
  epicsNot?: boolean // exclude the selected epics instead
  labelsNot?: boolean // exclude cards carrying any selected label instead
  components?: string[] // component names, any of; empty = any
  componentsNot?: boolean
  accounts?: string[] // Tempo account ids; empty = any
  accountsNot?: boolean
  accountField?: string // id of the Tempo Account field
  epicOf?: (issue: Issue) => string | undefined // the card's epic; defaults to its parent
}

/** Epic of each card: a subtask's parent is its story, so it takes that story's epic (none when the story
 *  is not among `issues`). Returns the epics as key → summary and the lookup for matchesQuick. */
export function boardEpics(issues: Issue[]): { epics: Map<string, string>; epicOf: (issue: Issue) => string | undefined } {
  const byKey = new Map(issues.map((i) => [i.key, i]))
  const epicParent = (i: Issue) => (i.fields.issuetype?.subtask ? byKey.get(i.fields.parent?.key ?? '')?.fields.parent : i.fields.parent)
  const epics = new Map<string, string>()
  for (const i of issues) { const p = epicParent(i); if (p) epics.set(p.key, p.fields.summary) }
  return { epics, epicOf: (i) => epicParent(i)?.key }
}

/** Client-side quick filter for cards. */
export function matchesQuick(issue: Issue, { text, assignees, epics, labels, epicsNot = false, labelsNot = false, components = [], componentsNot = false, accounts = [], accountsNot = false, accountField, epicOf = (i) => i.fields.parent?.key }: QuickFilter): boolean {
  if (assignees.length && !assignees.includes(issue.fields.assignee?.accountId ?? 'unassigned')) return false
  const parent = epicOf(issue)
  // "not" flips the match: a card is kept when its epic, or none of its labels, is among the selected.
  if (epics.length && (parent ? epics.includes(parent) : epics.includes('none')) === epicsNot) return false
  if (labels.length) {
    const want = labels.map((l) => l.toLowerCase())
    if (issue.fields.labels.some((l) => want.includes(l.toLowerCase())) === labelsNot) return false
  }
  if (components.length && (issue.fields.components ?? []).some((c) => components.includes(c.name)) === componentsNot) return false
  if (accounts.length) {
    const id = accountField ? (issue.fields[accountField] as { id: number | string } | null | undefined)?.id : undefined
    if ((id != null && accounts.includes(String(id))) === accountsNot) return false
  }
  const q = text.trim().toLowerCase()
  if (!q) return true
  const f = issue.fields
  return [issue.key, f.summary, f.assignee?.displayName ?? '', ...f.labels, f.parent?.fields.summary ?? ''].some((s) => s.toLowerCase().includes(q))
}

/** The board's remembered assignee filter; undefined = never chosen. Older versions stored one value
 *  ('any', 'unassigned' or an accountId) instead of a list. */
export function parseBoardAssignees(raw: string | null): string[] | undefined {
  if (!raw) return undefined
  try {
    const v = JSON.parse(raw)
    if (Array.isArray(v)) return v.filter((x) => typeof x === 'string')
  } catch { /* the old single value */ }
  return raw === 'any' ? [] : [raw]
}

/** Board columns the user has hidden, by board id → column names. Personal, kept in this browser. */
export type HiddenColumns = Record<string, string[]>
const HIDDEN_KEY = 'jira-front.hiddenColumns'

export function parseHiddenColumns(raw: string | null): HiddenColumns {
  try {
    const v = JSON.parse(raw ?? '{}')
    return Object.fromEntries(Object.entries(v ?? {}).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every((n) => typeof n === 'string')))
  } catch {
    return {}
  }
}
export function loadHiddenColumns(): HiddenColumns {
  try { return parseHiddenColumns(localStorage.getItem(HIDDEN_KEY)) } catch { return {} }
}
export function saveHiddenColumns(h: HiddenColumns) {
  try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(h)) } catch { /* storage blocked: lasts this session */ }
}
export function toggleColumn(h: HiddenColumns, boardId: number, name: string): HiddenColumns {
  const cur = h[boardId] ?? []
  const next = cur.includes(name) ? cur.filter((n) => n !== name) : [...cur, name]
  const { [boardId]: _, ...rest } = h
  return next.length ? { ...rest, [boardId]: next } : rest
}
