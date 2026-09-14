import { useState } from 'react'
import type { Issue, RankPlan, Sprint } from '../api'

export type GroupBy = 'none' | 'status' | 'sprint' | 'epic'
export const GROUP_LABELS: Record<GroupBy, string> = { none: 'No grouping', status: 'Status category', sprint: 'Sprint', epic: 'Epic' }

export function currentSprint(issue: Issue, sprintField?: string): Sprint | undefined {
  const sprints = sprintField ? (issue.fields[sprintField] as Sprint[] | null) : null
  return sprints?.find((s) => s.state === 'active') ?? sprints?.at(-1)
}

export type Group = { name: string; key?: string; issues: Issue[] }

/** Groups issues; for epic grouping, `epicOrder` (epic keys by rank) orders the groups, unknown epics after, "No epic" last. */
export function groupIssues(issues: Issue[], groupBy: GroupBy, sprintField?: string, epicOrder: string[] = []): Group[] {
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

type Props = {
  groups: Group[]
  selectedKey: string | null
  onSelect: (key: string) => void
  sprintField?: string
  site: string
  canRank: boolean
  onRank: (keys: string[], plan: RankPlan) => void
  selected: Set<string>
  onToggle: (key: string) => void
  onToggleAll: () => void
}

type Drag = { kind: 'issue' | 'epic'; key: string; group: string }

export default function ResultList({ groups, selectedKey, onSelect, sprintField, site, canRank, onRank, selected, onToggle, onToggleAll }: Props) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [drag, setDrag] = useState<Drag | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const toggle = (name: string) => {
    const next = new Set(collapsed)
    next.has(name) ? next.delete(name) : next.add(name)
    setCollapsed(next)
  }

  const epicKeys = groups.map((g) => g.key).filter((k): k is string => !!k)
  const canDropOn = (target: Drag) => drag !== null && drag.kind === target.kind && drag.group === target.group && drag.key !== target.key
  const dragProps = (target: Drag, keys: string[]) =>
    canRank
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => {
            e.dataTransfer.setData('text/plain', target.key) // Firefox refuses to start a drag without data
            e.dataTransfer.effectAllowed = 'move'
            setDrag(target)
          },
          onDragEnd: () => { setDrag(null); setOver(null) },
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
        }
      : {}
  const cls = (...parts: (string | false | null | undefined)[]) => parts.filter(Boolean).join(' ')

  return (
    <table className="results">
      <thead>
        <tr>
          <th className="check"><input type="checkbox" title="Select all loaded" checked={selected.size > 0 && groups.every((g) => g.issues.every((i) => selected.has(i.key)))} onChange={onToggleAll} /></th>
          <th>Key</th><th>Summary</th><th>Status</th><th>Assignee</th><th>Pri</th><th>Labels</th><th>Sprint</th><th>Updated</th>
        </tr>
      </thead>
      {groups.map((g) => (
        <tbody key={g.name}>
          {g.name && (
            <tr
              className={cls('group', over === g.key && 'drop-target')}
              onClick={() => toggle(g.name)}
              {...(g.key ? dragProps({ kind: 'epic', key: g.key, group: 'epics' }, epicKeys) : {})}
            >
              <td colSpan={9}>{collapsed.has(g.name) ? '▸' : '▾'} {g.name} <span className="muted">({g.issues.length})</span></td>
            </tr>
          )}
          {!collapsed.has(g.name) && g.issues.map((i) => {
            const f = i.fields
            return (
              <tr
                key={i.key}
                className={cls(i.key === selectedKey && 'selected', selected.has(i.key) && 'checked', over === i.key && 'drop-target')}
                onClick={() => onSelect(i.key)}
                data-key={i.key}
                {...dragProps({ kind: 'issue', key: i.key, group: g.name }, g.issues.map((x) => x.key))}
              >
                <td className="check" onClick={(e) => e.stopPropagation()}>
                  <input type="checkbox" checked={selected.has(i.key)} onChange={() => onToggle(i.key)} />
                </td>
                <td className="key">
                  {f.issuetype.iconUrl && <img src={f.issuetype.iconUrl} alt={f.issuetype.name} title={f.issuetype.name} />}
                  <a href={`${site}/browse/${i.key}`} target="_blank" rel="noreferrer" draggable={false} onClick={(e) => e.stopPropagation()}>{i.key}</a>
                </td>
                <td className="summary">{f.summary}{f.parent && <span className="muted"> · {f.parent.fields.summary}</span>}</td>
                <td><span className={`status ${f.status.statusCategory.key}`}>{f.status.name}</span></td>
                <td>{f.assignee ? <span className="avatar" title={f.assignee.displayName}>{initials(f.assignee.displayName)}</span> : <span className="muted">—</span>}</td>
                <td>{f.priority?.iconUrl ? <img src={f.priority.iconUrl} alt={f.priority.name} title={f.priority.name} /> : f.priority?.name}</td>
                <td className="labels">{f.labels.map((l) => <span key={l} className="label">{l}</span>)}</td>
                <td className="muted">{currentSprint(i, sprintField)?.name}</td>
                <td className="muted" title={new Date(f.updated).toLocaleString()}>{ago(f.updated)}</td>
              </tr>
            )
          })}
        </tbody>
      ))}
    </table>
  )
}
