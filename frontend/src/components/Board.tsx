import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { copyText } from '../prompt'
import { accountField, doTransition, fetchBoardConfig, fetchBoardIssues, fetchBoards, fetchBoardSprints, fetchTransitions, rankIssues, type Issue, type Meta, type RankPlan } from '../api'
import { loadHiddenColumns, matchesQuick, pickTransition, placeIssues, saveHiddenColumns, toggleColumn } from '../board'
import { cardColor, type CardColor } from '../cardcolor'
import { refreshAfterEdit } from '../refresh'
import MultiSelect from './MultiSelect'
import { initials, labelStyle, SubtaskBadge } from './ResultList'

/** Board filters kept by the app across view switches. No assignee chosen yet means "me". */
export type BoardQuick = { assignee?: string; labels: string[]; labelsNot?: boolean; components?: string[]; componentsNot?: boolean; accounts?: string[]; accountsNot?: boolean }

type Props = {
  meta: Meta
  sprintField?: string
  boardId: number | undefined
  onBoardChange: (id: number) => void
  selectedKey: string | null
  onSelect: (key: string) => void
  promptFor: (key: string, summary: string) => string
  quick: BoardQuick
  onQuickChange: (q: BoardQuick) => void
  /** Labels that tint the whole card, first match wins. */
  cardColors: CardColor[]
}

