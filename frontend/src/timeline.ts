/** Date logic for the Timeline view. Days are local calendar days as "YYYY-MM-DD" strings (what Jira's
 *  Start date and Due date hold); arithmetic goes through UTC day numbers so DST never shifts a bar. */
import { localDay } from './reports'

export type Span = {
  start: string
  end: string
  /** set: the issue's own Start/Due date; due: only a Due date; sprint: from the sprints it is in;
   *  children: an epic without dates, spanning its child issues. Only "set" and "due" are stored dates. */
  kind: 'set' | 'due' | 'sprint' | 'children'
}
export type Zoom = 'weeks' | 'months' | 'quarters'
export const PX_PER_DAY: Record<Zoom, number> = { weeks: 24, months: 6, quarters: 2 }
export const MIN_PX = 0.5, MAX_PX = 80

/** Which header ticks suit a scale: week numbers once a week is wide enough to label, quarters when
 *  months get too narrow for their names. */
export const tickZoom = (px: number): Zoom => (px >= 10 ? 'weeks' : px >= 3 ? 'months' : 'quarters')

/** The scale after grabbing the axis `grabbed` px from its start and dragging `dx` px: the grabbed day
 *  follows the pointer. */
export const stretch = (px: number, grabbed: number, dx: number) =>
  Math.min(MAX_PX, Math.max(MIN_PX, grabbed > 0 ? (px * (grabbed + dx)) / grabbed : px))

export const dayNum = (day: string) => { const [y, m, d] = day.split('-').map(Number); return Date.UTC(y, m - 1, d) / 86_400_000 }
export const fromDayNum = (n: number) => new Date(n * 86_400_000).toISOString().slice(0, 10)
export const addDays = (day: string, n: number) => fromDayNum(dayNum(day) + n)
const min = (a: string, b: string) => (a < b ? a : b)
const max = (a: string, b: string) => (a > b ? a : b)

type SprintLike = { startDate?: string; endDate?: string; completeDate?: string }

/** The issue's own dates, else its latest sprint (the one it is planned in; tickets carried over keep
 *  every earlier sprint in their history, which says nothing about the plan). */
export function ownSpan(fields: Record<string, unknown>, startField: string | undefined, sprintField: string | undefined): Span | null {
  const start = startField ? (fields[startField] as string | null) : null
  const due = fields.duedate as string | null
  if (start && due) return { start: min(start, due), end: max(start, due), kind: 'set' }
  if (start) return { start, end: start, kind: 'set' }
  if (due) return { start: due, end: due, kind: 'due' }
  const sprints = ((sprintField ? fields[sprintField] : null) as SprintLike[] | null ?? []).filter((s) => s.startDate && (s.completeDate || s.endDate))
  if (!sprints.length) return null
  const last = sprints.reduce((a, b) => (b.startDate! > a.startDate! ? b : a))
  return { start: localDay(last.startDate!), end: localDay(last.completeDate ?? last.endDate!), kind: 'sprint' }
}

/** An undated epic spans its children. */
export function unionSpan(spans: (Span | null)[]): Span | null {
  const all = spans.filter((s): s is Span => !!s)
  return all.length ? { start: all.map((s) => s.start).reduce(min), end: all.map((s) => s.end).reduce(max), kind: 'children' } : null
}

export type DragMode = 'move' | 'start' | 'end'

/** New Start/Due dates after dragging a bar (move) or one of its edges by `delta` days. */
export function dragSpan(span: Pick<Span, 'start' | 'end'>, delta: number, mode: DragMode): { start: string; end: string } {
  if (mode === 'move') return { start: addDays(span.start, delta), end: addDays(span.end, delta) }
  if (mode === 'start') return { start: min(addDays(span.start, delta), span.end), end: span.end }
  return { start: span.start, end: max(addDays(span.end, delta), span.start) }
}

/** Visible days: whole months from a month before today (or the earliest bar, at most a year back) to
 *  half a year after today (or the latest bar). Bars starting earlier are cut at the left edge. */
export function viewRange(spans: (Span | null)[], today: string): { from: string; to: string } {
  const all = spans.filter((s): s is Span => !!s)
  const lo = max([addDays(today, -30), ...all.map((s) => s.start)].reduce(min), addDays(today, -365))
  const hi = [addDays(today, 180), ...all.map((s) => s.end)].reduce(max)
  const [y, m] = hi.split('-').map(Number)
  return { from: lo.slice(0, 8) + '01', to: addDays(fromDayNum(Date.UTC(m === 12 ? y + 1 : y, m % 12, 1) / 86_400_000), -1) }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

/** Header ticks: `major` labels a row of spans (months, or quarters), `minor` marks finer units. */
export function ticks(from: string, to: string, zoom: Zoom): { major: { day: string; label: string }[]; minor: { day: string; label: string }[] } {
  const major: { day: string; label: string }[] = [], minor: { day: string; label: string }[] = []
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const [y, m, day] = d.split('-').map(Number)
    const weekday = new Date(Date.UTC(y, m - 1, day)).getUTCDay()
    if (day === 1) {
      if (zoom === 'quarters') {
        if ((m - 1) % 3 === 0) major.push({ day: d, label: `Q${(m - 1) / 3 + 1} ${y}` })
        minor.push({ day: d, label: MONTHS[m - 1] })
      } else major.push({ day: d, label: `${MONTHS[m - 1]} ${y}` })
    }
    if (zoom === 'weeks' && weekday === 1) minor.push({ day: d, label: String(day) })
  }
  return { major, minor }
}
