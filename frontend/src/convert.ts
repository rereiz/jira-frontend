/** Plans turning subtasks into a standard issue type: a Jira bulk move into the project they are already in,
 *  with the new type as target. They leave their parent story (a standard issue can't sit under one) and go
 *  under that story's epic instead, when it has one. */
import type { Issue, IssueTypeWithStatus, Sprint } from './api'
import type { MovePayload } from './move'

export type ConvertPlan = { payloads: MovePayload[]; skipped: { key: string; reason: string }[] }

/** Each subtask's status goes to the target type's status with the same id, else the same name, else the
 *  first one in the same category; a subtask with none of those is skipped. `epicOf`: subtask key → id of
 *  its story's epic. Jira takes one target parent per request, so each epic gets its own. */
export function planConvert(issues: Issue[], project: string, target: IssueTypeWithStatus, notify: boolean, epicOf: Record<string, string> = {}): ConvertPlan {
  const skipped: ConvertPlan['skipped'] = []
  const groups = new Map<string, { keys: string[]; statuses: Record<string, string[]> }>()
  for (const i of issues) {
    if (!i.fields.issuetype.subtask) { skipped.push({ key: i.key, reason: 'not a subtask' }); continue }
    if (i.fields.project.key !== project) { skipped.push({ key: i.key, reason: `not in ${project}` }); continue }
    const s = i.fields.status
    const to = target.statuses.find((t) => t.id === s.id)
      ?? target.statuses.find((t) => t.name.toLowerCase() === s.name.toLowerCase())
      ?? target.statuses.find((t) => t.statusCategory.key === s.statusCategory.key)
    if (!to) { skipped.push({ key: i.key, reason: `no status like ${s.name} for ${target.name}` }); continue }
    const key = [project, target.id, ...(epicOf[i.key] ? [epicOf[i.key]] : [])].join(',')
    const g = groups.get(key) ?? { keys: [], statuses: {} }
    if (!(g.statuses[to.id] ??= []).includes(s.id)) g.statuses[to.id].push(s.id)
    g.keys.push(i.key)
    groups.set(key, g)
  }
  const payloads = [...groups].map(([key, g]): MovePayload => ({
    sendBulkNotification: notify,
    targetToSourcesMapping: {
      [key]: {
        issueIdsOrKeys: g.keys,
        inferClassificationDefaults: true, inferFieldDefaults: true, inferStatusDefaults: false, inferSubtaskTypeDefault: false,
        targetStatus: [{ statuses: g.statuses }],
      },
    },
  }))
  return { payloads, skipped }
}

/** Sprint id → converted subtasks to put in it: each one that isn't done goes into its story's open sprint
 *  (the active one, else the first future one), so it stays on the board. Stories in no open sprint add nothing,
 *  nor do subtasks already in that sprint (Jira usually keeps it through the conversion). */
export function sprintMoves(subtasks: Issue[], stories: Issue[], sprintField: string): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const i of subtasks) {
    if (i.fields.status.statusCategory.key === 'done') continue
    const sprints = ((stories.find((s) => s.key === i.fields.parent?.key)?.fields[sprintField] as Sprint[] | null) ?? [])
    const open = sprints.find((s) => s.state === 'active') ?? sprints.find((s) => s.state === 'future')
    const own = (i.fields[sprintField] as Sprint[] | null) ?? []
    if (open && !own.some((s) => s.id === open.id)) (out[open.id] ??= []).push(i.key)
  }
  return out
}
