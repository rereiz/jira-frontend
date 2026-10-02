/** Plans a Jira bulk move (POST bulk/issues/move) of selected issues into another project.
 *  Parents move before their children so the parent link can be kept: a child's request names its
 *  parent by id, which survives the parent's move. Subtasks travel in their parent's request
 *  under a target key without a parent ("<project>,<subtask type>"), so they keep the parent they have.
 *  What Jira told us along the way:
 *  - "All the subtasks of issue X needs to have a valid mapping": a parent can't move without them.
 *  - "You can't choose issue N as the parent of the subtasks": naming a parent that is not yet in the
 *    target project fails, so the subtask key must not name one while the parent moves too.
 *  - "You must provide a target status mapping … for target group <project>:<subtask type>": letting
 *    Jira infer subtasks (inferSubtaskTypeDefault) leaves no way to map their statuses. */
import type { Issue } from './api'

type Named = { id: string; name: string }

export type MoveMapping = {
  issueIdsOrKeys: string[]
  inferClassificationDefaults: true
  inferFieldDefaults: true // keep existing field values
  inferStatusDefaults: false // we always say where each status goes
  // false: subtasks get their own requests once their parent has moved. With true, Jira forms an implicit
  // subtask group that then needs a status mapping we may not give ("You must provide a target status
  // mapping … for target group QBD:<subtask type>").
  inferSubtaskTypeDefault: false
  targetStatus: { statuses: Record<string, string[]> }[]
}
export type MovePayload = { sendBulkNotification: boolean; targetToSourcesMapping: Record<string, MoveMapping> }

export type MovePlan = {
  /** Requests to send, phase by phase; a phase starts once the previous one has finished. */
  phases: MovePayload[][]
  skipped: { key: string; reason: string }[]
  /** Moved issues whose parent stays behind: they arrive without a parent. */
  droppedParent: string[]
  /** Issues that will move, subtasks included. */
  moving: number
  /** Source type and status ids with no target yet; nothing is planned until both are empty. */
  missing: { types: string[]; statuses: string[] }
}

/** Source id → target id for every source whose name matches a target name, ignoring case. */
export function defaultMap(sources: Named[], targets: Named[]): Record<string, string> {
  const byName = new Map(targets.map((t) => [t.name.trim().toLowerCase(), t.id]))
  return Object.fromEntries(sources.flatMap((s) => { const t = byName.get(s.name.trim().toLowerCase()); return t ? [[s.id, t]] : [] }))
}

type Input = {
  issues: Issue[]
  target: string // project key
  typeMap: Record<string, string> // source issue type id → target issue type id
  statusMap: Record<string, string> // source status id → target status id
  subtaskType: string // target subtask issue type id
  notify: boolean
  limit?: number // issues per request, subtasks included (Jira allows 1000)
}

