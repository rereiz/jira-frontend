import { describe, expect, it } from 'vitest'
import type { Issue } from './api'
import { dropPlan, groupIssues, labelHue } from './components/ResultList'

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
