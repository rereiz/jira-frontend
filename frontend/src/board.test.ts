import { describe, expect, it } from 'vitest'
import type { BoardConfig, Issue, Status, Transition } from './api'
import { boardEpics, matchesQuick, parseBoardAssignees, parseHiddenColumns, pickTransition, placeIssues, toggleColumn } from './board'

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
  const i = issue('ABC-1', '1', { summary: 'Fix login', labels: ['SRE'], assignee: { accountId: 'me', displayName: 'Me' } })
  const q = (over: Partial<Parameters<typeof matchesQuick>[1]>) => ({ text: '', assignees: [], epics: [], labels: [], ...over })
  it('filters by text across key, summary, labels and by assignee', () => {
    expect(matchesQuick(i, q({ text: 'login' }))).toBe(true)
    expect(matchesQuick(i, q({ text: 'sre' }))).toBe(true)
    expect(matchesQuick(i, q({ text: 'abc-1' }))).toBe(true)
    expect(matchesQuick(i, q({ text: 'nope' }))).toBe(false)
    expect(matchesQuick(i, q({ assignees: ['other'] }))).toBe(false)
    expect(matchesQuick(i, q({ assignees: ['me'] }))).toBe(true)
    expect(matchesQuick(i, q({ assignees: ['unassigned'] }))).toBe(false)
    expect(matchesQuick(issue('ABC-2', '1'), q({ assignees: ['unassigned'] }))).toBe(true)
  })
  it('several assignees: any of them, e.g. me and unassigned', () => {
    const both = q({ assignees: ['me', 'unassigned'] })
    expect(matchesQuick(i, both)).toBe(true)
    expect(matchesQuick(issue('ABC-2', '1'), both)).toBe(true)
    expect(matchesQuick(issue('ABC-7', '1', { assignee: { accountId: 'other', displayName: 'O' } }), both)).toBe(false)
  })
  it('reads the remembered board assignees, including the old single value', () => {
    expect(parseBoardAssignees(null)).toBeUndefined()
    expect(parseBoardAssignees('["a","unassigned"]')).toEqual(['a', 'unassigned'])
    expect(parseBoardAssignees('[]')).toEqual([])
    expect(parseBoardAssignees('any')).toEqual([])
    expect(parseBoardAssignees('unassigned')).toEqual(['unassigned'])
    expect(parseBoardAssignees('70121:abc')).toEqual(['70121:abc'])
  })
  it('filters by epic (parent key or none) and labels (any of)', () => {
    const withEpic = issue('ABC-3', '1', { parent: { id: '1', key: 'E-1', fields: { summary: 'Epic', issuetype: { id: 'x', name: 'Epic' } } }, labels: ['a'] })
    expect(matchesQuick(withEpic, q({ epics: ['E-1'] }))).toBe(true)
    expect(matchesQuick(withEpic, q({ epics: ['E-2'] }))).toBe(false)
    expect(matchesQuick(withEpic, q({ epics: ['none'] }))).toBe(false)
    expect(matchesQuick(i, q({ epics: ['none'] }))).toBe(true)
    expect(matchesQuick(withEpic, q({ labels: ['a', 'z'] }))).toBe(true)
    expect(matchesQuick(withEpic, q({ labels: ['A'] }))).toBe(true) // case-insensitive
    expect(matchesQuick(withEpic, q({ labels: ['z'] }))).toBe(false)
  })
  it('filters by component (any of) and Tempo account, with "not"', () => {
    const c = issue('ABC-5', '1', { components: [{ id: '1', name: 'qbank' }, { id: '2', name: 'qportal' }], customfield_1: { id: 2, value: 'Roadmap' } })
    const bare = issue('ABC-6', '1')
    expect(matchesQuick(c, q({ components: ['qportal', 'x'] }))).toBe(true)
    expect(matchesQuick(c, q({ components: ['x'] }))).toBe(false)
    expect(matchesQuick(bare, q({ components: ['qbank'] }))).toBe(false)
    expect(matchesQuick(c, q({ components: ['qbank'], componentsNot: true }))).toBe(false)
    expect(matchesQuick(bare, q({ components: ['qbank'], componentsNot: true }))).toBe(true)
    expect(matchesQuick(c, q({ accounts: ['2'], accountField: 'customfield_1' }))).toBe(true)
    expect(matchesQuick(c, q({ accounts: ['3'], accountField: 'customfield_1' }))).toBe(false)
    expect(matchesQuick(bare, q({ accounts: ['2'], accountField: 'customfield_1' }))).toBe(false)
    expect(matchesQuick(c, q({ accounts: ['2'], accountsNot: true, accountField: 'customfield_1' }))).toBe(false)
    expect(matchesQuick(bare, q({ accounts: ['2'], accountsNot: true, accountField: 'customfield_1' }))).toBe(true)
  })
  it('a subtask counts under its story\'s epic; stories are not offered as epics', () => {
    const par = (key: string, summary: string) => ({ id: key, key, fields: { summary, issuetype: { id: 'x', name: 'x' } } })
    const story = issue('S-1', '1', { parent: par('E-1', 'Epic one') })
    const sub = issue('S-2', '1', { parent: par('S-1', 'Story'), issuetype: { id: 's', name: 'Sub-task', subtask: true } })
    const orphan = issue('S-3', '1', { parent: par('S-9', 'Elsewhere'), issuetype: { id: 's', name: 'Sub-task', subtask: true } })
    const { epics, epicOf } = boardEpics([story, sub, orphan])
    expect([...epics]).toEqual([['E-1', 'Epic one']])
    expect(matchesQuick(sub, q({ epics: ['E-1'], epicOf }))).toBe(true)
    expect(matchesQuick(sub, q({ epics: ['none'], epicOf }))).toBe(false)
    expect(matchesQuick(orphan, q({ epics: ['none'], epicOf }))).toBe(true)
  })
  it('negates epic and labels: excludes matching cards, keeps the rest', () => {
    const withEpic = issue('ABC-3', '1', { parent: { id: '1', key: 'E-1', fields: { summary: 'Epic', issuetype: { id: 'x', name: 'Epic' } } }, labels: ['a', 'b'] })
    const bare = issue('ABC-4', '1')
    expect(matchesQuick(withEpic, q({ epics: ['E-1'], epicsNot: true }))).toBe(false)
    expect(matchesQuick(withEpic, q({ epics: ['E-2'], epicsNot: true }))).toBe(true)
    expect(matchesQuick(bare, q({ epics: ['E-1'], epicsNot: true }))).toBe(true)
    expect(matchesQuick(bare, q({ epics: ['none'], epicsNot: true }))).toBe(false) // "not No epic" = has an epic
    expect(matchesQuick(withEpic, q({ epics: ['none'], epicsNot: true }))).toBe(true)
    expect(matchesQuick(withEpic, q({ labels: ['B'], labelsNot: true }))).toBe(false) // any selected label excludes, case-insensitive
    expect(matchesQuick(withEpic, q({ labels: ['z'], labelsNot: true }))).toBe(true)
    expect(matchesQuick(bare, q({ labels: ['a'], labelsNot: true }))).toBe(true)
    expect(matchesQuick(bare, q({ labelsNot: true }))).toBe(true) // nothing selected = no filter
  })
})

describe('hidden columns', () => {
  it('toggles a column per board without touching other boards', () => {
    const a = toggleColumn({}, 186, 'UI Design needed')
    expect(a).toEqual({ 186: ['UI Design needed'] })
    const b = toggleColumn(a, 48, 'Done')
    expect(b).toEqual({ 186: ['UI Design needed'], 48: ['Done'] })
    expect(toggleColumn(b, 186, 'UI Design needed')).toEqual({ 48: ['Done'] })
  })
  it('reads stored settings defensively', () => {
    expect(parseHiddenColumns('{"186":["UI Design needed"],"x":"bad"}')).toEqual({ 186: ['UI Design needed'] })
    expect(parseHiddenColumns('not json')).toEqual({})
    expect(parseHiddenColumns(null)).toEqual({})
  })
})
