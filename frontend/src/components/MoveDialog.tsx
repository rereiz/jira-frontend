import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { bulkMove, fetchBulkTask, fetchByKeys, fetchChildren, fetchProjectStatuses, fieldUsage, type Issue, type Meta, type Status } from '../api'
import { defaultMap, planMove, runMove, strandedChildren, subtasksWithoutParent, ticketsWithoutParent, type MoveProgress, type MoveResult } from '../move'
import { refreshAfterEdit } from '../refresh'

/** `list` plus the extra issues not already in it. */
const merge = (list: Issue[], extra: Issue[] | undefined) => [...list, ...(extra ?? []).filter((x) => !list.some((i) => i.key === x.key))]

type Props = { issues: Issue[]; meta: Meta; site: string; onDeselect: (keys: string[]) => void; onClose: () => void; onMoved: () => void }

/** Moves the selected issues to another project: map types and statuses, review what changes, confirm, run. */
export default function MoveDialog({ issues, meta, site, onDeselect, onClose, onMoved }: Props) {
  const qc = useQueryClient()
  const sourceProjects = [...new Set(issues.map((i) => i.fields.project.key))]
  const [target, setTarget] = useState('')
  const [typeMap, setTypeMap] = useState<Record<string, string>>({})
  const [statusMap, setStatusMap] = useState<Record<string, string>>({})
  const [notify, setNotify] = useState(false)
  const [armed, setArmed] = useState(false)
  const [progress, setProgress] = useState<MoveProgress | null>(null)
  const [result, setResult] = useState<MoveResult | null>(null)
  // Unselected children of moving parents lose their parent link the moment the parent moves, so the user
  // must either add them or knowingly leave them before the move can start.
  const [childChoice, setChildChoice] = useState<'add' | 'leave' | null>(null)
  // Selected subtasks can only move with their parent: offer to add the parents (fetched, they may not be loaded).
  const [addParents, setAddParents] = useState(false)
  const lonelySubs = target ? subtasksWithoutParent(issues, target) : []
  const subParentKeys = [...new Set(lonelySubs.map((i) => i.fields.parent!.key))].sort()
  const subParents = useQuery({ queryKey: ['moveParents', subParentKeys], queryFn: () => fetchByKeys(subParentKeys), enabled: addParents && subParentKeys.length > 0, staleTime: 60_000 })
  const withSubParents = addParents ? merge(issues, subParents.data) : issues
  // The same for tickets in an epic (or under any parent) whose parent is not selected.
  const [addEpics, setAddEpics] = useState(false)
  const lonelyTickets = target ? ticketsWithoutParent(withSubParents, target) : []
  const epicKeys = [...new Set(lonelyTickets.map((i) => i.fields.parent!.key))].sort()
  const epicParents = useQuery({ queryKey: ['moveParents', epicKeys], queryFn: () => fetchByKeys(epicKeys), enabled: addEpics && epicKeys.length > 0, staleTime: 60_000 })
  const allEpics = lonelyTickets.every((i) => i.fields.parent!.fields.issuetype.name === 'Epic')
  const parentWord = (n: number) => (allEpics ? (n === 1 ? 'epic' : 'epics') : (n === 1 ? 'parent' : 'parents'))
  const base = addEpics ? merge(withSubParents, epicParents.data) : withSubParents

  const targetTypes = useQuery({ queryKey: ['projectStatuses', target], queryFn: () => fetchProjectStatuses(target), enabled: !!target })
  const standardTypes = (targetTypes.data ?? []).filter((t) => !t.subtask)
  const targetStatuses = [...new Map(standardTypes.flatMap((t) => t.statuses).map((s) => [s.id, s])).values()]

  const parentKeys = base.filter((i) => !i.fields.issuetype.subtask && i.fields.project.key !== target).map((i) => i.key).sort()
  const children = useQuery({ queryKey: ['children', parentKeys], queryFn: () => fetchChildren(parentKeys), enabled: !!target && parentKeys.length > 0, staleTime: 60_000 })
  const stranded = target ? strandedChildren(base, children.data ?? [], target) : []
  const all = childChoice === 'add' ? [...base, ...stranded] : base

  // What is being moved: standard issues' types, and statuses of those issues and their subtasks.
  const movable = all.filter((i) => !i.fields.issuetype.subtask && i.fields.project.key !== target)
  const sourceTypes = [...new Map(movable.map((i) => [i.fields.issuetype.id, i.fields.issuetype])).values()]
  // Selected subtasks whose parent is already in the target move on their own, so their statuses count too.
  const leftSubs = all.filter((i) => i.fields.issuetype.subtask && !!target && i.fields.parent?.key.startsWith(`${target}-`))
  const sourceStatuses = [...new Map([...movable, ...leftSubs].flatMap((i) => [i.fields.status, ...(i.fields.subtasks ?? []).map((s) => s.fields.status)]).map((s) => [s.id, s] as [string, Status])).values()]

  // Name matches as defaults whenever the target changes.
  useEffect(() => {
    if (!targetTypes.data) return
    setTypeMap(defaultMap(sourceTypes, standardTypes))
    setStatusMap(defaultMap(sourceStatuses, targetStatuses))
    setArmed(false)
  }, [targetTypes.data])
  // Added children may bring types and statuses of their own: fill in name matches for those only.
  useEffect(() => {
    if (!targetTypes.data) return
    setTypeMap((m) => ({ ...defaultMap(sourceTypes, standardTypes), ...m }))
    setStatusMap((m) => ({ ...defaultMap(sourceStatuses, targetStatuses), ...m }))
    setArmed(false)
  }, [childChoice, subParents.data, epicParents.data])

  // Fields that exist only in a team-managed source project lose their values on the move.
  const sourceIds = new Set(meta.projects.filter((p) => sourceProjects.includes(p.key)).map((p) => p.id))
  const scoped = meta.fields.filter((f) => f.scope?.project && sourceIds.has(f.scope.project.id))
  const keys = movable.map((i) => i.key).sort()
  const usage = useQuery({ queryKey: ['fieldUsage', keys, scoped.map((f) => f.id)], queryFn: () => fieldUsage(keys, scoped.map((f) => f.id)), enabled: !!target && scoped.length > 0, staleTime: 60_000 })
  const lost = scoped.filter((f) => usage.data?.[f.id]).map((f) => `${f.name} (${usage.data![f.id]})`)

  const subtaskType = (targetTypes.data ?? []).find((t) => t.subtask)?.id ?? ''
  const plan = target ? planMove({ issues: all, target, typeMap, statusMap, subtaskType, notify }) : null
  const childrenDecided = !children.isFetching && !subParents.isFetching && !epicParents.isFetching && (stranded.length === 0 || childChoice !== null)
  const ready = !!plan && plan.phases.length > 0 && !progress && childrenDecided
  const notMoved = plan ? plan.skipped.filter((x) => x.reason !== 'moves with its parent') : []
  const orphans = plan ? all.filter((i) => plan.droppedParent.includes(i.key)) : []
  const name = (id: string, list: { id: string; name: string }[]) => list.find((x) => x.id === id)?.name ?? id

  const run = async () => {
    if (!plan) return
    const r = await runMove(plan.phases, { submit: bulkMove, poll: fetchBulkTask }, setProgress)
    setResult(r)
    await refreshAfterEdit(qc, all.map((i) => i.key))
    if (!r.errors.length && !r.failed.length) onMoved()
  }

  return (
    <div className="movedialog">
      <header>
        <strong>Move {issues.length} selected to</strong>
        <select value={target} disabled={!!progress} onChange={(e) => setTarget(e.target.value)}>
          <option value="">project…</option>
          {meta.projects.filter((p) => !(sourceProjects.length === 1 && sourceProjects[0] === p.key)).map((p) => <option key={p.key} value={p.key}>{p.key} · {p.name}</option>)}
        </select>
        <span className="grow" />
        <button type="button" className="link" onClick={onClose} disabled={!!progress && !result}>Close</button>
      </header>

      {target && targetTypes.isLoading && <p className="muted">Loading {target} workflows…</p>}
      {targetTypes.error && <p className="error">{String(targetTypes.error)}</p>}
      {target && targetTypes.data && plan && (
        <>
          <div className="mapgrid">
            <section>
              <h4>Issue types</h4>
              {sourceTypes.map((t) => (
                <label key={t.id} className={typeMap[t.id] ? '' : 'unmapped'}>
                  <span>{t.name}</span><span className="muted">→</span>
                  <select value={typeMap[t.id] ?? ''} disabled={!!progress} onChange={(e) => setTypeMap({ ...typeMap, [t.id]: e.target.value })}>
                    <option value="">choose…</option>
                    {standardTypes.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </label>
              ))}
              <p className="muted small">Subtasks move with their parent and become {target}'s subtask type.</p>
            </section>
            <section>
              <h4>Statuses</h4>
              {sourceStatuses.map((s) => (
                <label key={s.id} className={statusMap[s.id] ? '' : 'unmapped'}>
                  <span>{s.name}</span><span className="muted">→</span>
                  <select value={statusMap[s.id] ?? ''} disabled={!!progress} onChange={(e) => setStatusMap({ ...statusMap, [s.id]: e.target.value })}>
                    <option value="">choose…</option>
                    {targetStatuses.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
                  </select>
                </label>
              ))}
            </section>
          </div>

          <ul className="movenotes">
            <li><strong>{plan.moving}</strong> issues will move{plan.moving > movable.length && `, ${plan.moving - movable.length} of them subtasks`}, in {plan.phases.flat().length || '–'} request{plan.phases.flat().length === 1 ? '' : 's'}. Keys change to {target}-…; links to the old keys keep working.</li>
            {plan.phases.length > 1 && <li>Parents move first, then their children, so the links between them are kept.</li>}
            {/* Subtasks travelling with a selected parent do move, so they are not listed as "not moved". */}
            {notMoved.length > 0 && <li>{notMoved.length} not moved: {notMoved.slice(0, 6).map((s) => `${s.key} (${s.reason})`).join(', ')}{notMoved.length > 6 && '…'}</li>}
            {usage.isLoading && <li className="muted">Checking for {sourceProjects.join(', ')}-only fields…</li>}
            {usage.error && <li className="warn">Couldn't check for {sourceProjects.join(', ')}-only fields whose values would be lost: {String(usage.error)}</li>}
            {lost.length > 0 && <li className="warn">These fields exist only in {sourceProjects.join(', ')}, so their values are lost: {lost.join(', ')}.</li>}
            {(plan.missing.types.length > 0 || plan.missing.statuses.length > 0) && (
              <li className="warn">Choose a target for {[...plan.missing.types.map((t) => (t === 'subtask' ? `subtasks (${target} has no subtask type)` : name(t, sourceTypes))), ...plan.missing.statuses.map((s) => name(s, sourceStatuses))].join(', ')}.</li>
            )}
          </ul>

          {lonelySubs.length > 0 && (
            <div className="orphans">
              <div className="orphans-head">
                <span className={addParents ? 'muted' : 'warn'}>
                  {lonelySubs.length === 1 ? '1 subtask is' : `${lonelySubs.length} subtasks are`} selected without {subParentKeys.length === 1 ? 'its parent' : 'their parents'}.
                  A subtask can only move together with its parent{addParents ? '; the parents are added, with all their subtasks.' : ', so these are skipped.'}
                </span>
                <span className="grow" />
                <button type="button" className={addParents ? 'primary' : ''} disabled={!!progress} onClick={() => setAddParents(!addParents)}>
                  {addParents ? `Added ${subParentKeys.length} parent${subParentKeys.length === 1 ? '' : 's'} ✓` : `Add ${subParentKeys.length} parent${subParentKeys.length === 1 ? '' : 's'} to the move`}
                </button>
              </div>
              <div className="tablewrap">
                <table>
                  <thead><tr><th>Subtask</th><th>Parent</th></tr></thead>
                  <tbody>
                    {lonelySubs.map((i) => (
                      <tr key={i.key}>
                        <td><a href={`${site}/browse/${i.key}`} target="_blank" rel="noreferrer">{i.key}</a> {i.fields.summary}</td>
                        <td><a href={`${site}/browse/${i.fields.parent!.key}`} target="_blank" rel="noreferrer">{i.fields.parent!.key}</a> {i.fields.parent!.fields.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {subParents.error && <p className="error">Couldn't load the parents: {String(subParents.error)}</p>}
            </div>
          )}
          {children.isFetching && <p className="muted">Checking for children of the selected tickets that are not selected…</p>}
          {children.error && <p className="error">Couldn't check for unselected children: {String(children.error)}</p>}
          {stranded.length > 0 && (
            <div className="orphans">
              <div className="orphans-head">
                <span className="warn">
                  {stranded.length === 1 ? '1 ticket is' : `${stranded.length} tickets are`} under a ticket you are moving but not selected.
                  When the parent moves, Jira removes their parent link.
                </span>
                <span className="grow" />
                <button type="button" className={childChoice === 'add' ? 'primary' : ''} disabled={!!progress} onClick={() => setChildChoice('add')}>Add all {stranded.length} to the move</button>
                <button type="button" className={childChoice === 'leave' ? 'primary' : ''} disabled={!!progress} onClick={() => setChildChoice('leave')}>Leave them without parent</button>
              </div>
              <div className="tablewrap">
                <table>
                  <thead><tr><th>Ticket</th><th>Parent being moved</th></tr></thead>
                  <tbody>
                    {stranded.map((i) => (
                      <tr key={i.key}>
                        <td><a href={`${site}/browse/${i.key}`} target="_blank" rel="noreferrer">{i.key}</a> {i.fields.summary}</td>
                        <td><a href={`${site}/browse/${i.fields.parent!.key}`} target="_blank" rel="noreferrer">{i.fields.parent!.key}</a> {i.fields.parent!.fields.summary}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {childChoice === null && <p className="muted small">Choose one to enable the move.</p>}
            </div>
          )}

          {orphans.length > 0 && (
            <div className="orphans">
              <div className="orphans-head">
                <span className="warn">{orphans.length === 1 ? '1 ticket loses its parent' : `${orphans.length} tickets lose their parent`}: the parent is not selected, so it stays behind. Select the parent too, or deselect the ticket.</span>
                <span className="grow" />
                {epicKeys.length > 0 && !addEpics && (
                  <button type="button" className="primary" disabled={!!progress} onClick={() => setAddEpics(true)}>Add {epicKeys.length} {parentWord(epicKeys.length)} to the move</button>
                )}
                <button type="button" disabled={!!progress} onClick={() => onDeselect(orphans.map((i) => i.key))}>Deselect all {orphans.length}</button>
              </div>
              <div className="tablewrap">
                <table>
                  <thead><tr><th>Ticket</th><th>Parent</th><th /></tr></thead>
                  <tbody>
                    {orphans.map((i) => (
                      <tr key={i.key}>
                        <td><a href={`${site}/browse/${i.key}`} target="_blank" rel="noreferrer">{i.key}</a> {i.fields.summary}</td>
                        <td><a href={`${site}/browse/${i.fields.parent!.key}`} target="_blank" rel="noreferrer">{i.fields.parent!.key}</a> {i.fields.parent!.fields.summary}</td>
                        <td><button type="button" className="link" disabled={!!progress} onClick={() => onDeselect([i.key])}>Deselect</button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {addEpics && epicKeys.length > 0 && (
            <p className="muted">
              Added {epicKeys.length} {parentWord(epicKeys.length)}: {epicKeys.join(', ')}.{' '}
              <button type="button" className="link inline" disabled={!!progress} onClick={() => setAddEpics(false)}>Undo</button>
            </p>
          )}
          {epicParents.error && <p className="error">Couldn't load the {parentWord(2)}: {String(epicParents.error)}</p>}

          <div className="moveactions">
            <label className="check"><input type="checkbox" checked={notify} disabled={!!progress} onChange={(e) => setNotify(e.target.checked)} /> Notify watchers</label>
            <span className="grow" />
            {progress && !result && <span className="muted">Request {progress.request} of {progress.requests} · {progress.percent}%</span>}
            {!progress && (armed
              ? <><button type="button" onClick={() => setArmed(false)}>Cancel</button><button type="button" className="primary danger" onClick={run}>Confirm: move {plan.moving} to {target}</button></>
              : <button type="button" className="primary" disabled={!ready} onClick={() => setArmed(true)}>Move {plan.moving} to {target}…</button>)}
          </div>
          {result && (
            <p className={result.errors.length || result.failed.length ? 'error' : 'muted'}>
              {result.moved === 0 && result.errors.length > 0 ? 'Jira rejected the move, nothing was moved:' : `${result.moved} moved.`}
              {result.failed.length > 0 && ` ${result.failed.length} failed: ${result.failed.slice(0, 5).map((f) => `issue ${f.id} (${f.errors.join('; ')})`).join(', ')}.`}
              {result.errors.length > 0 && ` ${result.errors.join(' ')}`}
            </p>
          )}
        </>
      )}
    </div>
  )
}
