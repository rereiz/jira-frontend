import { expect, it } from 'vitest'
import { groupLinks, type IssueLink } from './relations'

const other = (key: string, cat: 'new' | 'indeterminate' | 'done' = 'new') =>
  ({ key, fields: { summary: key, status: { id: '1', name: cat, statusCategory: { key: cat, name: cat, colorName: '' } }, issuetype: { id: 't', name: 'Story' } } })
const link = (name: string, outward: string, inward: string, dir: 'out' | 'in', key: string, cat?: 'new' | 'done'): IssueLink =>
  ({ id: key, type: { name, outward, inward }, ...(dir === 'out' ? { outwardIssue: other(key, cat) } : { inwardIssue: other(key, cat) }) })

it('groups links by how they read from this ticket, blockers first', () => {
  const groups = groupLinks([
    link('Relates', 'relates to', 'relates to', 'out', 'A-1'),
    link('Blocks', 'blocks', 'is blocked by', 'out', 'A-2'),
    link('Blocks', 'blocks', 'is blocked by', 'in', 'A-3'),
    link('Relates', 'relates to', 'relates to', 'in', 'A-4'),
    link('Blocks', 'blocks', 'is blocked by', 'in', 'A-5', 'done'),
  ])
  expect(groups.map((g) => [g.label, g.issues.map((i) => i.key), g.blockedBy])).toEqual([
    ['is blocked by', ['A-3', 'A-5'], true],
    ['blocks', ['A-2'], false],
    ['relates to', ['A-1', 'A-4'], false],
  ])
})

it('handles tickets without links', () => expect(groupLinks(undefined)).toEqual([]))