export function planMove({ issues, target, typeMap, statusMap, subtaskType, notify, limit = 500 }: Input): MovePlan {
  const skipped: MovePlan['skipped'] = [], droppedParent: string[] = []
  const selected = new Set(issues.map((i) => i.key))
  // Selected subtasks whose parent is already in the target (e.g. left behind by an interrupted move) go on
  // their own afterwards, one request per parent; other subtasks travel with their parent.
  const subJobs = new Map<string, { key: string; status: string }[]>()
  const addSubs = (parentId: string, subs: { key: string; status: string }[]) => {
    const list = subJobs.get(parentId) ?? []
    for (const s of subs) if (!list.some((x) => x.key === s.key)) list.push(s)
    if (list.length) subJobs.set(parentId, list)
  }
  const movable = issues.filter((i) => {
    if (i.fields.project.key === target) { skipped.push({ key: i.key, reason: `already in ${target}` }); return false }
    if (i.fields.issuetype.subtask) {
      const p = i.fields.parent
      if (p?.key.startsWith(`${target}-`)) addSubs(p.id, [{ key: i.key, status: i.fields.status.id }])
      else skipped.push({ key: i.key, reason: p && selected.has(p.key) ? 'moves with its parent' : 'subtask: select its parent to move it' })
      return false
    }
    return true
  })
  const subsOf = (i: Issue) => (i.fields.subtasks ?? []).map((s) => ({ key: s.key, status: s.fields.status.id }))
  const subs = [...[...subJobs.values()].flat(), ...movable.flatMap(subsOf)]
  const missing = {
    types: [...new Set(movable.map((i) => i.fields.issuetype.id))].filter((t) => !typeMap[t])
      .concat(!subtaskType && subs.length ? ['subtask'] : []),
    statuses: [...new Set([...movable.map((i) => i.fields.status.id), ...subs.map((s) => s.status)])].filter((s) => !statusMap[s]),
  }
  const moving = movable.length + subs.length
  // A parent is kept when it moves too or is already in the target project.
  const byKey = new Map(movable.map((i) => [i.key, i]))
  const keepsParent = (i: Issue) => !!i.fields.parent && (byKey.has(i.fields.parent.key) || i.fields.parent.key.startsWith(`${target}-`))
  for (const i of movable) if (i.fields.parent && !keepsParent(i)) droppedParent.push(i.key)
  if (missing.types.length || missing.statuses.length) return { phases: [], skipped, droppedParent, moving, missing }

  // Depth within the selection: an issue moves one phase after its selected parent.
  const depth = new Map<string, number>()
  const depthOf = (i: Issue, seen = new Set<string>()): number => {
    if (depth.has(i.key)) return depth.get(i.key)!
    const p = i.fields.parent && byKey.get(i.fields.parent.key)
    const d = p && !seen.has(p.key) ? depthOf(p, seen.add(i.key)) + 1 : 0
    depth.set(i.key, d)
    return d
  }

  // Mapping key per issue: target project, target type and, if it keeps one, the parent's id.
  const groups: Map<string, Issue[]>[] = []
  for (const i of movable) {
    const key = [target, typeMap[i.fields.issuetype.id], ...(keepsParent(i) ? [i.fields.parent!.id] : [])].join(',')
    const d = depthOf(i)
    const phase = (groups[d] ??= new Map())
    phase.set(key, [...(phase.get(key) ?? []), i])
  }

  const mapping = (keys: string[], statusIds: string[]): MoveMapping => {
    const statuses: Record<string, string[]> = {}
    for (const s of new Set(statusIds)) (statuses[statusMap[s]] ??= []).push(s)
    return {
      issueIdsOrKeys: keys,
      inferClassificationDefaults: true, inferFieldDefaults: true, inferStatusDefaults: false, inferSubtaskTypeDefault: false,
      targetStatus: [{ statuses }],
    }
  }
  // One target per request: Jira rejects a request with more than one target project, type and parent
  // ("You can only move issues to a single target project, issue type, and parent issue").
  // A target with more than `limit` issues is split over several requests.
  // Subtasks don't count as a second target. A target with more than `limit` issues (subtasks included)
  // is split over several requests.
  const subKey = `${target},${subtaskType}`
  const request = (key: string, list: Issue[]): MovePayload => {
    const m: Record<string, MoveMapping> = { [key]: mapping(list.map((i) => i.key), list.map((i) => i.fields.status.id)) }
    const s = list.flatMap(subsOf)
    if (s.length) m[subKey] = mapping(s.map((x) => x.key), s.map((x) => x.status))
    return { sendBulkNotification: notify, targetToSourcesMapping: m }
  }
  const size = (i: Issue) => 1 + (i.fields.subtasks?.length ?? 0)
  const phases = groups.filter(Boolean).map((phase) => [...phase].flatMap(([key, list]) => {
    const out: MovePayload[] = []
    for (let start = 0; start < list.length;) {
      let end = start, n = 0
      while (end < list.length && (n + size(list[end]) <= limit || end === start)) n += size(list[end++])
      out.push(request(key, list.slice(start, end)))
      start = end
    }
    return out
  }))
  if (subJobs.size) phases.push([...subJobs].map(([parentId, list]) => ({
    sendBulkNotification: notify,
    targetToSourcesMapping: { [`${subKey},${parentId}`]: mapping(list.map((x) => x.key), list.map((x) => x.status)) },
  })))
  return { phases, skipped, droppedParent, moving, missing }
}

