import { useState } from 'react'
import type { Issue, RankPlan, Sprint } from '../api'
import type { ChildCount } from '../epiclist'
import { copyText } from '../prompt'

export type GroupBy = 'none' | 'status' | 'sprint' | 'epic'
export const GROUP_LABELS: Record<GroupBy, string> = { none: 'No grouping', status: 'Status category', sprint: 'Sprint', epic: 'Epic' }

export function currentSprint(issue: Issue, sprintField?: string): Sprint | undefined {
  const sprints = sprintField ? (issue.fields[sprintField] as Sprint[] | null) : null
  return sprints?.find((s) => s.state === 'active') ?? sprints?.at(-1)
}

/** `depth` is each issue's nesting level within the group: 0 for top rows, 1 under a listed parent, and so on. */
export type Group = { name: string; key?: string; issues: Issue[]; depth?: Map<string, number> }

/** Reorders so every issue whose parent is also listed sits right after that parent (recursively). Top-level
 *  rows and siblings keep their original order; issues with an unlisted parent stay where they were. */
export function nestIssues(issues: Issue[]): { issues: Issue[]; depth: Map<string, number> } {
  const listed = new Set(issues.map((i) => i.key))
  const children = new Map<string, Issue[]>()
  for (const i of issues) {
    const p = i.fields.parent?.key
    if (p && listed.has(p) && p !== i.key) children.set(p, [...(children.get(p) ?? []), i])
  }
  const out: Issue[] = [], depth = new Map<string, number>()
  const visit = (i: Issue, d: number) => {
    if (depth.has(i.key)) return // guards against a parent cycle
    out.push(i); depth.set(i.key, d)
    for (const c of children.get(i.key) ?? []) visit(c, d + 1)
  }
  for (const i of issues) if (!(i.fields.parent && listed.has(i.fields.parent.key))) visit(i, 0)
  for (const i of issues) visit(i, 0) // anything left only via a cycle
  return { issues: out, depth }
}

/** Number of nested rows below each parent in a nested group (parents only). */
export function descendantCounts(g: Group): Map<string, number> {
  const out = new Map<string, number>()
  const d = (i: Issue) => g.depth?.get(i.key) ?? 0
  g.issues.forEach((p, idx) => {
    let n = 0
    while (idx + n + 1 < g.issues.length && d(g.issues[idx + n + 1]) > d(p)) n++
    if (n) out.set(p.key, n)
  })
  return out
}

/** Rows of a nested group with everything below a collapsed parent left out. */
export function visibleIssues(g: Group, collapsed: Set<string>): Issue[] {
  const out: Issue[] = []
  let hideBelow = Infinity // depth of the collapsed parent currently hiding rows
  for (const i of g.issues) {
    const d = g.depth?.get(i.key) ?? 0
    if (d > hideBelow) continue
    hideBelow = collapsed.has(i.key) ? d : Infinity
    out.push(i)
  }
  return out
}

/** Groups issues; for epic grouping, `epicOrder` (epic keys by rank) orders the groups, unknown epics after, "No epic" last. */
export function groupIssues(issues: Issue[], groupBy: GroupBy, sprintField?: string, epicOrder: string[] = []): Group[] {
  return groupFlat(issues, groupBy, sprintField, epicOrder).map((g) => ({ ...g, ...nestIssues(g.issues) }))
}

function groupFlat(issues: Issue[], groupBy: GroupBy, sprintField?: string, epicOrder: string[] = []): Group[] {
  if (groupBy === 'none') return [{ name: '', issues }]
  const key = (i: Issue) =>
    groupBy === 'status' ? i.fields.status.statusCategory.name
    : groupBy === 'sprint' ? currentSprint(i, sprintField)?.name ?? 'No sprint'
    : i.fields.parent ? `${i.fields.parent.key} ${i.fields.parent.fields.summary}` : 'No epic'
  const groups = new Map<string, Group>()
  for (const i of issues) {
    const k = key(i)
    const g = groups.get(k) ?? { name: k, key: groupBy === 'epic' ? i.fields.parent?.key : undefined, issues: [] }
    g.issues.push(i)
    groups.set(k, g)
  }
  const out = [...groups.values()]
  if (groupBy !== 'epic') return out
  const pos = (g: Group) => (g.key ? (epicOrder.indexOf(g.key) + 1 || epicOrder.length + 1) : Infinity)
  return out.sort((a, b) => pos(a) - pos(b))
}

