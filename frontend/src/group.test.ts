import { describe, expect, it } from 'vitest'
import type { Issue } from './api'
import { descendantCounts, dropPlan, groupIssues, labelHue, nestIssues, visibleIssues } from './components/ResultList'

const issue = (key: string, parent?: { key: string; summary: string }) =>
  ({ id: key, key, fields: { summary: key, parent: parent && { key: parent.key, fields: { summary: parent.summary } } } }) as unknown as Issue

describe('groupIssues by epic', () => {
  const issues = [issue('A-1', { key: 'E-2', summary: 'Two' }), issue('A-2'), issue('A-3', { key: 'E-1', summary: 'One' }), issue('A-4', { key: 'E-2', summary: 'Two' })]

  it('orders epic groups by the given rank order, unknown epics next, "No epic" last', () => {
    const groups = groupIssues(issues, 'epic', undefined, ['E-1', 'E-2'])
    expect(groups.map((g) => [g.key, g.issues.map((i) => i.key)])).toEqual([
      ['E-1', ['A-3']],
      ['E-2', ['A-1', 'A-4']],
      [undefined, ['A-2']],
    ])
    const unknownFirst = groupIssues(issues, 'epic', undefined, ['E-2'])
    expect(unknownFirst.map((g) => g.key)).toEqual(['E-2', 'E-1', undefined])
  })

  it('keeps first-seen order without a rank order', () => {
    expect(groupIssues(issues, 'epic').map((g) => g.name)).toEqual(['E-2 Two', 'E-1 One', 'No epic'])
  })
})

describe('dropPlan', () => {
  const keys = ['a', 'b', 'c', 'd']
  it('ranks before the target when moving up', () => expect(dropPlan(keys, 3, 1)).toEqual({ before: 'b' }))
  it('ranks after the target when moving down', () => expect(dropPlan(keys, 0, 2)).toEqual({ after: 'c' }))
  it('is a no-op for same position or invalid indices', () => {
    expect(dropPlan(keys, 1, 1)).toBeNull()
    expect(dropPlan(keys, -1, 1)).toBeNull()
    expect(dropPlan(keys, 1, 4)).toBeNull()
  })
})

it('labelHue is stable and case-insensitive', () => {
  expect(labelHue('SRE')).toBe(labelHue('sre'))
  expect(labelHue('sre')).toBe(labelHue('sre'))
  expect(labelHue('backend')).toBeGreaterThanOrEqual(0)
  expect(labelHue('backend')).toBeLessThan(360)
})

describe('nestIssues', () => {
  const keys = (r: ReturnType<typeof nestIssues>) => r.issues.map((i) => `${'  '.repeat(r.depth.get(i.key) ?? 0)}${i.key}`)
  it('puts each child right after its parent, at any depth, keeping sibling order', () => {
    const list = [issue('S-2', { key: 'E-1', summary: '' }), issue('T-1', { key: 'S-1', summary: '' }), issue('E-1'), issue('X-1'), issue('S-1', { key: 'E-1', summary: '' })]
    expect(keys(nestIssues(list))).toEqual(['E-1', '  S-2', '  S-1', '    T-1', 'X-1'])
  })
  it('leaves children whose parent is not in the list where they were', () => {
    const list = [issue('A-1', { key: 'GONE-1', summary: '' }), issue('A-2')]
    expect(keys(nestIssues(list))).toEqual(['A-1', 'A-2'])
  })
  it('nests within each group only', () => {
    const list = [issue('P-1'), issue('C-1', { key: 'P-1', summary: '' })]
    const g = groupIssues(list, 'none')
    expect(g[0].issues.map((i) => i.key)).toEqual(['P-1', 'C-1'])
    expect(g[0].depth?.get('C-1')).toBe(1)
  })
})

describe('collapsing nested rows', () => {
  // E-1 > S-1 > T-1, E-1 > S-2, X-1
  const list = [issue('E-1'), issue('S-1', { key: 'E-1', summary: '' }), issue('T-1', { key: 'S-1', summary: '' }), issue('S-2', { key: 'E-1', summary: '' }), issue('X-1')]
  const g = groupIssues(list, 'none')[0]
  it('counts all descendants per parent', () => {
    const n = descendantCounts(g)
    expect([n.get('E-1'), n.get('S-1'), n.get('S-2'), n.get('X-1')]).toEqual([3, 1, undefined, undefined])
  })
  it('hides everything below a collapsed parent, at any depth', () => {
    expect(visibleIssues(g, new Set(['S-1'])).map((i) => i.key)).toEqual(['E-1', 'S-1', 'S-2', 'X-1'])
    expect(visibleIssues(g, new Set(['E-1'])).map((i) => i.key)).toEqual(['E-1', 'X-1'])
    expect(visibleIssues(g, new Set()).map((i) => i.key)).toEqual(['E-1', 'S-1', 'T-1', 'S-2', 'X-1'])
  })
})
