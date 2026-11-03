import { describe, expect, it } from 'vitest'
import { addDays, dragSpan, MAX_PX, MIN_PX, ownSpan, stretch, tickZoom, ticks, unionSpan, viewRange } from './timeline'

describe('ownSpan', () => {
  const f = (o: Record<string, unknown>) => ({ duedate: null, ...o })
  it('uses Start and Due date, in order', () => {
    expect(ownSpan(f({ s: '2026-11-01', duedate: '2026-11-20' }), 's', undefined)).toEqual({ start: '2026-11-01', end: '2026-11-20', kind: 'set' })
    expect(ownSpan(f({ s: '2026-11-20', duedate: '2026-11-01' }), 's', undefined)).toEqual({ start: '2026-11-01', end: '2026-11-20', kind: 'set' })
  })
  it('marks a lone due date', () => {
    expect(ownSpan(f({ duedate: '2026-12-01' }), 's', undefined)).toEqual({ start: '2026-12-01', end: '2026-12-01', kind: 'due' })
  })
  it('falls back to its latest sprint, using the completion date of a closed one', () => {
    const sprints = [
      { startDate: '2026-10-15T08:00:00.000Z', endDate: '2026-10-28T16:00:00.000Z' },
      { startDate: '2022-06-01T08:00:00.000Z', endDate: '2022-06-14T16:00:00.000Z', completeDate: '2022-06-15T09:00:00.000Z' },
      { name: 'future, no dates' },
    ]
    expect(ownSpan(f({ sp: sprints }), 's', 'sp')).toEqual({ start: '2026-10-15', end: '2026-10-28', kind: 'sprint' })
    expect(ownSpan(f({ sp: sprints.slice(1) }), 's', 'sp')).toEqual({ start: '2022-06-01', end: '2022-06-15', kind: 'sprint' })
    expect(ownSpan(f({ sp: [] }), 's', 'sp')).toBeNull()
  })
})

describe('unionSpan', () => {
  it('spans all child spans', () => {
    expect(unionSpan([{ start: '2026-10-05', end: '2026-10-10', kind: 'set' }, null, { start: '2026-09-01', end: '2026-09-03', kind: 'sprint' }]))
      .toEqual({ start: '2026-09-01', end: '2026-10-10', kind: 'children' })
    expect(unionSpan([null])).toBeNull()
  })
})

describe('dragSpan', () => {
  const s = { start: '2026-10-30', end: '2026-11-02' }
  it('moves both dates across a month end', () => {
    expect(dragSpan(s, 3, 'move')).toEqual({ start: '2026-11-02', end: '2026-11-05' })
  })
  it('resizes one edge without crossing the other', () => {
    expect(dragSpan(s, -5, 'start')).toEqual({ start: '2026-10-25', end: '2026-11-02' })
    expect(dragSpan(s, 10, 'start')).toEqual({ start: '2026-11-02', end: '2026-11-02' })
    expect(dragSpan(s, -10, 'end')).toEqual({ start: '2026-10-30', end: '2026-10-30' })
  })
  it('is not shifted by daylight saving changes', () => {
    expect(addDays('2026-10-24', 2)).toBe('2026-10-26')
    expect(addDays('2026-03-28', 2)).toBe('2026-03-30')
  })
})

describe('viewRange and ticks', () => {
  it('covers whole months around today and every bar', () => {
    expect(viewRange([], '2026-10-29')).toEqual({ from: '2026-09-01', to: '2027-04-30' })
    expect(viewRange([{ start: '2026-01-15', end: '2027-12-02', kind: 'set' }], '2026-10-29')).toEqual({ from: '2026-01-01', to: '2027-12-31' })
    expect(viewRange([{ start: '2022-06-01', end: '2022-06-15', kind: 'sprint' }], '2026-10-29').from).toBe('2025-10-01')
  })
  it('labels months, weeks (Mondays) and quarters', () => {
    const w = ticks('2026-10-01', '2026-11-30', 'weeks')
    expect(w.major.map((t) => t.label)).toEqual(['Oct 2026', 'Nov 2026'])
    expect(w.minor.slice(0, 2)).toEqual([{ day: '2026-10-05', label: '5' }, { day: '2026-10-12', label: '12' }])
    const q = ticks('2026-09-01', '2027-01-31', 'quarters')
    expect(q.major.map((t) => t.label)).toEqual(['Q4 2026', 'Q1 2027'])
    expect(q.minor.map((t) => t.label)).toEqual(['Sep', 'Oct', 'Nov', 'Dec', 'Jan'])
  })
})

describe('stretch and tickZoom', () => {
  it('keeps the grabbed day under the pointer, within limits', () => {
    expect(stretch(6, 600, 300)).toBe(9) // day 100 moves from 600 px to 900 px
    expect(stretch(6, 600, -300)).toBe(3)
    expect(stretch(6, 600, -700)).toBe(MIN_PX)
    expect(stretch(60, 600, 600)).toBe(MAX_PX)
    expect(stretch(6, 0, 50)).toBe(6)
  })
  it('picks ticks that fit the scale', () => {
    expect([24, 10, 6, 3, 2, 0.5].map(tickZoom)).toEqual(['weeks', 'weeks', 'months', 'months', 'quarters', 'quarters'])
  })
})