export default function Board({ meta, sprintField, boardId, onBoardChange, selectedKey, onSelect, promptFor, quick, onQuickChange, cardColors }: Props) {
  const qc = useQueryClient()
  const boards = useQuery({ queryKey: ['boards'], queryFn: fetchBoards, staleTime: 30 * 60_000 })
  const config = useQuery({ queryKey: ['boardConfig', boardId], queryFn: () => fetchBoardConfig(boardId!), enabled: !!boardId, staleTime: 30 * 60_000 })
  const sprints = useQuery({ queryKey: ['boardSprints', boardId], queryFn: () => fetchBoardSprints(boardId!), enabled: !!boardId, staleTime: 10 * 60_000 })
  const [sprintChoice, setSprintChoice] = useState<number | null>(null)
  const active = sprints.data?.find((s) => s.state === 'active')
  const sprintId = sprints.data && sprints.data.length > 0 ? (sprintChoice && sprints.data.some((s) => s.id === sprintChoice) ? sprintChoice : active?.id ?? sprints.data[0].id) : null
  const accountId = accountField(meta)?.id
  const issues = useQuery({
    queryKey: ['boardIssues', boardId, sprintId, sprintField, accountId],
    queryFn: () => fetchBoardIssues(boardId!, sprintId, sprintField, accountId),
    enabled: !!boardId && sprints.data !== undefined,
    staleTime: 30_000,
  })

  const [text, setText] = useState('')
  const assignee = quick.assignee ?? meta.myself.accountId
  const setAssignee = (a: string) => onQuickChange({ ...quick, assignee: a })
  const [epics, setEpics] = useState<string[]>([])
  const [epicsNot, setEpicsNot] = useState(false)
  const labels = quick.labels
  const setLabels = (l: string[]) => onQuickChange({ ...quick, labels: l })
  const [drag, setDrag] = useState<{ key: string; column: number } | null>(null)
  const [over, setOver] = useState<{ column: number; key?: string } | null>(null)
  const [moved, setMoved] = useState<Record<string, number>>({}) // optimistic: key -> column index until refetch
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [hiddenCols, setHiddenCols] = useState(loadHiddenColumns)
  const hidden = boardId ? hiddenCols[boardId] ?? [] : []
  const toggleCol = (name: string) => { if (!boardId) return; const next = toggleColumn(hiddenCols, boardId, name); setHiddenCols(next); saveHiddenColumns(next) }
  const copyPrompt = async (key: string, summary: string) => {
    await copyText(promptFor(key, summary))
    setCopiedKey(key)
    setTimeout(() => setCopiedKey((k) => (k === key ? null : k)), 1200)
  }

  useEffect(() => { if (!issues.isFetching) setMoved({}) }, [issues.isFetching, issues.data])

  const move = useMutation({
    mutationFn: async ({ issue, column }: { issue: Issue; column: number }) => {
      const target = placed!.columns[column]
      const { transitions } = await fetchTransitions(issue.key)
      const t = pickTransition(transitions, target.statusIds)
      if (!t) throw new Error(`${issue.key}: no transition from "${issue.fields.status.name}" to ${target.statusNames.map((n) => `"${n}"`).join(' or ')}`)
      await doTransition(issue.key, t.id)
    },
    onMutate: ({ issue, column }) => setMoved((m) => ({ ...m, [issue.key]: column })),
    onError: (_e, { issue }) => setMoved((m) => { const { [issue.key]: _, ...rest } = m; return rest }),
    onSettled: (_d, _e, { issue }) => refreshAfterEdit(qc, issue.key),
  })
  const rank = useMutation({
    mutationFn: ({ key, plan }: { key: string; plan: RankPlan }) => rankIssues([key], plan),
    onSettled: () => qc.invalidateQueries({ queryKey: ['boardIssues'] }),
  })

  const statusesById = new Map(meta.statuses.map((s) => [s.id, s]))
  const placed = config.data && issues.data ? placeIssues(config.data, issues.data, statusesById) : undefined
  if (placed) {
    for (const [key, col] of Object.entries(moved)) {
      for (const c of placed.columns) {
        const idx = c.issues.findIndex((i) => i.key === key)
        if (idx >= 0 && c !== placed.columns[col]) { placed.columns[col].issues.unshift(c.issues.splice(idx, 1)[0]); break }
      }
    }
  }
  const visible = (list: Issue[]) => list.filter((i) => matchesQuick(i, { text, assignee, epics, labels, epicsNot, labelsNot: quick.labelsNot, components: quick.components, componentsNot: quick.componentsNot, accounts: quick.accounts, accountsNot: quick.accountsNot, accountField: accountId }))
  const me = meta.myself.accountId
  const all = issues.data ?? []
  const epicOptions = [
    { value: 'none', label: 'No epic' },
    ...[...new Map(all.flatMap((i) => (i.fields.parent ? [[i.fields.parent.key, i.fields.parent.fields.summary]] : [])) as [string, string][])]
      .sort((a, b) => a[1].localeCompare(b[1]))
      .map(([key, summary]) => ({ value: key, label: summary })),
  ]
  // Labels folded case-insensitively (Jira keeps "SRE" and "sre" apart); first-seen casing is displayed.
  const labelOptions = [...new Map(all.flatMap((i) => i.fields.labels).map((l) => [l.toLowerCase(), l] as [string, string]).reverse()).values()]
    .sort((a, b) => a.localeCompare(b))
    .map((l) => ({ value: l, label: l }))
  const componentOptions = [...new Set(all.flatMap((i) => (i.fields.components ?? []).map((c) => c.name)))]
    .sort((a, b) => a.localeCompare(b))
    .map((c) => ({ value: c, label: c }))
  const accountOptions = [...new Map(all.flatMap((i) => {
    const a = accountId ? (i.fields[accountId] as { id: number | string; value?: string } | null | undefined) : null
    return a ? [[String(a.id), a.value ?? String(a.id)] as [string, string]] : []
  }))]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([value, label]) => ({ value, label }))
  const assignees = [...new Map((issues.data ?? []).flatMap((i) => (i.fields.assignee ? [[i.fields.assignee.accountId, i.fields.assignee]] : [])) as [string, NonNullable<Issue['fields']['assignee']>][]).values()]
    .filter((u) => u.accountId !== me)
    .sort((a, b) => a.displayName.localeCompare(b.displayName))

  const onDrop = (column: number, targetKey?: string) => {
    if (!drag || !placed) return
    const issue = placed.columns[drag.column].issues.find((i) => i.key === drag.key)
    if (!issue) return
    if (column !== drag.column) move.mutate({ issue, column })
    else if (targetKey && targetKey !== drag.key) {
      const keys = placed.columns[column].issues.map((i) => i.key)
      const from = keys.indexOf(drag.key), to = keys.indexOf(targetKey)
      rank.mutate({ key: drag.key, plan: to < from ? { before: targetKey } : { after: targetKey } })
    }
    setDrag(null); setOver(null)
  }

  return (
    <div className="board">
      <div className="boardbar">
        <select value={boardId ?? ''} onChange={(e) => onBoardChange(Number(e.target.value))}>
          {!boardId && <option value="">Choose a board…</option>}
          {boards.data?.map((b) => <option key={b.id} value={b.id}>{b.location?.projectKey ? `${b.location.projectKey} · ` : ''}{b.name}</option>)}
        </select>
        {sprints.data && sprints.data.length > 0 && (
          <select value={sprintId ?? ''} onChange={(e) => setSprintChoice(Number(e.target.value))}>
            {sprints.data.map((s) => <option key={s.id} value={s.id}>{s.name} ({s.state})</option>)}
          </select>
        )}
        <input placeholder="Quick filter…" value={text} onChange={(e) => setText(e.target.value)} />
        <select value={assignee} className={assignee !== 'any' ? 'active' : ''} onChange={(e) => setAssignee(e.target.value)} title="Show cards assigned to">
          <option value="any">Assignee: anyone</option>
          <option value={me}>Assignee: me</option>
          <option value="unassigned">Assignee: unassigned</option>
          {assignees.length > 0 && (
            <optgroup label="On this board">
              {assignees.map((u) => <option key={u.accountId} value={u.accountId}>{u.displayName}</option>)}
            </optgroup>
          )}
        </select>
        <MultiSelect label="Epic" options={epicOptions} selected={epics} onChange={setEpics} negated={epicsNot} onNegate={setEpicsNot} />
        <MultiSelect label="Labels" options={labelOptions} selected={labels} onChange={setLabels} negated={quick.labelsNot} onNegate={(n) => onQuickChange({ ...quick, labelsNot: n })} />
        <MultiSelect label="Components" options={componentOptions} selected={quick.components ?? []} onChange={(v) => onQuickChange({ ...quick, components: v })} negated={quick.componentsNot} onNegate={(n) => onQuickChange({ ...quick, componentsNot: n })} />
        {accountId && <MultiSelect label="Account" options={accountOptions} selected={quick.accounts ?? []} onChange={(v) => onQuickChange({ ...quick, accounts: v })} negated={quick.accountsNot} onNegate={(n) => onQuickChange({ ...quick, accountsNot: n })} />}
        <span className="muted">
          {issues.isFetching ? 'Loading…' : issues.data ? `${issues.data.length} issues` : ''}
          {move.isPending && ' · moving…'}
          {placed && placed.unmapped.length > 0 && ` · ${placed.unmapped.length} in statuses not on this board`}
        </span>
        {placed && hidden.length > 0 && (
          <span className="hiddencols">
            <span className="muted">Hidden:</span>
            {placed.columns.filter((c) => hidden.includes(c.name)).map((c) => (
              <button key={c.name} type="button" className="chip" title="Show this column again" onClick={() => toggleCol(c.name)}>
                {c.name} <span className="count">{visible(c.issues).length}</span>
              </button>
            ))}
          </span>
        )}
        {(move.error || rank.error || issues.error || config.error) && <span className="error">{String(move.error ?? rank.error ?? issues.error ?? config.error)}</span>}
      </div>
      {active?.goal && sprintId === active.id && (
        <details className="goal">
          <summary>Sprint goal</summary>
          <p>{active.goal}</p>
        </details>
      )}
      {placed && (
        <div className="columns">
          {placed.columns.map((c, ci) => hidden.includes(c.name) ? null : (
            <section
              key={c.name}
              className={over?.column === ci && drag?.column !== ci ? 'column drop-target' : 'column'}
              onDragOver={(e) => { if (drag) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; if (over?.column !== ci || over.key) setOver({ column: ci }) } }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null) }}
              onDrop={(e) => { e.preventDefault(); onDrop(ci, over?.key) }}
            >
              <header title={c.statusNames.join(', ')}>
                {c.name} <span className="count">{visible(c.issues).length}</span>
                <button type="button" className="hidecol" title="Hide this column (bring it back from the Hidden list above)" onClick={() => toggleCol(c.name)}>–</button>
              </header>
              <div className="cards">
                {visible(c.issues).map((i) => {
                  const f = i.fields
                  const tint = cardColor(f.labels, cardColors)
                  return (
                    <article
                      key={i.key}
                      style={tint ? ({ '--c': tint } as React.CSSProperties) : undefined}
                      className={[tint && 'tinted', i.key === selectedKey && 'selected', over?.key === i.key && drag?.column === ci && drag.key !== i.key && 'drop-target', moved[i.key] !== undefined && 'pending'].filter(Boolean).join(' ')}
                      draggable
                      onDragStart={(e) => { e.dataTransfer.setData('text/plain', promptFor(i.key, f.summary)); e.dataTransfer.effectAllowed = 'copyMove'; setDrag({ key: i.key, column: ci }) }}
                      onDragEnd={() => { setDrag(null); setOver(null) }}
                      onDragOver={(e) => { if (drag && drag.column === ci) { e.preventDefault(); e.stopPropagation(); setOver({ column: ci, key: i.key }) } }}
                      onDrop={(e) => { if (drag && drag.column === ci) { e.preventDefault(); e.stopPropagation(); onDrop(ci, i.key) } }}
                      onClick={() => onSelect(i.key)}
                    >
                      <div className="cardtop">
                        {f.issuetype.iconUrl && <img src={f.issuetype.iconUrl} alt={f.issuetype.name} title={f.issuetype.name} />}
                        <span className="key">{i.key}</span>
                        <button
                          type="button"
                          className={copiedKey === i.key ? 'copy done' : 'copy'}
                          title="Copy Claude Code prompt for this ticket"
                          draggable={false}
                          onClick={(e) => { e.stopPropagation(); copyPrompt(i.key, f.summary) }}
                        >
                          {copiedKey === i.key ? '✓ copied' : '⧉ prompt'}
                        </button>
                        <SubtaskBadge issue={i} />
                        {f.priority?.iconUrl && <img src={f.priority.iconUrl} alt={f.priority.name} title={f.priority.name} />}
                        {f.assignee ? <span className="avatar" title={f.assignee.displayName}>{initials(f.assignee.displayName)}</span> : <span className="avatar empty" title="Unassigned">–</span>}
                      </div>
                      <div className="summary">{f.summary}</div>
                      {(f.parent || f.labels.length > 0) && (
                        <div className="cardmeta">
                          {f.parent && <span className="epic" title={f.parent.key}>{f.parent.fields.summary}</span>}
                          {f.labels.map((l) => <span key={l} className="label" style={labelStyle(l)}>{l}</span>)}
                        </div>
                      )}
                      {c.statusNames.length > 1 && f.status.name.toLowerCase() !== c.name.toLowerCase() && <div className="muted small">{f.status.name}</div>}
                    </article>
                  )
                })}
              </div>
            </section>
          ))}
        </div>
      )}
      {!boardId && <p className="center muted">Choose a board to start.</p>}
    </div>
  )
}
