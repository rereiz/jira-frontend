import { describe, expect, it } from 'vitest'
import type { Issue, Sprint } from './api'
import { burndown, defaultMeasure, rollingMean, throughput, trend, velocity, weekStart } from './reports'

const issue = (key: string, resolved: string | null, extra: Record<string, unknown> = {}) =>
  ({ id: key, key, fields: { summary: key, resolutiondate: resolved, ...extra } }) as unknown as Issue
const sprint = (id: number, start: string, end: string, complete?: string): Sprint =>
  ({ id, name: `S${id}`, state: complete ? 'closed' : 'active', boardId: 1, startDate: `${start}T08:00:00.000Z`, endDate: `${end}T18:00:00.000Z`, ...(complete ? { completeDate: `${complete}T09:00:00.000Z` } : {}) }) as Sprint

describe('burndown', () => {
  const s = sprint(1, '2026-09-07', '2026-09-10')
  const issues = [issue('A', '2026-09-08T10:00:00.000Z'), issue('B', '2026-09-09T10:00:00.000Z'), issue('C', null), issue('D', null)]
  it('counts remaining issues per day with a linear ideal, null after today', () => {
    const b = burndown(s, issues, 'count', undefined, new Date('2026-09-09T12:00:00'))
    expect(b.total).toBe(4)
    expect(b.done).toBe(2)
    expect(b.daysLeft).toBe(1)
    expect(b.points.map((p) => [p.day, p.remaining, +p.ideal.toFixed(2)])).toEqual([
      ['2026-09-07', 4, 4],
      ['2026-09-08', 3, 2.67],
      ['2026-09-09', 2, 1.33],
      ['2026-09-10', null, 0],
    ])
  })
  it('sums story points when measuring points', () => {
    const pts = [issue('A', '2026-09-08T10:00:00.000Z', { sp: 3 }), issue('B', null, { sp: 5 }), issue('C', null, {})]
    const b = burndown(s, pts, 'points', 'sp', new Date('2026-09-08T12:00:00'))
    expect(b.total).toBe(8)
    expect(b.points[1].remaining).toBe(5)
  })
})

describe('velocity', () => {
  it('attributes work to each sprint an issue lists and completion to the sprint window', () => {
    const s1 = sprint(1, '2026-08-10', '2026-08-21', '2026-08-24')
    const s2 = sprint(2, '2026-08-24', '2026-09-04', '2026-09-07')
    const issues = [
      issue('A', '2026-08-15T10:00:00.000Z', { spr: [{ id: 1 }] }), // done in s1
      issue('B', '2026-08-30T10:00:00.000Z', { spr: [{ id: 1 }, { id: 2 }] }), // carried over, done in s2
      issue('C', null, { spr: [{ id: 2 }] }),
    ]
    expect(velocity([s1, s2], issues, 'spr', 'count').map((v) => [v.sprint.id, v.committed, v.completed])).toEqual([[1, 2, 1], [2, 2, 1]])
  })
})

describe('defaultMeasure', () => {
  it('uses points only when at least half the issues are estimated', () => {
    expect(defaultMeasure([issue('A', null, { sp: 3 }), issue('B', null, {})], 'sp')).toBe('points')
    expect(defaultMeasure([issue('A', null, { sp: 3 }), issue('B', null, {}), issue('C', null, {})], 'sp')).toBe('count')
    expect(defaultMeasure([issue('A', null, { sp: 3 })], undefined)).toBe('count')
  })
})

describe('rollingMean', () => {
  it('averages the trailing window and is null before it fills', () => {
    expect(rollingMean([2, 4, 6, 8], 2)).toEqual([null, 3, 5, 7])
    expect(rollingMean([1, 2], 3)).toEqual([null, null])
  })
})

describe('throughput and trend', () => {
  const today = new Date('2026-09-16T12:00:00') // Wednesday; week starts 2026-09-14
  const issues = [
    issue('A', '2026-09-15T10:00:00.000Z'), // this week
    issue('B', '2026-09-09T10:00:00.000Z'), // last week
    issue('C', '2026-09-08T10:00:00.000Z'), // last week
    issue('D', '2026-08-31T10:00:00.000Z'), // two weeks ago (Monday)
    issue('E', '2026-08-30T10:00:00.000Z'), // three weeks ago (Sunday)
    issue('F', '2026-01-01T10:00:00.000Z'), // outside window
    issue('G', null),
  ]
  it('buckets resolved issues by Monday-based week, oldest first', () => {
    expect(throughput(issues, 4, 'count', undefined, today)).toEqual([
      { week: '2026-08-24', value: 1 },
      { week: '2026-08-31', value: 1 },
      { week: '2026-09-07', value: 2 },
      { week: '2026-09-14', value: 1 },
    ])
  })
  it('weekStart handles Sundays', () => {
    expect(weekStart('2026-08-30')).toBe('2026-08-24')
    expect(weekStart('2026-08-31')).toBe('2026-08-31')
  })
  it('trend compares the last n complete weeks with the n before', () => {
    const pts = throughput(issues, 5, 'count', undefined, today) // weeks: 08-17(0) 08-24(1) 08-31(1) 09-07(2) 09-14(partial)
    expect(trend(pts, 2)).toEqual({ recent: 1.5, previous: 0.5, change: 2 })
    expect(trend(pts, 3)).toBeNull()
  })
})