/** Where to rank item `from` so it lands at index `to` within `keys`. */
export function dropPlan(keys: string[], from: number, to: number): RankPlan | null {
  if (from === to || from < 0 || to < 0 || to >= keys.length) return null
  return to < from ? { before: keys[to] } : { after: keys[to] }
}

export function ago(iso: string): string {
  const s = (Date.now() - new Date(iso).getTime()) / 1000
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m`
  if (s < 86400) return `${Math.round(s / 3600)}h`
  if (s < 86400 * 30) return `${Math.round(s / 86400)}d`
  return new Date(iso).toLocaleDateString()
}

export const initials = (name: string) => name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase()

/** "done/total" subtask badge; renders nothing when the issue has no subtasks. */
export function SubtaskBadge({ issue }: { issue: Issue }) {
  const subs = issue.fields.subtasks ?? []
  if (!subs.length) return null
  const done = subs.filter((s) => s.fields.status.statusCategory.key === 'done').length
  return (
    <span className={done === subs.length ? 'subs done' : 'subs'} title={`${done} of ${subs.length} subtasks done`}>
      ⤷ {done}/{subs.length}
    </span>
  )
}

/** "done/total" badge for an epic's children, like the subtask badge; nothing until counted or when empty. */
export function ChildBadge({ count }: { count?: ChildCount }) {
  if (!count?.total) return null
  return (
    <span className={count.done === count.total ? 'subs done' : 'subs'} title={`${count.done} of ${count.total} child issues done`}>
      ⤷ {count.done}/{count.total}
    </span>
  )
}

/** Stable hue (one of 12) for a label name, case-insensitive so "SRE" and "sre" match. Read by `.label` via `--h`. */
export function labelHue(name: string): number {
  let h = 0
  for (const c of name.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return (h % 12) * 30
}
export const labelStyle = (name: string) => ({ '--h': labelHue(name) } as React.CSSProperties)

/** Up to `max` label chips on one line; the rest fold into a "+N" chip whose tooltip lists them. */
export function Labels({ labels, max = 3 }: { labels: string[]; max?: number }) {
  const shown = labels.slice(0, max), rest = labels.slice(max)
  return (
    <>
      {shown.map((l) => <span key={l} className="label" style={labelStyle(l)}>{l}</span>)}
      {rest.length > 0 && <span className="label more-labels" title={rest.join(', ')}>+{rest.length}</span>}
    </>
  )
}

type Props = {
  groups: Group[]
  selectedKey: string | null
  onSelect: (key: string) => void
  sprintField?: string
  site: string
  canRank: boolean
  onRank: (keys: string[], plan: RankPlan) => void
  promptFor: (key: string, summary: string) => string
  selected: Set<string>
  onToggle: (key: string) => void
  onToggleAll: () => void
  /** Parents whose nested children are hidden. */
  collapsedParents: Set<string>
  onToggleParent: (key: string) => void
  /** Done / total children of the epics in the list. */
  childCounts?: Map<string, ChildCount>
}

type Drag = { kind: 'issue' | 'epic'; key: string; group: string }

export default function ResultList({ groups, selectedKey, onSelect, sprintField, site, canRank, onRank, promptFor, selected, onToggle, onToggleAll, collapsedParents, onToggleParent, childCounts }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [drag, setDrag] = useState<Drag | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const copyPrompt = async (key: string, summary: string) => {
    await copyText(promptFor(key, summary))
    setCopiedKey(key)
    setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1200)
  }
  const toggle = (name: string) => {
    const next = new Set(collapsed)
    next.has(name) ? next.delete(name) : next.add(name)
    setCollapsed(next)
  }

  const epicKeys = groups.map((g) => g.key).filter((k): k is string => !!k)
  const canDropOn = (target: Drag) => drag !== null && drag.kind === target.kind && drag.group === target.group && drag.key !== target.key
  // Rows are always draggable: the drag carries the Claude Code prompt as text/plain, so dropping a row on a
  // terminal pastes it. Dropping inside the list re-ranks, but only while sorted by rank.
  const dragProps = (target: Drag, keys: string[], summary: string) => ({
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData('text/plain', promptFor(target.key, summary))
      e.dataTransfer.effectAllowed = 'copyMove'
      setDrag(target)
    },
    onDragEnd: () => { setDrag(null); setOver(null) },
    ...(canRank && {
      onDragOver: (e: React.DragEvent) => {
        if (canDropOn(target)) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; setOver(target.key) }
      },
      onDragLeave: () => setOver(null),
      onDrop: (e: React.DragEvent) => {
        e.preventDefault()
        if (!drag || !canDropOn(target)) return
        const plan = dropPlan(keys, keys.indexOf(drag.key), keys.indexOf(target.key))
        if (plan) onRank([drag.key], plan)
        setDrag(null); setOver(null)
      },
    }),
  })
  const cls = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

  return (
    <table className="results">
      <thead>
        <tr>
          <th className="check"><input type="checkbox" title="Select all loaded" checked={selected.size > 0 && groups.every((g) => g.issues.every((i) => selected.has(i.key)))} onChange={onToggleAll} /></th>
          <th>Key</th><th>Summary</th><th>Status</th><th>Assignee</th><th className="pri">Pri</th><th className="labels">Labels</th><th className="sprint">Sprint</th><th className="updated">Updated</th>
        </tr>
      </thead>
      {groups.map((g) => (
        <tbody key={g.name}>
          {g.name && (
            <tr
              className={cls('group', over === g.key && 'drop-target')}
              onClick={() => toggle(g.name)}
              {...(g.key ? dragProps({ kind: 'epic', key: g.key, group: 'epics' }, epicKeys, g.name.slice(g.key.length + 1)) : {})}
            >
              <td colSpan={9}><span className="chev">{collapsed.has(g.name) ? '▸' : '▾'}</span>{g.name} <span className="muted">({g.issues.length})</span></td>
            </tr>
          )}
          {!collapsed.has(g.name) && (() => {
            const counts = descendantCounts(g)
            const rows = visibleIssues(g, collapsedParents)
            return rows.map((i) => {
            const f = i.fields
            const depth = g.depth?.get(i.key) ?? 0
            const kids = counts.get(i.key) ?? 0
            const shut = kids > 0 && collapsedParents.has(i.key)
            return (
              <tr
                key={i.key}
                className={cls(i.key === selectedKey && 'selected', selected.has(i.key) && 'checked', over === i.key && 'drop-target')}
                onClick={() => onSelect(i.key)}
                data-key={i.key}
                {...dragProps({ kind: 'issue', key: i.key, group: g.name }, rows.map((x) => x.key), f.summary)}
              >
                <td className="check" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={selected.has(i.key)} onChange={() => onToggle(i.key)} />
                </td>
                <td className="key">
                  {f.issuetype.iconUrl && <img src={f.issuetype.iconUrl} alt={f.issuetype.name} title={f.issuetype.name} />}
                  <a href={`${site}/browse/${i.key}`} target="_blank" rel="noreferrer" draggable={false} onClick={(e) => e.stopPropagation()}>{i.key}</a>
                  <button
                    type="button"
                    className={copiedKey === i.key ? 'copy done' : 'copy'}
                    title="Copy Claude Code prompt for this ticket"
                    onClick={(e) => { e.stopPropagation(); copyPrompt(i.key, f.summary) }}
                  >
                    {copiedKey === i.key ? '✓ copied' : '⧉ prompt'}
                  </button>
                </td>
                <td className="summary" style={depth ? { paddingLeft: `${8 + depth * 20}px` } : undefined}>
                  {depth > 0 && <span className="nest" title={`Under ${f.parent?.key}`}>↳ </span>}
                  {kids > 0 && (
                    <button type="button" className="twisty" title={shut ? `Show ${kids} nested` : `Hide ${kids} nested`}
                      onClick={(e) => { e.stopPropagation(); onToggleParent(i.key) }}>{shut ? '▸' : '▾'}</button>
                  )}
                  {f.summary}{shut && <span className="muted"> · {kids} hidden</span>}{f.parent && depth === 0 && <span className="parent"> · {f.parent.fields.summary}</span>} <SubtaskBadge issue={i} /><ChildBadge count={childCounts?.get(i.key)} />
                </td>
                <td><span className={`status ${f.status.statusCategory.key}`}>{f.status.name}</span></td>
                <td>{f.assignee ? <span className="avatar" title={f.assignee.displayName}>{initials(f.assignee.displayName)}</span> : <span className="muted">—</span>}</td>
                <td className="pri">{f.priority?.iconUrl ? <img src={f.priority.iconUrl} alt={f.priority.name} title={f.priority.name} /> : f.priority?.name}</td>
                <td className="labels"><Labels labels={f.labels} /></td>
                <td className="sprint">{currentSprint(i, sprintField)?.name}</td>
                <td className="updated" title={new Date(f.updated).toLocaleString()}>{ago(f.updated)}</td>
              </tr>
            )
          })
          })()}
        </tbody>
      ))}
    </table>
  )
}
