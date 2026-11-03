import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useRef, useState } from 'react'
import { fetchBoards, fetchBoardSprints, fetchClosedSprints, fetchTimeline, updateIssue, type Issue, type Meta, type Sprint } from '../api'
import { localDay } from '../reports'
import { refreshAfterEdit } from '../refresh'
import { addDays, dayNum, dragSpan, ownSpan, PX_PER_DAY, stretch, tickZoom, ticks, unionSpan, viewRange, type DragMode, type Span, type Zoom } from '../timeline'
import MultiSelect from './MultiSelect'

type Props = {
  meta: Meta
  sprintField?: string
  boardId: number | undefined
  onBoardChange: (id: number) => void
  selectedKey: string | null
  onSelect: (key: string) => void
}

const load = <T,>(k: string, fallback: T): T => { try { return JSON.parse(localStorage.getItem(k) ?? '') as T } catch { return fallback } }
const save = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)) } catch { /* private window */ } }

/** Open epics of the board's project on a time axis, each expandable to its child issues. A bar runs from
 *  Start date to Due date; without dates it is drawn dashed from the sprints the issue was in, or, for an
 *  epic, from its children. Dragging a bar or its edges, or across an empty row, saves Start and Due date. */
export default function Timeline({ meta, sprintField, boardId, onBoardChange, selectedKey, onSelect }: Props) {
  const qc = useQueryClient()
  const boards = useQuery({ queryKey: ['boards'], queryFn: fetchBoards, staleTime: 30 * 60_000 })
  const project = boards.data?.find((b) => b.id === boardId)?.location?.projectKey
  // Jira's own "Start date" field (the one its timeline uses); team-managed projects may scope their own.
  const startField = meta.fields.find((f) => f.name === 'Start date' && f.schema?.custom?.endsWith(':datepicker') && !f.scope)?.id
  const fields = ['summary', 'status', 'issuetype', 'labels', 'parent', 'assignee', 'duedate', ...(startField ? [startField] : []), ...(sprintField ? [sprintField] : [])]
  const data = useQuery({ queryKey: ['timeline', project, fields], queryFn: () => fetchTimeline([project!], fields), enabled: !!project, staleTime: 60_000 })
  const openSprints = useQuery({ queryKey: ['boardSprints', boardId], queryFn: () => fetchBoardSprints(boardId!), enabled: !!boardId, staleTime: 10 * 60_000 })
  const closedSprints = useQuery({ queryKey: ['closedSprints', boardId, 8], queryFn: () => fetchClosedSprints(boardId!, 8), enabled: !!boardId, staleTime: 10 * 60_000 })

  // Scale in px per day: the Weeks / Months / Quarters presets, or anything between by dragging the header.
  const [px, setPxState] = useState<number>(() => load('jira-front.timelinePx', PX_PER_DAY[load<Zoom>('jira-front.timelineZoom', 'weeks')] ?? 24))
  const setPx = (n: number) => { setPxState(n); save('jira-front.timelinePx', n) }
  const preset = (Object.keys(PX_PER_DAY) as Zoom[]).find((z) => PX_PER_DAY[z] === px) ?? ''
  // Width of the sticky name column, resizable by its right border.
  const [left, setLeftState] = useState<number>(() => load('jira-front.timelineNameWidth', 340))
  const setLeft = (n: number) => { setLeftState(n); save('jira-front.timelineNameWidth', n) }
  const [labels, setLabelsState] = useState<string[]>(() => load('jira-front.timelineLabels', []))
  const setLabels = (l: string[]) => { setLabelsState(l); save('jira-front.timelineLabels', l) }
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  // Dates saved here, shown until Jira's search index catches up (it lags a few seconds behind edits).
  const [saved, setSaved] = useState<Record<string, { start: string; end: string }>>({})
  useEffect(() => setSaved({}), [project])

  const edit = useMutation({
    mutationFn: ({ key, start, end }: { key: string; start: string; end: string }) =>
      updateIssue(key, { fields: { ...(startField ? { [startField]: start } : {}), duedate: end } }),
    onMutate: ({ key, start, end }) => setSaved((s) => ({ ...s, [key]: { start, end } })),
    onError: (_e, { key }) => setSaved((s) => { const { [key]: _, ...rest } = s; return rest }),
    onSuccess: (_r, { key }) => refreshAfterEdit(qc, key),
  })

  const spanOf = (i: Issue): Span | null => {
    const o = saved[i.key]
    return o ? { ...o, kind: 'set' } : ownSpan(i.fields, startField, sprintField)
  }
  const epics = (data.data?.epics ?? []).filter((e) => !labels.length || e.fields.labels.some((l) => labels.includes(l)))
  const childrenOf = useMemo(() => {
    const m = new Map<string, Issue[]>()
    for (const c of data.data?.children ?? []) m.set(c.fields.parent!.key, [...(m.get(c.fields.parent!.key) ?? []), c])
    return m
  }, [data.data])
  const epicSpan = (e: Issue) => spanOf(e) ?? unionSpan((childrenOf.get(e.key) ?? []).map(spanOf))

  const today = localDay(new Date())
  const sprints = [...(closedSprints.data ?? []), ...(openSprints.data ?? [])].filter((s) => s.startDate && s.endDate)
  const range = viewRange([...epics.map(epicSpan), ...sprints.map((s) => ({ start: localDay(s.startDate!), end: localDay(s.completeDate ?? s.endDate!), kind: 'sprint' as const }))], today)
  // The axis always reaches the right edge of the window: past the last bar it runs on into empty months.
  const scroller = useRef<HTMLDivElement>(null)
  const [viewWidth, setViewWidth] = useState(0)
  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const ro = new ResizeObserver(() => setViewWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [data.data])
  const fill = addDays(range.from, Math.floor((viewWidth - left) / px) - 1)
  const to = fill > range.to ? fill : range.to
  const x = (day: string) => (dayNum(day) - dayNum(range.from)) * px
  const width = x(to) + px
  const head = ticks(range.from, to, tickZoom(px))
  const scrollToToday = () => scroller.current && (scroller.current.scrollLeft = Math.max(0, x(today) - 120))

  // Scroll to today when a board's data first arrives or a preset is picked.
  const scrolledFor = useRef('')
  useEffect(() => {
    const id = `${project}|${preset}`
    if (!data.data || !scroller.current || scrolledFor.current === id || !preset) return
    scrolledFor.current = id
    scrollToToday()
  })

  // Dragging the date header stretches the scale; the grabbed day follows the pointer.
  const stretchAxis = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.preventDefault()
    const grabbed = e.clientX - e.currentTarget.getBoundingClientRect().left, startX = e.clientX, startPx = px
    const move = (ev: PointerEvent) => setPx(stretch(startPx, grabbed, ev.clientX - startX))
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }
  const resizeNames = (e: React.PointerEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX, start = left
    const move = (ev: PointerEvent) => setLeft(Math.min(800, Math.max(160, start + ev.clientX - startX)))
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  const allLabels = [...new Set((data.data?.epics ?? []).flatMap((e) => e.fields.labels))].sort()
  const toggle = (key: string) => setExpanded((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n })

  return (
    <div className="timeline">
      <div className="toolbar">
        <select value={boardId ?? ''} onChange={(e) => onBoardChange(Number(e.target.value))}>
          {!boardId && <option value="">Choose a board…</option>}
          {boards.data?.map((b) => <option key={b.id} value={b.id}>{b.location?.projectKey ? `${b.location.projectKey} · ` : ''}{b.name}</option>)}
        </select>
        <select value={preset} title="Or drag the date header to stretch the scale" onChange={(e) => e.target.value && setPx(PX_PER_DAY[e.target.value as Zoom])}>
          {!preset && <option value="">Custom</option>}
          <option value="weeks">Weeks</option>
          <option value="months">Months</option>
          <option value="quarters">Quarters</option>
        </select>
        <MultiSelect label="Labels" options={allLabels.map((l) => ({ value: l, label: l }))} selected={labels} onChange={setLabels} />
        <button type="button" className="link" onClick={() => setExpanded(new Set(epics.map((e) => e.key)))}>Expand all</button>
        <button type="button" className="link" onClick={() => setExpanded(new Set())}>Collapse all</button>
        <button type="button" onClick={scrollToToday}>Today</button>
        <span className="muted small">
          {data.isFetching ? 'Loading…' : `${epics.length} epics`}{edit.isPending && ' · saving…'}
          {!startField && ' · no Start date field: dragging sets Due date only'}
        </span>
        {edit.error && <span className="error">{String(edit.error)}</span>}
      </div>
      {!project && boards.data && <p className="muted">This board has no project; choose a project board.</p>}
      {data.error && <p className="error">{String(data.error)}</p>}
      {data.data && (
        <div className="tl-scroll" ref={scroller}>
          <div className="tl-inner" style={{ width: left + width, '--tl-left': `${left}px` } as React.CSSProperties}>
            <div className="tl-head">
              <div className="tl-corner">Epic<i className="tl-resize" title="Drag to resize" onPointerDown={resizeNames} /></div>
              <div className="tl-axis" style={{ width }} onPointerDown={stretchAxis} title="Drag to stretch or squeeze the time scale">
                <div className="tl-major">{head.major.map((t) => <span key={t.day} style={{ left: x(t.day) }}>{t.label}</span>)}</div>
                <div className="tl-minor">{head.minor.map((t) => <span key={t.day} style={{ left: x(t.day) }}>{t.label}</span>)}</div>
                <div className="tl-sprints">
                  {sprints.map((s) => <SprintBand key={s.id} sprint={s} x={x} px={px} />)}
                </div>
              </div>
            </div>
            <div className="tl-body">
              <div className="tl-overlay" style={{ left, width }}>
                {head.major.map((t) => <i key={t.day} className="tl-line" style={{ left: x(t.day) }} />)}
                {head.minor.map((t) => <i key={t.day} className="tl-line minor" style={{ left: x(t.day) }} />)}
                <i className="tl-today" style={{ left: x(today) + px / 2 }} title={`Today, ${today}`} />
              </div>
              {epics.map((e) => {
                const kids = childrenOf.get(e.key) ?? []
                const open = expanded.has(e.key)
                const done = kids.filter((k) => k.fields.status.statusCategory.key === 'done').length
                return (
                  <div key={e.key} className="tl-group">
                    <Row issue={e} span={epicSpan(e)} epic open={open} onToggle={kids.length ? () => toggle(e.key) : undefined}
                      count={kids.length ? `${done}/${kids.length}` : undefined} selected={selectedKey === e.key} onSelect={onSelect}
                      x={x} px={px} from={range.from} onSave={(start, end) => edit.mutate({ key: e.key, start, end })} />
                    {open && kids.map((k) => (
                      <Row key={k.key} issue={k} span={spanOf(k)} selected={selectedKey === k.key} onSelect={onSelect}
                        x={x} px={px} from={range.from} onSave={(start, end) => edit.mutate({ key: k.key, start, end })} />
                    ))}
                  </div>
                )
              })}
              {epics.length === 0 && <p className="muted center">No open epics{labels.length ? ' with these labels' : ''}.</p>}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function SprintBand({ sprint, x, px }: { sprint: Sprint; x: (d: string) => number; px: number }) {
  const start = localDay(sprint.startDate!), end = localDay(sprint.completeDate ?? sprint.endDate!)
  return (
    <span className={`tl-sprint ${sprint.state}`} style={{ left: x(start), width: x(end) - x(start) + px }} title={`${sprint.name}: ${start} – ${end}`}>
      {sprint.name}
    </span>
  )
}

type RowProps = {
  issue: Issue
  span: Span | null
  epic?: boolean
  open?: boolean
  onToggle?: () => void
  count?: string
  selected: boolean
  onSelect: (key: string) => void
  x: (day: string) => number
  px: number
  from: string // the lane's first day
  onSave: (start: string, end: string) => void
}

const KIND_TITLE: Record<Span['kind'], string> = {
  set: 'Start date – Due date',
  due: 'Due date only',
  sprint: 'No dates set; drawn from its sprints',
  children: 'No dates set; drawn from its child issues',
}

/** One issue: its name on the left and its bar in the lane. Pointer drags preview locally and save on release;
 *  a press without movement opens the issue. */
function Row({ issue, span, epic, open, onToggle, count, selected, onSelect, x, px, from, onSave }: RowProps) {
  const f = issue.fields
  const [drag, setDrag] = useState<{ mode: DragMode | 'create'; delta: number; anchor?: string } | null>(null)
  const lane = useRef<HTMLDivElement>(null)

  const dayAt = (clientX: number) => addDays(from, Math.floor((clientX - lane.current!.getBoundingClientRect().left) / px))

  const start = (e: React.PointerEvent, mode: DragMode | 'create') => {
    if (e.button !== 0) return
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const anchor = mode === 'create' ? dayAt(e.clientX) : undefined
    let delta = 0
    setDrag({ mode, delta, anchor })
    const move = (ev: PointerEvent) => { delta = Math.round((ev.clientX - startX) / px); setDrag({ mode, delta, anchor }) }
    const up = () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      setDrag(null)
      if (mode === 'create') {
        const [a, b] = [anchor!, dragSpan({ start: anchor!, end: anchor! }, delta, 'move').start].sort()
        onSave(a, b)
      } else if (delta === 0) onSelect(issue.key)
      else {
        const next = dragSpan(span!, delta, mode)
        onSave(next.start, next.end)
      }
    }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
  }

  let shown: { start: string; end: string } | null = span
  if (drag && drag.mode === 'create') {
    const [a, b] = [drag.anchor!, dragSpan({ start: drag.anchor!, end: drag.anchor! }, drag.delta, 'move').start].sort()
    shown = { start: a, end: b }
  } else if (drag && span) shown = dragSpan(span, drag.delta, drag.mode as DragMode)
  const cat = f.status.statusCategory.key

  return (
    <div className={['tl-row', epic && 'epic', selected && 'sel'].filter(Boolean).join(' ')}>
      <div className="tl-name" onClick={() => onSelect(issue.key)}>
        {epic && (onToggle
          ? <button type="button" className="link tl-toggle" onClick={(ev) => { ev.stopPropagation(); onToggle() }}>{open ? '▾' : '▸'}</button>
          : <span className="tl-toggle" />)}
        {f.issuetype.iconUrl && <img src={f.issuetype.iconUrl} alt="" />}
        <span className="key">{issue.key}</span>
        <span className="sum" title={f.summary}>{f.summary}</span>
        {count && <span className="muted small">{count}</span>}
      </div>
      <div className="tl-lane" ref={lane} onPointerDown={!span ? (ev) => start(ev, 'create') : undefined}
        title={!span ? 'Drag to set Start and Due date' : undefined}>
        {shown && (
          <div className={`tl-bar ${cat} ${drag ? 'dragging' : span?.kind ?? 'set'}`}
            style={{ left: x(shown.start), width: x(shown.end) - x(shown.start) + px }}
            title={`${issue.key} · ${shown.start} – ${shown.end}\n${KIND_TITLE[span?.kind ?? 'set']}\nDrag to move, drag an edge to resize, click to open`}
            onPointerDown={span ? (ev) => start(ev, 'move') : undefined}>
            {span && <i className="tl-edge start" onPointerDown={(ev) => start(ev, 'start')} />}
            {span && <i className="tl-edge end" onPointerDown={(ev) => start(ev, 'end')} />}
          </div>
        )}
      </div>
    </div>
  )
}
