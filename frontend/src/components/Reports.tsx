import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { fetchBoardConfig, fetchBoards, fetchBoardSprints, fetchClosedSprints, fetchResolvedSince, fetchSprintIssues } from '../api'
import { burndown, defaultMeasure, localDay, rollingMean, throughput, trend, velocity, type Measure } from '../reports'
import { BarChart, LineChart } from './Charts'

type Props = { sprintField?: string; boardId: number | undefined; onBoardChange: (id: number) => void }

export default function Reports({ sprintField, boardId, onBoardChange }: Props) {
  const boards = useQuery({ queryKey: ['boards'], queryFn: fetchBoards, staleTime: 30 * 60_000 })
  const config = useQuery({ queryKey: ['boardConfig', boardId], queryFn: () => fetchBoardConfig(boardId!), enabled: !!boardId, staleTime: 30 * 60_000 })
  const sprints = useQuery({ queryKey: ['boardSprints', boardId], queryFn: () => fetchBoardSprints(boardId!), enabled: !!boardId, staleTime: 10 * 60_000 })
  const [n, setN] = useState(8)
  const closed = useQuery({ queryKey: ['closedSprints', boardId, n], queryFn: () => fetchClosedSprints(boardId!, n), enabled: !!boardId, staleTime: 10 * 60_000 })

  const pointsField = config.data?.estimation?.field?.fieldId
  const fields = ['resolution', 'resolutiondate', 'status', 'issuetype', ...(sprintField ? [sprintField] : []), ...(pointsField ? [pointsField] : [])]
  const active = sprints.data?.find((s) => s.state === 'active')
  const activeIssues = useQuery({
    queryKey: ['sprintIssues', active?.id, fields],
    queryFn: () => fetchSprintIssues([active!.id], fields),
    enabled: !!active && !!config.data,
    staleTime: 60_000,
  })
  const closedIds = closed.data?.map((s) => s.id) ?? []
  const closedIssues = useQuery({
    queryKey: ['sprintIssues', closedIds, fields],
    queryFn: () => fetchSprintIssues(closedIds, fields),
    enabled: closedIds.length > 0 && !!config.data,
    staleTime: 10 * 60_000,
  })

  const [weeks, setWeeks] = useState(26)
  const boardProject = boards.data?.find((b) => b.id === boardId)?.location?.projectKey
  const resolved = useQuery({
    queryKey: ['resolvedSince', boardProject, weeks, fields],
    queryFn: () => fetchResolvedSince([boardProject!], weeks, fields),
    enabled: !!boardProject && !!config.data,
    staleTime: 10 * 60_000,
  })

  const [measureChoice, setMeasureChoice] = useState<Measure | null>(null)
  const measure: Measure = measureChoice ?? defaultMeasure(activeIssues.data ?? closedIssues.data ?? [], pointsField)
  const unit = measure === 'points' ? (config.data?.estimation?.field?.displayName ?? 'points') : 'issues'

  const bd = active && activeIssues.data ? burndown(active, activeIssues.data, measure, pointsField) : undefined
  const vel = closed.data && closedIssues.data && sprintField ? velocity(closed.data, closedIssues.data, sprintField, measure, pointsField) : undefined
  const avg = vel && vel.length ? vel.reduce((s, v) => s + v.completed, 0) / vel.length : undefined
  const weekly = resolved.data ? throughput(resolved.data, weeks, measure, pointsField) : undefined
  const weeklyAvg = weekly ? rollingMean(weekly.map((p) => p.value), 4) : undefined
  const tr = weekly ? trend(weekly, 4) : null
  const loading = config.isLoading || sprints.isLoading || closed.isLoading || activeIssues.isLoading || closedIssues.isLoading || resolved.isLoading
  const error = [config, sprints, closed, activeIssues, closedIssues, resolved].find((q) => q.error)?.error

  return (
    <div className="reports">
      <div className="boardbar">
        <select value={boardId ?? ''} onChange={(e) => onBoardChange(Number(e.target.value))}>
          {!boardId && <option value="">Choose a board…</option>}
          {boards.data?.map((b) => <option key={b.id} value={b.id}>{b.location?.projectKey ? `${b.location.projectKey} · ` : ''}{b.name}</option>)}
        </select>
        <select value={measure} onChange={(e) => setMeasureChoice(e.target.value as Measure)} title="What to count">
          <option value="count">Measure: issues</option>
          {pointsField && <option value="points">Measure: {config.data?.estimation?.field?.displayName}</option>}
        </select>
        <select value={n} onChange={(e) => setN(Number(e.target.value))}>
          {[5, 8, 12, 20].map((k) => <option key={k} value={k}>Last {k} sprints</option>)}
        </select>
        <select value={weeks} onChange={(e) => setWeeks(Number(e.target.value))}>
          {[13, 26, 52].map((k) => <option key={k} value={k}>Last {k} weeks</option>)}
        </select>
        {loading && <span className="muted">Loading…</span>}
        {error && <span className="error">{String(error)}</span>}
        {boardId && sprints.data && sprints.data.length === 0 && !sprints.isLoading && <span className="muted">This board has no sprints.</span>}
      </div>

      {bd && active && (
        <section className="report">
          <h2>Burndown · {active.name} <span className="muted small">{localDay(active.startDate!)} → {localDay(active.endDate!)}</span></h2>
          <div className="tiles">
            <div className="tile"><span>Remaining</span><strong>{fmt(bd.total - bd.done)}</strong><span>{unit}</span></div>
            <div className="tile"><span>Done</span><strong>{fmt(bd.done)}</strong><span>of {fmt(bd.total)}</span></div>
            <div className="tile"><span>Days left</span><strong>{bd.daysLeft}</strong><span>calendar</span></div>
            {avg !== undefined && <div className="tile"><span>Avg velocity</span><strong>{fmt(avg)}</strong><span>{unit} / sprint</span></div>}
          </div>
          <LineChart
            labels={bd.points.map((p) => p.day)}
            series={[
              { name: 'Remaining', values: bd.points.map((p) => p.remaining), className: 's1' },
              { name: 'Ideal', values: bd.points.map((p) => p.ideal), className: 'guide' },
            ]}
            unit={unit}
          />
          <p className="muted small">Remaining = current sprint scope minus issues resolved by each day. Scope added or removed mid-sprint is not tracked separately.</p>
        </section>
      )}

      {vel && vel.length > 0 && (
        <section className="report">
          <h2>Velocity <span className="muted small">last {vel.length} closed sprints</span></h2>
          <BarChart
            groups={vel.map((v) => ({ label: shortSprint(v.sprint.name), title: v.sprint.name, values: [v.committed, v.completed] }))}
            series={[{ name: 'Committed', className: 's1' }, { name: 'Completed', className: 's2' }]}
            overlay={{ name: '3-sprint avg completed', values: rollingMean(vel.map((v) => v.completed), 3), className: 'guide' }}
            unit={unit}
          />
          <p className="muted small">Committed = issues listing the sprint (carry-overs count in each sprint). Completed = those resolved between the sprint's start and completion.</p>
        </section>
      )}

      {weekly && weeklyAvg && boardProject && (
        <section className="report">
          <h2>Throughput · {boardProject} <span className="muted small">resolved per week, last {weeks} weeks</span></h2>
          <div className="tiles">
            {tr && (
              <div className="tile">
                <span>Trend (4 wk vs previous 4)</span>
                <strong className={tr.change === null ? '' : tr.change >= 0 ? 'up' : 'down'}>
                  {tr.change === null ? '–' : `${tr.change >= 0 ? '▲' : '▼'} ${Math.abs(Math.round(tr.change * 100))}%`}
                </strong>
                <span>{fmt(tr.recent)} vs {fmt(tr.previous)} {unit} / week</span>
              </div>
            )}
            <div className="tile"><span>Last 4 complete weeks</span><strong>{tr ? fmt(tr.recent) : '–'}</strong><span>{unit} / week</span></div>
            <div className="tile"><span>Whole period</span><strong>{fmt(weekly.slice(0, -1).reduce((s, p) => s + p.value, 0) / Math.max(1, weekly.length - 1))}</strong><span>{unit} / week</span></div>
          </div>
          <BarChart
            groups={weekly.map((p, i) => ({ label: p.week.slice(5), title: `Week of ${p.week}${i === weekly.length - 1 ? ' (in progress)' : ''}`, values: [p.value] }))}
            series={[{ name: 'Completed', className: 's2' }]}
            overlay={{ name: '4-week rolling avg', values: weeklyAvg, className: 's1' }}
            unit={unit}
          />
          <p className="muted small">All issues in {boardProject} by resolution date, independent of sprints. The last bar is the current, incomplete week.</p>
        </section>
      )}
      {!boardId && <p className="center muted">Choose a board to start.</p>}
    </div>
  )
}

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

/** "First autumn sprint (153) 2" → "153 2"; names without a number are kept. */
const shortSprint = (name: string) => { const m = name.match(/\((\d+)\)(.*)$/); return m ? `${m[1]}${m[2]}`.trim() : name }
