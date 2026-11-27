export class JiraError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Human-readable text from a Jira error body, whatever its shape: `errorMessages`, `errors` as a map or
 *  an array of `{ message }`, bulk-edit `entries`, `detail`. Unknown shapes come back as JSON. */
export function errorText(body: unknown): string {
  if (!body || typeof body !== 'object') return body ? String(body) : ''
  const b = body as Record<string, unknown>
  const flat = (v: unknown): string[] =>
    typeof v === 'string' ? [v]
    : Array.isArray(v) ? v.flatMap(flat)
    : v && typeof v === 'object' ? ('message' in v ? flat((v as { message: unknown }).message) : Object.values(v).flatMap(flat))
    : []
  const entries = Array.isArray(b.entries) ? b.entries.flatMap((e: { issueKey?: string; errors?: unknown }) => flat(e.errors).map((m) => `${e.issueKey}: ${m}`)) : []
  const parts = [...flat(b.errorMessages), ...flat(b.errors), ...entries, ...flat(b.message), ...flat(b.detail)]
  if (parts.length) return parts.join('; ')
  return Object.keys(b).length ? JSON.stringify(b) : ''
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, { ...init, headers: { 'content-type': 'application/json', ...init?.headers } })
  if (!r.ok || r.status === 207) {
    let msg = `${r.status} ${r.statusText}`
    try {
      msg = errorText(await r.json()) || msg
    } catch {
      /* non-JSON error body */
    }
    throw new JiraError(r.status, msg)
  }
  // 204, and some 201s (POST issueLink), have no body.
  const body = await r.text()
  return (body ? JSON.parse(body) : undefined) as T
}

export const jira = <T>(path: string, init?: RequestInit) => request<T>(`/api/jira/${path}`, init)

export type Named = { id: string; name: string; iconUrl?: string }
export type User = { accountId: string; displayName: string; avatarUrls?: Record<string, string>; active?: boolean; accountType?: string }
export type Status = Named & { statusCategory: { key: 'new' | 'indeterminate' | 'done'; name: string; colorName: string } }
export type Sprint = { id: number; name: string; state: 'active' | 'closed' | 'future'; boardId: number; originBoardId?: number; goal?: string; startDate?: string; endDate?: string; completeDate?: string }
/** `scope` is set for fields that belong to one team-managed project. */
export type Field = { id: string; name: string; schema?: { type: string; custom?: string }; scope?: { type: string; project?: { id: string } } }

export type Meta = {
  myself: User & { self: string }
  projects: { id: string; key: string; name: string }[]
  statuses: Status[]
  priorities: Named[]
  issueTypes: (Named & { subtask: boolean })[]
  fields: Field[]
  labels: string[]
  filters: { id: string; name: string; jql: string }[]
}

export const fetchMeta = (refresh = false) => request<Meta>(`/api/meta${refresh ? '?refresh=1' : ''}`)

export const SPRINT_SCHEMA = 'com.pyxis.greenhopper.jira:gh-sprint'
export const sprintFieldId = (meta: Meta) => meta.fields.find((f) => f.schema?.custom === SPRINT_SCHEMA)?.id

/** The Tempo Account field (Forge), when the site has one. */
export const accountField = (meta: Meta) => meta.fields.find((f) => f.schema?.custom?.endsWith('/static/account'))

export type IssueFields = {
  summary: string
  status: Status
  assignee: User | null
  reporter: User | null
  priority: Named | null
  issuetype: Named & { subtask: boolean; hierarchyLevel?: number } // 1 = epic level
  labels: string[]
  updated: string
  created: string
  resolution: Named | null
  project: { key: string; name: string }
  parent?: { id: string; key: string; fields: { summary: string; issuetype: Named } }
  subtasks?: Subtask[]
  components?: { id: string; name: string }[]
  description?: unknown
  [custom: string]: unknown
}

export type Subtask = { id: string; key: string; fields: { summary: string; status: Status; issuetype: Named; priority?: Named | null } }

export type Issue = {
  id: string
  key: string
  fields: IssueFields
  renderedFields?: { description?: string | null }
}

export type SearchPage = { issues: Issue[]; nextPageToken?: string; isLast: boolean }

