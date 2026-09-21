export type StatusCategory = 'new' | 'indeterminate' | 'done'
export type Assignee = 'any' | 'me' | 'unassigned' | { accountId: string; displayName: string }
export type SprintFilter = 'any' | 'active' | 'future' | 'none' | { id: number; name: string }
export type OrderField = 'updated' | 'created' | 'priority' | 'Rank' | 'status' | 'key'

export type FilterState = {
  involvement: 'any' | 'mine'
  assignee: Assignee
  projects: string[]
  statusCategories: StatusCategory[]
  statuses: string[]
  issueTypes: string[]
  epics: string[] // parent epic keys; 'none' = no parent
  sprint: SprintFilter
  labels: string[]
  labelsMode: 'any' | 'all'
  text: string
  updatedWithinDays: number | null
  unresolvedOnly: boolean
  orderBy: { field: OrderField; dir: 'ASC' | 'DESC' }
  raw: string | null
}

export const defaultFilter: FilterState = {
  involvement: 'mine',
  assignee: 'any',
  projects: [],
  statusCategories: [],
  statuses: [],
  issueTypes: [],
  epics: [],
  sprint: 'any',
  labels: [],
  labelsMode: 'any',
  text: '',
  updatedWithinDays: null,
  unresolvedOnly: true,
  orderBy: { field: 'updated', dir: 'DESC' },
  raw: null,
}

export const CATEGORY_NAMES: Record<StatusCategory, string> = {
  new: 'To Do',
  indeterminate: 'In Progress',
  done: 'Done',
}

const MINE = '(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser())'
const FALLBACK_BOUND = 'updated >= -30d'

export function quote(v: string): string {
  return '"' + v.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"'
}

const list = (vs: string[]) => `(${vs.map(quote).join(', ')})`

/** Groups label names that differ only by case: lowercase → all spellings seen. */
export function labelVariants(labels: string[]): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const l of labels) (out[l.toLowerCase()] ??= []).push(l)
  return out
}

/** `variants` (from labelVariants) lets a selected label match every spelling Jira has of it. */
export function toJql(s: FilterState, variants: Record<string, string[]> = {}): { jql: string; bounded: boolean } {
  if (s.raw !== null) return { jql: s.raw, bounded: true }
  const spellings = (l: string) => { const v = variants[l.toLowerCase()] ?? []; return v.includes(l) ? v : [l, ...v] }

  const restrictive: string[] = []
  const other: string[] = []

  if (s.involvement === 'mine') restrictive.push(MINE)
  if (s.assignee === 'me') restrictive.push('assignee = currentUser()')
  else if (s.assignee === 'unassigned') restrictive.push('assignee is EMPTY')
  else if (typeof s.assignee === 'object') restrictive.push(`assignee = ${quote(s.assignee.accountId)}`)
  if (s.projects.length) restrictive.push(`project in ${list(s.projects)}`)
  if (s.statuses.length) restrictive.push(`status in ${list(s.statuses)}`)
  else if (s.statusCategories.length)
    restrictive.push(`statusCategory in ${list(s.statusCategories.map((c) => CATEGORY_NAMES[c]))}`)
  if (s.issueTypes.length) other.push(`issuetype in ${list(s.issueTypes)}`)
  if (s.epics.length) {
    const keys = s.epics.filter((k) => k !== 'none')
    const parts = [...(keys.length ? [`parent in ${list(keys)}`] : []), ...(s.epics.includes('none') ? ['parent is EMPTY'] : [])]
    restrictive.push(parts.length > 1 ? `(${parts.join(' OR ')})` : parts[0])
  }
  if (s.sprint === 'active') restrictive.push('sprint in openSprints()')
  else if (s.sprint === 'future') restrictive.push('sprint in futureSprints()')
  else if (s.sprint === 'none') other.push('sprint is EMPTY')
  else if (typeof s.sprint === 'object') restrictive.push(`sprint = ${s.sprint.id}`)
  if (s.labels.length) {
    const one = (l: string) => { const v = spellings(l); return v.length === 1 ? `labels = ${quote(v[0])}` : `labels in ${list(v)}` }
    if (s.labelsMode === 'all') other.push(...s.labels.map(one))
    else other.push(`labels in ${list(s.labels.flatMap(spellings))}`)
  }
  if (s.text.trim()) restrictive.push(`text ~ ${quote(s.text.trim())}`)
  if (s.updatedWithinDays) restrictive.push(`updated >= -${s.updatedWithinDays}d`)
  if (s.unresolvedOnly) other.push('resolution is EMPTY')

  const bounded = restrictive.length > 0
  const clauses = [...restrictive, ...other]
  if (!bounded) clauses.push(FALLBACK_BOUND)
  return { jql: `${clauses.join(' AND ')} ORDER BY ${s.orderBy.field} ${s.orderBy.dir}`, bounded }
}

export function countJql(jql: string): string {
  return jql.replace(/\s+ORDER\s+BY\s+.*$/i, '')
}
