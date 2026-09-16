import type { Issue, Sprint } from './api'

export type Measure = 'count' | 'points'

export const localDay = (iso: string | Date): string => {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const addDays = (day: string, n: number): string => {
  const [y, m, d] = day.split('-').map(Number)
  return localDay(new Date(y, m - 1, d + n))
}

export const valueOf = (issue: Issue, measure: Measure, pointsField?: string): number =>
  measure === 'points' ? Number((pointsField && issue.fields[pointsField]) ?? 0) : 1

const resolvedDay = (issue: Issue): string | null => {
  const r = issue.fields.resolutiondate as string | null | undefined
  return r ? localDay(r) : null
}

export type BurndownPoint = { day: string; remaining: number | null; ideal: number }
export type Burndown = { total: number; done: number; points: BurndownPoint[]; daysLeft: number }

/** Remaining work per calendar day of the sprint (current scope, resolved by resolutiondate) against a straight ideal line. */
export function burndown(sprint: Pick<Sprint, 'startDate' | 'endDate' | 'completeDate'>, issues: Issue[], measure: Measure, pointsField: string | undefined, today = new Date()): Burndown {
  const start = localDay(sprint.startDate!)
  const end = localDay(sprint.completeDate ?? sprint.endDate!)
  const todayDay = localDay(today)
  const total = issues.reduce((s, i) => s + valueOf(i, measure, pointsField), 0)
  const days: string[] = []
  for (let d = start; d <= end && days.length < 120; d = addDays(d, 1)) days.push(d)
  if (days.length < 2) days.push(addDays(start, 1))
  const points = days.map((day, idx) => {
    const ideal = total * (1 - idx / (days.length - 1))
    if (day > todayDay) return { day, remaining: null, ideal }
    const doneBy = issues.filter((i) => { const r = resolvedDay(i); return r !== null && r <= day }).reduce((s, i) => s + valueOf(i, measure, pointsField), 0)
    return { day, remaining: total - doneBy, ideal }
  })
  const done = issues.filter((i) => resolvedDay(i) !== null).reduce((s, i) => s + valueOf(i, measure, pointsField), 0)
  const daysLeft = Math.max(0, days.filter((d) => d > todayDay).length)
  return { total, done, points, daysLeft }
}

export type VelocityBar = { sprint: Sprint; committed: number; completed: number }

/** Per closed sprint: work listing the sprint (committed) and the part of it resolved within the sprint window (completed). */
export function velocity(sprints: Sprint[], issues: Issue[], sprintField: string, measure: Measure, pointsField?: string): VelocityBar[] {
  return sprints.map((sprint) => {
    const start = localDay(sprint.startDate!)
    const end = localDay(sprint.completeDate ?? sprint.endDate!)
    const inSprint = issues.filter((i) => ((i.fields[sprintField] as Sprint[] | null) ?? []).some((s) => s.id === sprint.id))
    const committed = inSprint.reduce((s, i) => s + valueOf(i, measure, pointsField), 0)
    const completed = inSprint.filter((i) => { const r = resolvedDay(i); return r !== null && r >= start && r <= end }).reduce((s, i) => s + valueOf(i, measure, pointsField), 0)
    return { sprint, committed, completed }
  })
}

/** Points when at least half the issues are estimated, else issue count. */
export const defaultMeasure = (issues: Issue[], pointsField?: string): Measure =>
  pointsField && issues.length > 0 && issues.filter((i) => i.fields[pointsField] != null).length * 2 >= issues.length ? 'points' : 'count'

/** Rolling mean over the previous `n` values (inclusive); null until `n` values exist. */
export function rollingMean(values: number[], n: number): (number | null)[] {
  return values.map((_, i) => (i + 1 < n ? null : values.slice(i + 1 - n, i + 1).reduce((s, v) => s + v, 0) / n))
}

/** Monday (local) of the week containing `day`. */
export const weekStart = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number)
  const date = new Date(y, m - 1, d)
  const offset = (date.getDay() + 6) % 7
  return localDay(new Date(y, m - 1, d - offset))
}

export type WeekPoint = { week: string; value: number }

/** Work resolved per calendar week for the last `weeks` weeks, oldest first, including the current partial week. */
export function throughput(issues: Issue[], weeks: number, measure: Measure, pointsField: string | undefined, today = new Date()): WeekPoint[] {
  const thisWeek = weekStart(localDay(today))
  const buckets = new Map<string, number>()
  for (let i = weeks - 1; i >= 0; i--) buckets.set(weekStart(addDays(thisWeek, -7 * i)), 0)
  for (const issue of issues) {
    const r = resolvedDay(issue)
    if (!r) continue
    const w = weekStart(r)
    if (buckets.has(w)) buckets.set(w, buckets.get(w)! + valueOf(issue, measure, pointsField))
  }
  return [...buckets].map(([week, value]) => ({ week, value }))
}

/** Relative change of the mean of the last `n` complete weeks against the `n` before them; null if not enough data. */
export function trend(points: WeekPoint[], n: number): { recent: number; previous: number; change: number | null } | null {
  const complete = points.slice(0, -1) // drop the current partial week
  if (complete.length < 2 * n) return null
  const mean = (xs: WeekPoint[]) => xs.reduce((s, p) => s + p.value, 0) / xs.length
  const recent = mean(complete.slice(-n))
  const previous = mean(complete.slice(-2 * n, -n))
  return { recent, previous, change: previous > 0 ? (recent - previous) / previous : null }
}