const BASE_FIELDS = [
  'summary', 'status', 'assignee', 'reporter', 'priority', 'issuetype',
  'labels', 'updated', 'created', 'parent', 'project', 'resolution', 'subtasks',
]

export const search = (jql: string, sprintField: string | undefined, nextPageToken?: string) =>
  jira<SearchPage>('rest/api/3/search/jql', {
    method: 'POST',
    body: JSON.stringify({
      jql,
      maxResults: 50,
      nextPageToken,
      fields: sprintField ? [...BASE_FIELDS, sprintField] : BASE_FIELDS,
    }),
  })

export const approximateCount = (jql: string) =>
  jira<{ count: number }>('rest/api/3/search/approximate-count', { method: 'POST', body: JSON.stringify({ jql }) })

export const fetchIssue = (key: string) => jira<Issue>(`rest/api/3/issue/${key}?fields=*all&expand=renderedFields`)

export type Comment = { id: string; author: User; created: string; updated: string; body?: unknown; renderedBody?: string }
export const fetchComments = (key: string) =>
  jira<{ comments: Comment[] }>(`rest/api/3/issue/${key}/comment?expand=renderedBody&orderBy=-created&maxResults=100`)

export const fetchSprints = (boardId: number) =>
  jira<{ values: Sprint[] }>(`rest/agile/1.0/board/${boardId}/sprint?state=active,future&maxResults=50`)

export const assignableUsers = (project: string) =>
  jira<User[]>(`rest/api/3/user/assignable/search?project=${encodeURIComponent(project)}&maxResults=100`)

export type RankPlan = { before: string } | { after: string }

/** Ranks `keys` before or after another issue via the Agile API. 204 on success, 207 (thrown) on partial failure. */
export const rankIssues = (keys: string[], plan: RankPlan) =>
  jira<void>('rest/agile/1.0/issue/rank', {
    method: 'PUT',
    body: JSON.stringify({ issues: keys, ...('before' in plan ? { rankBeforeIssue: plan.before } : { rankAfterIssue: plan.after }) }),
  })

/** Order of the given issue keys by Jira rank, ascending. */
export const fetchRankOrder = async (keys: string[]) =>
  keys.length ? (await search(`key in (${keys.join(', ')}) ORDER BY Rank ASC`, undefined)).issues.map((i) => i.key) : []

// --- Phase 2: quick edits -------------------------------------------------

