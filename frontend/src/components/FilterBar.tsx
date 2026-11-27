import { useQuery } from '@tanstack/react-query'
import { useEffect, useState, type RefObject } from 'react'
import { accountField, assignableUsers, fetchAccounts, fetchActiveAssignees, fetchComponents, fetchProjectStatuses, splitActive, type Issue, type Meta, type Sprint } from '../api'
import { CATEGORY_NAMES, defaultFilter, type FilterState, type NegatableFilter, type OrderField, type StatusCategory } from '../jql'
import { epicsForLabels } from '../epiclist'
import type { SavedView } from '../views'
import MultiSelect, { type Option } from './MultiSelect'

type Props = {
  filter: FilterState
  onChange: (f: FilterState) => void
  meta: Meta
  jql: string
  bounded: boolean
  sprints: Sprint[]
  epics: Issue[]
  issues: Issue[] // currently loaded results, used to rank label suggestions
  views: SavedView[]
  onSaveView: (name: string) => void
  onDeleteView: (name: string) => void
  textRef: RefObject<HTMLInputElement | null>
}

const ORDER_FIELDS: OrderField[] = ['updated', 'created', 'priority', 'Rank', 'status', 'key']

/** Sort field + direction toggle; lives in the list toolbar next to grouping. */
export function SortControl({ filter, onChange }: { filter: FilterState; onChange: (f: FilterState) => void }) {
  const set = (orderBy: FilterState['orderBy']) => onChange({ ...filter, orderBy })
  return (
    <span className="sort">
      <select value={filter.orderBy.field} disabled={filter.raw !== null} onChange={(e) => set({ ...filter.orderBy, field: e.target.value as OrderField })}>
        {ORDER_FIELDS.map((f) => <option key={f} value={f}>Sort: {f}</option>)}
      </select>
      <button type="button" disabled={filter.raw !== null} title={filter.orderBy.dir === 'ASC' ? 'Ascending' : 'Descending'} onClick={() => set({ ...filter.orderBy, dir: filter.orderBy.dir === 'ASC' ? 'DESC' : 'ASC' })}>
        {filter.orderBy.dir === 'ASC' ? '↑' : '↓'}
      </button>
    </span>
  )
}

function uniqBy<T>(xs: T[], key: (x: T) => string): T[] {
  const seen = new Set<string>()
  return xs.filter((x) => !seen.has(key(x)) && seen.add(key(x)))
}

