import { describe, expect, it } from 'vitest'
import type { BoardConfig, Issue, Status, Transition } from './api'
import { matchesQuick, pickTransition, placeIssues } from './board'

const status = (id: string, name: string): Status => ({ id, name, statusCategory: { key: 'new', name: 'To Do', colorName: 'x' } })
const issue = (key: string, statusId: string, extra: Partial<Issue['fields']> = {}) =>
  ({ id: key, key, fields: { summary: `S ${key}`, status: status(statusId, 's'), labels: [], assignee: null, ...extra } }) as unknown as Issue
const config: BoardConfig = {
  id: 1, name: 'B', type: 'simple',
  columnConfig: { columns: [{ name: 'To Do', statuses: [{ id: '1' }, { id: '2' }] }, { name: 'Done', statuses: [{ id: '9' }] }] },
}

describe('placeIssues', () => {
  it('puts issues in the column owning their status, keeps order, reports unmapped', () => {
    const statuses = new Map([['1', status('1', 'Open')], ['2', status('2', 'Ready')], ['9', status('9', 'Done')]])
    const { columns, unmapped } = placeIssues(config, [issue('A', '2'), issue('B', '9'), issue('C', '1'), issue('D', '7')], statuses)
    expect(columns.map((c) => [c.name, c.statusNames, c.issues.map((i) => i.key)])).toEqual([
      ['To Do', ['Open', 'Ready'], ['A', 'C']],
      ['Done', ['Done'], ['B']],
    ])
    expect(unmapped.map((i) => i.key)).toEqual(['D'])
  })
})

describe('pickTransition', () => {
  const t = (id: string, to: string): Transition => ({ id, name: id, to: status(to, to) })
  it('prefers the first status of the column that has a transition', () => {
    expect(pickTransition([t('b', '2'), t('a', '1')], ['1', '2'])?.id).toBe('a')
    expect(pickTransition([t('b', '2')], ['1', '2'])?.id).toBe('b')
    expect(pickTransition([t('b', '2')], ['9'])).toBeUndefined()
  })
})

describe('matchesQuick', () => {
  const i = issue('QD-1', '1', { summary: 'Fix login', labels: ['SRE'], assignee: { accountId: 'me', displayName: 'Me' } })
  it('filters by text across key, summary, labels and by assignee', () => {
    expect(matchesQuick(i, 'login', 'any')).toBe(true)
    expect(matchesQuick(i, 'sre', 'any')).toBe(true)
    expect(matchesQuick(i, 'qd-1', 'any')).toBe(true)
    expect(matchesQuick(i, 'nope', 'any')).toBe(false)
    expect(matchesQuick(i, '', 'other')).toBe(false)
    expect(matchesQuick(i, '', 'me')).toBe(true)
    expect(matchesQuick(i, '', 'unassigned')).toBe(false)
    expect(matchesQuick(issue('QD-2', '1'), '', 'unassigned')).toBe(true)
  })
})
