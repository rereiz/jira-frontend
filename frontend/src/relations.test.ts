import { expect, it, vi } from 'vitest'
import { createLinks, groupLinks, linkBody, linkPhrases, type IssueLink } from './relations'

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

const types = [{ id: '1', name: 'Blocks', outward: 'blocks', inward: 'is blocked by' }, { id: '2', name: 'Relates', outward: 'relates to', inward: 'relates to' }]

it('offers both readings of a link type, symmetric ones once', () =>
  expect(linkPhrases(types).map((p) => p.label)).toEqual(['blocks', 'is blocked by', 'relates to']))

it('builds the link so it reads from the starting ticket', () => {
  const [blocks, blockedBy] = linkPhrases(types)
  // Same shape as Jira's own record for "A-1 blocks A-2" (GET /issueLink/{id}).
  expect(linkBody(blocks, 'A-1', 'A-2')).toEqual({ type: { name: 'Blocks' }, inwardIssue: { key: 'A-1' }, outwardIssue: { key: 'A-2' } })
  expect(linkBody(blockedBy, 'A-1', 'A-2')).toEqual({ type: { name: 'Blocks' }, inwardIssue: { key: 'A-2' }, outwardIssue: { key: 'A-1' } })
})

it('counts a link as created when Jira answers 201 with an empty body', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 201 })))
  const r = await createLinks(linkPhrases(types)[0], [{ from: 'A-1', to: 'A-2', report: 'A-2' }])
  vi.unstubAllGlobals()
  expect(r).toEqual({ ok: ['A-2'], failed: [] })
})