export type Transition = { id: string; name: string; to: Status }
export const fetchTransitions = (key: string) => jira<{ transitions: Transition[] }>(`rest/api/3/issue/${key}/transitions`)
export const doTransition = (key: string, id: string) =>
  jira<void>(`rest/api/3/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id } }) })

export const assignableForIssue = (key: string) =>
  jira<User[]>(`rest/api/3/user/assignable/search?issueKey=${encodeURIComponent(key)}&maxResults=100`)
export const setAssignee = (key: string, accountId: string | null) =>
  jira<void>(`rest/api/3/issue/${key}/assignee`, { method: 'PUT', body: JSON.stringify({ accountId }) })

export const editLabels = (key: string, op: 'add' | 'remove', label: string) =>
  jira<void>(`rest/api/3/issue/${key}`, { method: 'PUT', body: JSON.stringify({ update: { labels: [{ [op]: label }] } }) })

export const addComment = (key: string, body: unknown) =>
  jira<Comment>(`rest/api/3/issue/${key}/comment`, { method: 'POST', body: JSON.stringify({ body }) })
export const updateComment = (key: string, id: string, body: unknown) =>
  jira<Comment>(`rest/api/3/issue/${key}/comment/${id}`, { method: 'PUT', body: JSON.stringify({ body }) })

export type TimeTracking = { originalEstimate?: string; remainingEstimate?: string; timeSpent?: string; originalEstimateSeconds?: number; remainingEstimateSeconds?: number; timeSpentSeconds?: number }
export type Worklog = { id: string; author: User; started: string; timeSpentSeconds: number; comment?: unknown }
export const fetchWorklogs = (key: string) => jira<{ worklogs: Worklog[] }>(`rest/api/3/issue/${key}/worklog?maxResults=5000`)
/** Logs time the way Tempo does: a Jira worklog, with the remaining estimate reduced automatically. */
export const addWorklog = (key: string, w: { timeSpentSeconds: number; started: string; comment?: unknown }) =>
  jira<Worklog>(`rest/api/3/issue/${key}/worklog?adjustEstimate=auto`, { method: 'POST', body: JSON.stringify(w) })

/** Edits a worklog in place; Jira moves the remaining estimate by the difference. */
export const updateWorklog = (key: string, id: string, w: { timeSpentSeconds: number; started: string; comment?: unknown }) =>
  jira<Worklog>(`rest/api/3/issue/${key}/worklog/${id}?adjustEstimate=auto`, { method: 'PUT', body: JSON.stringify(w) })

/** Deletes a worklog; Jira adds the time back to the remaining estimate. */
export const deleteWorklog = (key: string, id: string) =>
  jira<void>(`rest/api/3/issue/${key}/worklog/${id}?adjustEstimate=auto`, { method: 'DELETE' })

/** JQL clause name for a custom field id: customfield_10421 → cf[10421]. */
const cfClause = (fieldId: string) => fieldId.replace(/^customfield_(\d+)$/, 'cf[$1]')

/** Tempo Accounts in use: Jira doesn't list the Account field's options, so collect the distinct accounts
 *  set on recently updated tickets (closed accounts left out). */
export async function fetchAccounts(fieldId: string, maxIssues = 1000): Promise<{ id: string; name: string }[]> {
  const seen = new Map<string, string>()
  let token: string | undefined
  let n = 0
  do {
    const page = await jira<SearchPage>('rest/api/3/search/jql', {
      method: 'POST',
      body: JSON.stringify({ jql: `${cfClause(fieldId)} is not EMPTY ORDER BY updated DESC`, fields: [fieldId], maxResults: 100, nextPageToken: token }),
    })
    for (const i of page.issues) {
      const a = i.fields?.[fieldId] as { id: number | string; value?: string; optionProperties?: { status?: string } } | null
      if (a && a.optionProperties?.status !== 'CLOSED' && a.optionProperties?.status !== 'ARCHIVED') seen.set(String(a.id), a.value ?? String(a.id))
    }
    n += page.issues.length
    token = page.isLast ? undefined : page.nextPageToken
  } while (token && n < maxIssues)
  return [...seen].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name))
}

/** Every component name on the site, from Jira's JQL suggestions. */
export const fetchComponents = () =>
  jira<{ results: { displayName: string }[] }>('rest/api/3/jql/autocompletedata/suggestions?fieldName=component&fieldValue=')
    .then((r) => [...new Set(r.results.map((c) => c.displayName))].sort((a, b) => a.localeCompare(b)))

/** Atlassian teams for a Team field, from Jira's JQL suggestions (value = team id). */
export const fetchTeams = (fieldId: string) =>
  jira<{ results: { value: string; displayName: string }[] }>(`rest/api/3/jql/autocompletedata/suggestions?fieldName=${encodeURIComponent(cfClause(fieldId))}&fieldValue=`)
    .then((r) => r.results.map((t) => ({ id: t.value, name: t.displayName })))

/** Open epics in the given projects, by rank, for the bulk parent picker. */
export async function fetchEpics(projects: string[], maxIssues = 1000): Promise<SearchPage> {
  if (!projects.length) return { issues: [], isLast: true }
  const jql = `project in (${projects.map((p) => `"${p}"`).join(', ')}) AND issuetype = Epic AND resolution is EMPTY ORDER BY Rank ASC`
  const issues: Issue[] = []
  let token: string | undefined
  do { // all pages: a project can have more open epics than one page holds
    const page = await search(jql, undefined, token)
    issues.push(...page.issues)
    token = page.isLast ? undefined : page.nextPageToken
  } while (token && issues.length < maxIssues)
  return { issues, isLast: true }
}

/** Issue types of a project with the statuses each can be in (workflow-scoped). */
export type IssueTypeWithStatus = Named & { subtask: boolean; statuses: Status[] }
export const fetchProjectStatuses = (project: string) =>
  jira<IssueTypeWithStatus[]>(`rest/api/3/project/${encodeURIComponent(project)}/statuses`)

// --- Moving issues between projects ----------------------------------------

import type { MovePayload } from './move'

export const bulkMove = (payload: MovePayload) =>
  jira<{ taskId: string }>('rest/api/3/bulk/issues/move', { method: 'POST', body: JSON.stringify(payload) })
export type BulkTask = {
  taskId: string
  status: 'ENQUEUED' | 'RUNNING' | 'COMPLETE' | 'FAILED' | 'CANCEL_REQUESTED' | 'CANCELLED' | 'DEAD'
  progressPercent?: number
  processedAccessibleIssues?: number[]
  failedAccessibleIssues?: Record<string, string[]>
  invalidOrInaccessibleIssueCount?: number
  totalIssueCount?: number
}
export const fetchBulkTask = (taskId: string) => jira<BulkTask>(`rest/api/3/bulk/queue/${taskId}`)

/** Issues by key, with the list's fields (keys in chunks of 50). */
export async function fetchByKeys(keys: string[], sprintField?: string): Promise<Issue[]> {
  const out: Issue[] = []
  for (let i = 0; i < keys.length; i += 50) {
    let token: string | undefined
    do {
      const page = await search(`key in (${keys.slice(i, i + 50).join(', ')})`, sprintField, token)
      out.push(...page.issues)
      token = page.isLast ? undefined : page.nextPageToken
    } while (token)
  }
  return out
}

/** All non-subtask children of the given parents, every page (parents in chunks of 50). */
export async function fetchChildren(parentKeys: string[], maxIssues = 2000): Promise<Issue[]> {
  const out: Issue[] = []
  for (let i = 0; i < parentKeys.length && out.length < maxIssues; i += 50) {
    let token: string | undefined
    do {
      const page = await search(`parent in (${parentKeys.slice(i, i + 50).join(', ')})`, undefined, token)
      out.push(...page.issues.filter((c) => !c.fields.issuetype.subtask))
      token = page.isLast ? undefined : page.nextPageToken
    } while (token && out.length < maxIssues)
  }
  return out
}

/** How many of `keys` have a value in each of `fieldIds` (100 keys per search). */
export async function fieldUsage(keys: string[], fieldIds: string[]): Promise<Record<string, number>> {
  const used: Record<string, number> = {}
  if (!fieldIds.length) return used
  for (let i = 0; i < keys.length; i += 100) {
    const page = await jira<SearchPage>('rest/api/3/search/jql', {
      method: 'POST',
      body: JSON.stringify({ jql: `key in (${keys.slice(i, i + 100).join(', ')})`, fields: fieldIds, maxResults: 100 }),
    })
    for (const issue of page.issues) for (const f of fieldIds) {
      const v = issue.fields?.[f] // some issue kinds come back without fields
      if (v != null && !(Array.isArray(v) && v.length === 0) && v !== '') used[f] = (used[f] ?? 0) + 1
    }
  }
  return used
}

// --- Phase 3: field editing and creation ---------------------------------

import type { FieldMeta, Payload } from './fields'

export const fetchEditMeta = (key: string) => jira<{ fields: Record<string, FieldMeta> }>(`rest/api/3/issue/${key}/editmeta`)
export const updateIssue = (key: string, body: Payload) => jira<void>(`rest/api/3/issue/${key}`, { method: 'PUT', body: JSON.stringify(body) })

export type CreateIssueType = Named & { subtask: boolean; hierarchyLevel?: number }
export const fetchCreateTypes = (project: string) =>
  jira<{ issueTypes: CreateIssueType[] }>(`rest/api/3/issue/createmeta/${encodeURIComponent(project)}/issuetypes?maxResults=100`)
export const fetchCreateFields = (project: string, issueTypeId: string) =>
  jira<{ fields: (FieldMeta & { fieldId: string })[] }>(`rest/api/3/issue/createmeta/${encodeURIComponent(project)}/issuetypes/${issueTypeId}?maxResults=200`)
export const createIssue = (fields: Record<string, unknown>) =>
  jira<{ id: string; key: string }>('rest/api/3/issue', { method: 'POST', body: JSON.stringify({ fields }) })

/** People who are assigned issues in the given projects (most recently updated first, up to `maxIssues`). */
export async function fetchActiveAssignees(projects: string[], maxIssues = 500): Promise<User[]> {
  if (!projects.length) return []
  const jql = `project in (${projects.map((p) => `"${p}"`).join(', ')}) AND assignee is not EMPTY AND updated >= -365d ORDER BY updated DESC`
  const seen = new Map<string, User>()
  let nextPageToken: string | undefined
  for (let fetched = 0; fetched < maxIssues; ) {
    const page = await jira<SearchPage>('rest/api/3/search/jql', {
      method: 'POST',
      body: JSON.stringify({ jql, maxResults: 100, nextPageToken, fields: ['assignee'] }),
    })
    for (const i of page.issues) {
      const a = i.fields.assignee
      if (a && isActiveHuman(a)) seen.set(a.accountId, a)
    }
    fetched += page.issues.length
    if (page.isLast || !page.nextPageToken || page.issues.length === 0) break
    nextPageToken = page.nextPageToken
  }
  return [...seen.values()].sort((a, b) => a.displayName.localeCompare(b.displayName))
}

/** Real, non-deactivated people (drops apps/bots and disabled accounts). */
export const isActiveHuman = (u: User) => u.active !== false && (u.accountType ?? 'atlassian') === 'atlassian'

/** Splits `assignable` into people who are also in `active` (first) and the rest, for optgroup rendering.
 *  Suspended accounts keep `active: true` on issues but are absent from the assignable list, so the
 *  intersection drops them. While `assignable` is still empty (loading) `active` is shown as-is. */
export function splitActive(assignable: User[], active: User[]): { active: User[]; others: User[] } {
  const assignableIds = new Set(assignable.map((u) => u.accountId))
  const shown = assignable.length ? active.filter((u) => assignableIds.has(u.accountId)) : active
  const activeIds = new Set(shown.map((u) => u.accountId))
  return { active: shown, others: assignable.filter((u) => !activeIds.has(u.accountId) && isActiveHuman(u)) }
}

// --- Board ---------------------------------------------------------------

export type Board = { id: number; name: string; type: string; location?: { projectKey?: string; projectName?: string } }
export type BoardConfig = {
  id: number
  name: string
  type: string
  columnConfig: { columns: { name: string; statuses: { id: string }[] }[] }
  filter?: { id: string }
  estimation?: { type: string; field?: { fieldId: string; displayName: string } }
}

export async function fetchBoards(): Promise<Board[]> {
  const out: Board[] = []
  for (let startAt = 0; ; startAt += 50) {
    const page = await jira<{ values: Board[]; isLast: boolean }>(`rest/agile/1.0/board?startAt=${startAt}&maxResults=50`)
    out.push(...page.values)
    if (page.isLast || page.values.length === 0) break
  }
  return out.sort((a, b) => (a.location?.projectKey ?? '').localeCompare(b.location?.projectKey ?? '') || a.name.localeCompare(b.name))
}

export const fetchBoardConfig = (boardId: number) => jira<BoardConfig>(`rest/agile/1.0/board/${boardId}/configuration`)

/** Sprints of a board; [] when the board has no sprint support (kanban). */
export const fetchBoardSprints = (boardId: number) =>
  fetchSprints(boardId).then((r) => r.values).catch((e) => (e instanceof JiraError && e.status === 400 ? [] : Promise.reject(e)))

/** Issues on a board (rank order): the given sprint's, or for boards without sprints everything not done long ago. */
export async function fetchBoardIssues(boardId: number, sprintId: number | null, sprintField: string | undefined, accountField?: string, maxIssues = 500): Promise<Issue[]> {
  const fields = [...BASE_FIELDS, 'components', sprintField, accountField].filter(Boolean).join(',')
  const base = sprintId
    ? `rest/agile/1.0/board/${boardId}/sprint/${sprintId}/issue?fields=${fields}`
    : `rest/agile/1.0/board/${boardId}/issue?fields=${fields}&jql=${encodeURIComponent('statusCategory != Done OR resolved >= -14d')}`
  const out: Issue[] = []
  for (let startAt = 0; startAt < maxIssues; startAt += 100) {
    const page = await jira<{ issues: Issue[]; total?: number }>(`${base}&startAt=${startAt}&maxResults=100`)
    out.push(...page.issues)
    if (page.issues.length < 100) break
  }
  return out
}

// --- Reports -------------------------------------------------------------

/** The board's most recent closed sprints, oldest first. */
export async function fetchClosedSprints(boardId: number, n: number): Promise<Sprint[]> {
  const all: Sprint[] = []
  for (let startAt = 0; ; startAt += 50) {
    const page = await jira<{ values: Sprint[]; isLast: boolean }>(`rest/agile/1.0/board/${boardId}/sprint?state=closed&startAt=${startAt}&maxResults=50`)
    all.push(...page.values)
    if (page.isLast || page.values.length === 0) break
  }
  return all.filter((s) => s.startDate && (s.completeDate || s.endDate)).sort((a, b) => a.startDate!.localeCompare(b.startDate!)).slice(-n)
}

/** All issues listing any of the sprints, with just the fields reports need. */
export async function fetchSprintIssues(sprintIds: number[], fields: string[], maxIssues = 2000): Promise<Issue[]> {
  if (!sprintIds.length) return []
  const out: Issue[] = []
  let nextPageToken: string | undefined
  while (out.length < maxIssues) {
    const page = await jira<SearchPage>('rest/api/3/search/jql', {
      method: 'POST',
      body: JSON.stringify({ jql: `sprint in (${sprintIds.join(', ')}) ORDER BY created ASC`, maxResults: 100, nextPageToken, fields }),
    })
    out.push(...page.issues)
    if (page.isLast || !page.nextPageToken || page.issues.length === 0) break
    nextPageToken = page.nextPageToken
  }
  return out
}

/** Issues in the projects resolved within the last `weeks` weeks, with just the fields reports need. */
export async function fetchResolvedSince(projects: string[], weeks: number, fields: string[], maxIssues = 3000): Promise<Issue[]> {
  if (!projects.length) return []
  const jql = `project in (${projects.map((p) => `"${p}"`).join(', ')}) AND resolutiondate >= -${weeks}w ORDER BY resolutiondate ASC`
  const out: Issue[] = []
  let nextPageToken: string | undefined
  while (out.length < maxIssues) {
    const page = await jira<SearchPage>('rest/api/3/search/jql', { method: 'POST', body: JSON.stringify({ jql, maxResults: 100, nextPageToken, fields }) })
    out.push(...page.issues)
    if (page.isLast || !page.nextPageToken || page.issues.length === 0) break
    nextPageToken = page.nextPageToken
  }
  return out
}

// --- Timeline -----------------------------------------------------------------

async function searchAll(jql: string, fields: string[], maxIssues = 2000): Promise<Issue[]> {
  const out: Issue[] = []
  let nextPageToken: string | undefined
  while (out.length < maxIssues) {
    const page = await jira<SearchPage>('rest/api/3/search/jql', { method: 'POST', body: JSON.stringify({ jql, maxResults: 100, nextPageToken, fields }) })
    out.push(...page.issues)
    if (page.isLast || !page.nextPageToken || page.issues.length === 0) break
    nextPageToken = page.nextPageToken
  }
  return out
}

/** Open epics of the projects in rank order, and their child issues (subtasks left out), with the
 *  fields the timeline draws: dates, sprints, status. */
export async function fetchTimeline(projects: string[], fields: string[]): Promise<{ epics: Issue[]; children: Issue[] }> {
  if (!projects.length) return { epics: [], children: [] }
  const epics = await searchAll(`project in (${projects.map((p) => `"${p}"`).join(', ')}) AND issuetype = Epic AND resolution is EMPTY ORDER BY Rank ASC`, fields)
  const children: Issue[] = []
  for (let i = 0; i < epics.length; i += 50) {
    const keys = epics.slice(i, i + 50).map((e) => e.key).join(', ')
    children.push(...(await searchAll(`parent in (${keys}) ORDER BY Rank ASC`, fields)).filter((c) => !c.fields.issuetype.subtask))
  }
  return { epics, children }
}
