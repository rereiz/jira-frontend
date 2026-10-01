import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LAG_DELAYS_MS, refreshAfterEdit } from './refresh'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

it('refetches the issue, list and board now and again after each lag delay', () => {
  const invalidateQueries = vi.fn(() => Promise.resolve())
  refreshAfterEdit({ invalidateQueries } as never, 'ABC-1')
  const keys = () => invalidateQueries.mock.calls.map((c: any[]) => c[0].queryKey)
  expect(keys()).toEqual([['issue', 'ABC-1'], ['search'], ['boardIssues'], ['childCounts']])
  for (const [n, ms] of LAG_DELAYS_MS.entries()) {
    vi.advanceTimersByTime(ms - (LAG_DELAYS_MS[n - 1] ?? 0))
    expect(invalidateQueries).toHaveBeenCalledTimes(4 * (n + 2))
  }
})

it('takes several keys for bulk edits', () => {
  const invalidateQueries = vi.fn(() => Promise.resolve())
  refreshAfterEdit({ invalidateQueries } as never, ['ABC-1', 'ABC-2'])
  expect(invalidateQueries.mock.calls.map((c: any[]) => c[0].queryKey)).toEqual([['issue', 'ABC-1'], ['issue', 'ABC-2'], ['search'], ['boardIssues'], ['childCounts']])
})