export default function FilterBar({ filter, onChange, meta, jql, bounded, sprints, epics, issues, views, onSaveView, onDeleteView, textRef }: Props) {
  const set = <K extends keyof FilterState>(k: K, v: FilterState[K]) => onChange({ ...filter, [k]: v })
  const negate = filter.negate ?? []
  const negProps = (f: NegatableFilter) => ({
    negated: negate.includes(f),
    onNegate: (on: boolean) => set('negate', on ? [...negate.filter((x) => x !== f), f] : negate.filter((x) => x !== f)),
  })
  const raw = filter.raw !== null

  const [text, setText] = useState(filter.text)
  useEffect(() => setText(filter.text), [filter.text])
  useEffect(() => {
    if (text === filter.text) return
    const t = setTimeout(() => set('text', text), 400)
    return () => clearTimeout(t)
  }, [text]) // eslint-disable-line react-hooks/exhaustive-deps

  const [jqlDraft, setJqlDraft] = useState(jql)
  useEffect(() => setJqlDraft(jql), [jql])
  const [showJql, setShowJql] = useState(() => localStorage.getItem('jira-front.showJql') === '1')
  const toggleJql = () => { setShowJql(!showJql); localStorage.setItem('jira-front.showJql', showJql ? '0' : '1') }
  const same = (a: FilterState, b: FilterState) => JSON.stringify(a) === JSON.stringify(b)
  const isDefault = same(filter, defaultFilter)

  // Assignee choices: people actually holding issues in the selected projects (or in the projects of the
  // loaded results when none is selected), then everyone else assignable in the first selected project.
  const assigneeProjects = filter.projects.length ? [...filter.projects].sort() : [...new Set(issues.map((i) => i.fields.project.key))].sort()
  const active = useQuery({
    queryKey: ['activeAssignees', assigneeProjects],
    queryFn: () => fetchActiveAssignees(assigneeProjects),
    enabled: assigneeProjects.length > 0,
    staleTime: 10 * 60_000,
  })
  const assignable = useQuery({
    queryKey: ['assignable', assigneeProjects[0]],
    queryFn: () => assignableUsers(assigneeProjects[0]),
    enabled: assigneeProjects.length > 0,
    staleTime: 10 * 60_000,
  })
  const people = splitActive(assignable.data ?? [], active.data ?? [])
  const allPeople = [...people.active, ...people.others]

  // Projects that appear in the current results come first; they are the ones you actually work in.
  const inResultProjects = new Set(issues.map((i) => i.fields.project.key))
  const projectOptions: Option[] = [...meta.projects]
    .sort((a, b) => Number(inResultProjects.has(b.key)) - Number(inResultProjects.has(a.key)) || a.key.localeCompare(b.key))
    .map((p) => ({ value: p.key, label: `${p.key} · ${p.name}` }))

  // Statuses and issue types scoped to the selected projects' workflows; all of Jira's when no project is selected.
  const projectMeta = useQuery({
    queryKey: ['projectStatuses', [...filter.projects].sort()],
    queryFn: async () => (await Promise.all(filter.projects.map(fetchProjectStatuses))).flat(),
    enabled: filter.projects.length > 0,
    staleTime: 10 * 60_000,
  })
  const scoped = filter.projects.length > 0 ? projectMeta.data : undefined
  const statuses = scoped ? scoped.flatMap((t) => t.statuses) : meta.statuses
  const issueTypes = scoped ?? meta.issueTypes
  const keepSelected = (opts: Option[], selected: string[], prefix = '') =>
    [...opts, ...selected.filter((v) => !opts.some((o) => o.value === v)).map((v) => ({ value: v, label: v.slice(prefix.length), group: 'Selected' }))]

  const statusOptions: Option[] = keepSelected(
    [
      ...(Object.keys(CATEGORY_NAMES) as StatusCategory[]).map((c) => ({ value: `cat:${c}`, label: `${CATEGORY_NAMES[c]} (category)`, group: 'Category' })),
      ...uniqBy(statuses, (s) => s.name).map((s) => ({ value: `st:${s.name}`, label: s.name, group: 'Status' })),
    ],
    filter.statuses.map((s) => `st:${s}`),
    'st:',
  )
  const statusSelected = [...filter.statusCategories.map((c) => `cat:${c}`), ...filter.statuses.map((s) => `st:${s}`)]
  const doneNames = new Set(meta.statuses.filter((s) => s.statusCategory.key === 'done').map((s) => s.name))
  const onStatus = (vals: string[]) => {
    const statusCategories = vals.filter((v) => v.startsWith('cat:')).map((v) => v.slice(4) as StatusCategory)
    const statuses = vals.filter((v) => v.startsWith('st:')).map((v) => v.slice(3))
    // "Unresolved" would hide every Done ticket, so drop it when a Done status or category is chosen (not when excluded).
    const wantsDone = !negate.includes('status') && (statusCategories.includes('done') || statuses.some((n) => doneNames.has(n)))
    onChange({ ...filter, statusCategories, statuses, unresolvedOnly: wantsDone ? false : filter.unresolvedOnly })
  }

  const typeOptions: Option[] = keepSelected(uniqBy(issueTypes, (t) => t.name).map((t) => ({ value: t.name, label: t.name })), filter.issueTypes)
  // One entry per label regardless of case (Jira keeps "SRE" and "sre" apart; the JQL matches all spellings).
  const inResults = new Set(issues.flatMap((i) => i.fields.labels.map((l) => l.toLowerCase())))
  const folded = [...new Map(meta.labels.map((l) => [l.toLowerCase(), l] as [string, string])).values()]
  const labelOptions: Option[] = keepSelected(
    [
      ...folded.filter((l) => inResults.has(l.toLowerCase())).map((l) => ({ value: l, label: l, group: 'In results' })),
      ...folded.filter((l) => !inResults.has(l.toLowerCase())).map((l) => ({ value: l, label: l, group: 'All labels' })),
    ],
    filter.labels,
  )
  // Saved views from before these two filters existed lack the keys.
  const selComponents = filter.components ?? []
  const selAccounts = filter.accounts ?? []
  const components = useQuery({ queryKey: ['components'], queryFn: fetchComponents, staleTime: 10 * 60_000 })
  const componentOptions: Option[] = keepSelected((components.data ?? []).map((c) => ({ value: c, label: c })), selComponents)
  const accountId = accountField(meta)?.id
  const accounts = useQuery({ queryKey: ['accounts', accountId], queryFn: () => fetchAccounts(accountId!), enabled: !!accountId, staleTime: 10 * 60_000 })
  const accountOptions: Option[] = keepSelected((accounts.data ?? []).map((a) => ({ value: a.id, label: a.name })), selAccounts)
  const epicOptions: Option[] = [
    { value: 'none', label: 'No epic', group: 'Special' },
    // Narrowed to epics carrying the chosen labels (or none of them with "is not"); chosen epics stay.
    ...epicsForLabels(epics, filter.labels, filter.labelsMode, negate.includes('labels'), filter.epics).map((e) => ({ value: e.key, label: `${e.key} · ${e.fields.summary}`, group: filter.labels.length ? 'Epics with these labels' : 'Epics' })),
    ...filter.epics.filter((k) => k !== 'none' && !epics.some((e) => e.key === k)).map((k) => ({ value: k, label: k, group: 'Epics' })),
  ]

  const assigneeValue = typeof filter.assignee === 'object' ? `u:${filter.assignee.accountId}` : filter.assignee
  const onAssignee = (v: string) => {
    if (v.startsWith('u:')) {
      const u = allPeople.find((u) => u.accountId === v.slice(2))
      if (u) set('assignee', { accountId: u.accountId, displayName: u.displayName })
    } else set('assignee', v as 'any' | 'me' | 'unassigned')
  }

  const sprintValue = typeof filter.sprint === 'object' ? `s:${filter.sprint.id}` : filter.sprint
  const onSprint = (v: string) => {
    if (v.startsWith('s:')) {
      const s = sprints.find((s) => s.id === Number(v.slice(2)))
      if (s) set('sprint', { id: s.id, name: s.name })
    } else set('sprint', v as 'any' | 'active' | 'future' | 'none')
  }

  const applyRaw = () => onChange({ ...filter, raw: jqlDraft })

  return (
    <div className="filterbar">
      <div className="views">
        <span className="views-title">Views</span>
        <button type="button" className={isDefault ? 'chip on' : 'chip'} onClick={() => onChange(defaultFilter)}>My work</button>
        {views.map((v) => (
          <span key={v.name} className={same(filter, v.filter) ? 'chip on' : 'chip'}>
            <button type="button" onClick={() => onChange(v.filter)}>{v.name}</button>
            <button type="button" className="x" title="Delete view" onClick={() => onDeleteView(v.name)}>×</button>
          </span>
        ))}
        <button type="button" className="link small" onClick={() => { const n = prompt('View name'); if (n) onSaveView(n) }}>Save current…</button>
        {meta.filters.length > 0 && (
          <select value="" onChange={(e) => { const f = meta.filters.find((f) => f.id === e.target.value); if (f) onChange({ ...defaultFilter, raw: f.jql }) }}>
            <option value="">Jira filters…</option>
            {meta.filters.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        )}
        <span className="grow" />
        {!isDefault && !raw && <button type="button" className="link small" onClick={() => onChange(defaultFilter)}>Reset filters</button>}
        <button type="button" className={showJql || raw ? 'link small on' : 'link small'} onClick={toggleJql} title="Show the generated JQL; edit it to run your own query">
          {showJql || raw ? 'Hide JQL' : 'Show JQL'}
        </button>
      </div>

      <fieldset className="controls" disabled={raw}>
        <select value={filter.involvement} className={filter.involvement !== 'mine' ? 'active' : ''} onChange={(e) => set('involvement', e.target.value as 'any' | 'mine')}>
          <option value="mine">Involving: me</option>
          <option value="any">Involving: anyone</option>
        </select>
        <select value={assigneeValue} className={filter.assignee !== 'any' ? 'active' : ''} onChange={(e) => onAssignee(e.target.value)}>
          <option value="any">Assignee: any</option>
          <option value="me">Assignee: me</option>
          <option value="unassigned">Assignee: unassigned</option>
          {typeof filter.assignee === 'object' && !allPeople.some((u) => u.accountId === (filter.assignee as { accountId: string }).accountId) && (
            <option value={assigneeValue}>{filter.assignee.displayName}</option>
          )}
          {people.active.length > 0 && (
            <optgroup label={`Active in ${assigneeProjects.join(', ')}`}>
              {people.active.map((u) => <option key={u.accountId} value={`u:${u.accountId}`}>{u.displayName}</option>)}
            </optgroup>
          )}
          {people.others.length > 0 && (
            <optgroup label="Other assignable">
              {people.others.map((u) => <option key={u.accountId} value={`u:${u.accountId}`}>{u.displayName}</option>)}
            </optgroup>
          )}
        </select>
        <MultiSelect label="Project" options={projectOptions} selected={filter.projects} onChange={(v) => set('projects', v)} />
        <MultiSelect label="Status" options={statusOptions} selected={statusSelected} onChange={onStatus} {...negProps('status')} />
        <MultiSelect label="Type" options={typeOptions} selected={filter.issueTypes} onChange={(v) => set('issueTypes', v)} {...negProps('issueTypes')} />
        <MultiSelect label="Epic" options={epicOptions} selected={filter.epics} onChange={(v) => set('epics', v)} {...negProps('epics')} />
        <select value={sprintValue} className={filter.sprint !== 'any' ? 'active' : ''} onChange={(e) => onSprint(e.target.value)}>
          <option value="any">Sprint: any</option>
          <option value="active">Sprint: active</option>
          <option value="future">Sprint: future</option>
          <option value="none">Sprint: none</option>
          {typeof filter.sprint === 'object' && !sprints.some((s) => s.id === (filter.sprint as { id: number }).id) && (
            <option value={sprintValue}>{filter.sprint.name}</option>
          )}
          {sprints.map((s) => <option key={s.id} value={`s:${s.id}`}>{s.name} ({s.state})</option>)}
        </select>
        <span className="labels">
          <MultiSelect label="Labels" options={labelOptions} selected={filter.labels} onChange={(v) => set('labels', v)} {...negProps('labels')} />
          {filter.labels.length > 1 && !negate.includes('labels') && (
            <button type="button" className="link" onClick={() => set('labelsMode', filter.labelsMode === 'any' ? 'all' : 'any')}>
              match {filter.labelsMode}
            </button>
          )}
        </span>
        <MultiSelect label="Components" options={componentOptions} selected={selComponents} onChange={(v) => set('components', v)} {...negProps('components')} />
        {accountId && <MultiSelect label="Account" options={accountOptions} selected={selAccounts} onChange={(v) => set('accounts', v)} {...negProps('accounts')} />}
        <input
          ref={textRef}
          className="text"
          placeholder="Search text or issue key…  ( / )"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && set('text', text)}
        />
        <select value={filter.updatedWithinDays ?? 0} className={filter.updatedWithinDays ? 'active' : ''} onChange={(e) => set('updatedWithinDays', Number(e.target.value) || null)}>
          <option value={0}>Updated: any time</option>
          {[7, 14, 30, 90].map((d) => <option key={d} value={d}>Updated: last {d} days</option>)}
        </select>
        <label className="check" title="Only issues without a resolution. Cleared automatically when you pick a Done status.">
          <input type="checkbox" checked={filter.unresolvedOnly} onChange={(e) => set('unresolvedOnly', e.target.checked)} /> Unresolved
        </label>
        {!bounded && <span className="hint">No narrowing filter, so only the last 30 days are shown</span>}
      </fieldset>

      {(showJql || raw) && (
        <div className="jqlrow">
          <input
            className={raw ? 'jql raw' : 'jql'}
            value={jqlDraft}
            onChange={(e) => setJqlDraft(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && applyRaw()}
            spellCheck={false}
            title="Generated JQL. Edit and press Enter to run your own query."
          />
          {jqlDraft !== jql && <button type="button" className="primary" onClick={applyRaw}>Run</button>}
          {raw && <button type="button" onClick={() => set('raw', null)}>Back to filters</button>}
        </div>
      )}
    </div>
  )
}