export type MoveProgress = { request: number; requests: number; percent: number }
export type MoveResult = { moved: number; failed: { id: string; errors: string[] }[]; errors: string[] }
type Task = { status: string; progressPercent?: number; processedAccessibleIssues?: number[]; failedAccessibleIssues?: Record<string, string[]>; invalidOrInaccessibleIssueCount?: number }
type Deps = { submit: (p: MovePayload) => Promise<{ taskId: string }>; poll: (taskId: string) => Promise<Task>; sleep?: (ms: number) => Promise<void> }

/** Sends the plan's requests in order, waiting for each Jira task to finish before the next, so a phase's
 *  parents are in place before their children move. Stops at the first request Jira rejects or fails. */
export async function runMove(phases: MovePayload[][], { submit, poll, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }: Deps, onProgress: (p: MoveProgress) => void): Promise<MoveResult> {
  const all = phases.flat()
  const result: MoveResult = { moved: 0, failed: [], errors: [] }
  for (const [n, payload] of all.entries()) {
    onProgress({ request: n + 1, requests: all.length, percent: 0 })
    let task: Task
    try {
      const { taskId } = await submit(payload)
      do {
        await sleep(1500)
        task = await poll(taskId)
        onProgress({ request: n + 1, requests: all.length, percent: task.progressPercent ?? 0 })
      } while (task.status === 'ENQUEUED' || task.status === 'RUNNING' || task.status === 'CANCEL_REQUESTED')
    } catch (e) {
      result.errors.push(e instanceof Error ? e.message : String(e))
      return result
    }
    result.moved += task.processedAccessibleIssues?.length ?? 0
    for (const [id, errors] of Object.entries(task.failedAccessibleIssues ?? {})) result.failed.push({ id, errors })
    if (task.invalidOrInaccessibleIssueCount) result.errors.push(`${task.invalidOrInaccessibleIssueCount} issues were invalid or not accessible`)
    if (task.status !== 'COMPLETE') { result.errors.push(`Jira reported the move as ${task.status}`); return result }
  }
  return result
}

/** Children of the selected parents that are not selected and not yet in the target. Jira removes their
 *  parent link the moment the parent moves (a child can't have a parent in another project), so they must
 *  be added to the move or knowingly left behind. Subtasks are excluded: they always travel with their parent. */
export function strandedChildren(selected: Issue[], children: Issue[], target: string): Issue[] {
  const moving = new Set(selected.filter((i) => i.fields.project.key !== target).map((i) => i.key))
  const picked = new Set(selected.map((i) => i.key))
  return children.filter((c) => !c.fields.issuetype.subtask && !picked.has(c.key) && c.fields.project.key !== target && !!c.fields.parent && moving.has(c.fields.parent.key))
}

/** Selected subtasks whose parent is not selected and not yet in the target. A subtask can only move with
 *  its parent, so these are skipped unless their parents are added to the move. */
export function subtasksWithoutParent(selected: Issue[], target: string): Issue[] {
  return withoutParent(selected, target).filter((i) => i.fields.issuetype.subtask)
}

/** Selected standard tickets (e.g. stories in an epic) whose parent is not selected and not yet in the
 *  target: they arrive without a parent unless the parent is added to the move. */
export function ticketsWithoutParent(selected: Issue[], target: string): Issue[] {
  return withoutParent(selected, target).filter((i) => !i.fields.issuetype.subtask)
}

function withoutParent(selected: Issue[], target: string): Issue[] {
  const picked = new Set(selected.map((i) => i.key))
  return selected.filter((i) => i.fields.project.key !== target && !!i.fields.parent
    && !picked.has(i.fields.parent.key) && !i.fields.parent.key.startsWith(`${target}-`))
}
