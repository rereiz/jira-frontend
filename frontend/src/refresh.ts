import type { QueryClient } from '@tanstack/react-query'

/** Two things lag behind an edit: Jira's search index (list and board queries) and Jira Automation rules
 *  such as "assign to me on In Progress", which run a few seconds after a transition. A single refetch right
 *  after the edit sees the old state, so we refetch again once each delay has passed. */
export const LAG_DELAYS_MS = [2500, 6000]

/** Refetches the edited issues, the list and the board now, then again after each lag delay. */
export function refreshAfterEdit(qc: QueryClient, keys: string | string[]): Promise<unknown> {
  const ks = typeof keys === 'string' ? [keys] : keys
  const run = () => Promise.all([
    ...ks.map((k) => qc.invalidateQueries({ queryKey: ['issue', k] })),
    qc.invalidateQueries({ queryKey: ['search'] }),
    qc.invalidateQueries({ queryKey: ['boardIssues'] }),
    qc.invalidateQueries({ queryKey: ['childCounts'] }),
  ])
  for (const ms of LAG_DELAYS_MS) setTimeout(run, ms)
  return run()
}
