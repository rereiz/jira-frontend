export type StatusCategory = 'new' | 'indeterminate' | 'done'
export type AssigneeChoice = 'me' | 'unassigned' | { accountId: string; displayName: string }
/** Any of the choices; none = anyone. Views saved before several could be chosen hold one choice or 'any'. */
export type Assignee = AssigneeChoice[] | AssigneeChoice | 'any'
export const assigneeList = (a: Assignee | undefined): AssigneeChoice[] => (Array.isArray(a) ? a : !a || a === 'any' ? [] : [a])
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
  components: string[] // component names
  accounts: string[] // Tempo account ids
  text: string
  updatedWithinDays: number | null
  unresolvedOnly: boolean
  orderBy: { field: OrderField; dir: 'ASC' | 'DESC' }
  raw: string | null
  /** Filters whose selection is inverted ("is not"). */
  negate: NegatableFilter[]
}

export type NegatableFilter = 'status' | 'issueTypes' | 'labels' | 'epics' | 'components' | 'accounts'

export const defaultFilter: FilterState = {
  involvement: 'mine',
  assignee: [],
  projects: [],
  statusCategories: [],
  statuses: [],
  issueTypes: [],
  epics: [],
  sprint: 'any',
  labels: [],
  labelsMode: 'any',
  components: [],
  accounts: [],
  text: '',
  updatedWithinDays: null,
  unresolvedOnly: true,
  orderBy: { field: 'updated', dir: 'DESC' },
  raw: null,
  negate: [],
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

/** Issue keys when the text is nothing but keys ("ABC-1", "abc-1 ABC-2, abc-3"); null otherwise. */
export function issueKeys(text: string): string[] | null {
  const parts = text.trim().split(/[\s,]+/).filter(Boolean)
  if (!parts.length || !parts.every((p) => /^[A-Za-z][A-Za-z0-9_]*-\d+$/.test(p))) return null
  return [...new Set(parts.map((p) => p.toUpperCase()))]
}

/** `variants` (from labelVariants) lets a selected label match every spelling Jira has of it.
 *  `accountField` is the Tempo Account field's name: its JQL only works as `<name>.id`, not as `cf[…]`. */
export function toJql(s: FilterState, variants: Record<string, string[]> = {}, accountField = 'Account'): { jql: string; bounded: boolean } {
  if (s.raw !== null) return { jql: s.raw, bounded: true }
  // Typing an issue key means "show me that issue and its children": `text ~` never matches keys, and other
  // filters would only hide it. Children still honour "unresolved only".
  const keys = issueKeys(s.text)
  if (keys) {
    const k = keys.join(', ')
    const children = s.unresolvedOnly ? `(parent in (${k}) AND resolution is EMPTY)` : `parent in (${k})`
    return { jql: `key in (${k}) OR ${children} ORDER BY ${s.orderBy.field} ${s.orderBy.dir}`, bounded: true }
  }
  const spellings = (l: string) => { const v = variants[l.toLowerCase()] ?? []; return v.includes(l) ? v : [l, ...v] }

  const restrictive: string[] = []
  const other: string[] = []

  if (s.involvement === 'mine') restrictive.push(MINE)
  const who = assigneeList(s.assignee)
  const people = who.flatMap((a) => (a === 'me' ? ['currentUser()'] : typeof a === 'object' ? [quote(a.accountId)] : []))
  const assignee = [
    ...(people.length === 1 ? [`assignee = ${people[0]}`] : people.length ? [`assignee in (${people.join(', ')})`] : []),
    ...(who.includes('unassigned') ? ['assignee is EMPTY'] : []),
  ]
  if (assignee.length) restrictive.push(assignee.length > 1 ? `(${assignee.join(' OR ')})` : assignee[0])
  const not = (f: NegatableFilter) => (s.negate ?? []).includes(f)
  const op = (f: NegatableFilter) => (not(f) ? 'not in' : 'in')
  if (s.projects.length) restrictive.push(`project in ${list(s.projects)}`)
  // Named statuses and categories combine: "is" = either matches, "is not" = neither matches.
  // Negated clauses do not bound a query, so they go to `other`.
  const statusParts = [
    ...(s.statuses.length ? [`status ${op('status')} ${list(s.statuses)}`] : []),
    ...(s.statusCategories.length ? [`statusCategory ${op('status')} ${list(s.statusCategories.map((c) => CATEGORY_NAMES[c]))}`] : []),
  ]
  if (statusParts.length === 1) (not('status') ? other : restrictive).push(statusParts[0])
  else if (statusParts.length === 2) (not('status') ? other : restrictive).push(not('status') ? statusParts.join(' AND ') : `(${statusParts.join(' OR ')})`)
  if (s.issueTypes.length) other.push(`issuetype ${op('issueTypes')} ${list(s.issueTypes)}`)
  let shownEpics: string[] = []
  if (s.epics.length) {
    const keys = s.epics.filter((k) => k !== 'none')
    const none = s.epics.includes('none')
    if (not('epics')) {
      // "not these epics" must keep issues without any parent; "not none" means "has a parent".
      const parts = [...(keys.length ? [`parent not in ${list(keys)}`, ...(none ? [] : ['parent is EMPTY'])] : []), ...(none && !keys.length ? ['parent is not EMPTY'] : [])]
      other.push(parts.length > 1 ? `(${parts.join(' OR ')})` : parts[0])
    } else {
      shownEpics = keys
      const parts = [...(keys.length ? [`parent in ${list(keys)}`] : []), ...(none ? ['parent is EMPTY'] : [])]
      restrictive.push(parts.length > 1 ? `(${parts.join(' OR ')})` : parts[0])
    }
  }
  if (s.sprint === 'active') restrictive.push('sprint in openSprints()')
  else if (s.sprint === 'future') restrictive.push('sprint in futureSprints()')
  else if (s.sprint === 'none') other.push('sprint is EMPTY')
  else if (typeof s.sprint === 'object') restrictive.push(`sprint = ${s.sprint.id}`)
  if (s.labels.length) {
    if (not('labels')) {
      // Exclude issues carrying any of these labels; unlabelled issues stay.
      other.push(`(labels not in ${list(s.labels.flatMap(spellings))} OR labels is EMPTY)`)
    } else {
      const one = (l: string) => { const v = spellings(l); return v.length === 1 ? `labels = ${quote(v[0])}` : `labels in ${list(v)}` }
      if (s.labelsMode === 'all') other.push(...s.labels.map(one))
      else other.push(`labels in ${list(s.labels.flatMap(spellings))}`)
    }
  }
  // Saved views from before these two filters existed lack the keys. Unset values are kept by "is not".
  const components = s.components ?? []
  if (components.length) other.push(not('components') ? `(component not in ${list(components)} OR component is EMPTY)` : `component in ${list(components)}`)
  const accounts = (s.accounts ?? []).filter((id) => /^\d+$/.test(id)).join(', ')
  if (accounts) other.push(not('accounts') ? `(${accountField}.id not in (${accounts}) OR ${accountField} is EMPTY)` : `${accountField}.id in (${accounts})`)
  if (s.text.trim()) restrictive.push(`text ~ ${quote(s.text.trim())}`)
  if (s.updatedWithinDays) restrictive.push(`updated >= -${s.updatedWithinDays}d`)
  if (s.unresolvedOnly) other.push('resolution is EMPTY')

  const bounded = restrictive.length > 0
  const clauses = [...restrictive, ...other]
  if (!bounded) clauses.push(FALLBACK_BOUND)
  // The chosen epics themselves are listed too, whatever the other filters say: you picked them on purpose.
  const where = shownEpics.length ? `(${clauses.join(' AND ')}) OR key in ${list(shownEpics)}` : clauses.join(' AND ')
  return { jql: `${where} ORDER BY ${s.orderBy.field} ${s.orderBy.dir}`, bounded }
}

export function countJql(jql: string): string {
  return jql.replace(/\s+ORDER\s+BY\s+.*$/i, '')
}
