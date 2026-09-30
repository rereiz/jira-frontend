import { describe, expect, it, vi } from 'vitest'
import { jira } from './api'
import { bulkEdit, clearParentEdit, labelEdit, parseIssueKey, setParentEdit } from './bulk'

vi.mock('./api', () => ({ jira: vi.fn(() => Promise.resolve()) }))

describe('bulkEdit', () => {
  it('suppresses watcher emails unless asked to notify', async () => {
    const calls = vi.mocked(jira).mock.calls
    await bulkEdit(['ABC-1', 'ABC-2'], labelEdit('add', 'x'))
    expect(calls.map((c) => c[0]).sort()).toEqual(['rest/api/3/issue/ABC-1?notifyUsers=false', 'rest/api/3/issue/ABC-2?notifyUsers=false'])
    calls.length = 0
    await bulkEdit(['ABC-1'], labelEdit('add', 'x'), true)
    expect(calls.map((c) => c[0])).toEqual(['rest/api/3/issue/ABC-1'])
  })
})

describe('bulk edit bodies', () => {
  it('builds label add/remove', () => {
    expect(labelEdit('add', 'SRE')).toEqual({ update: { labels: [{ add: 'SRE' }] } })
    expect(labelEdit('remove', 'SRE')).toEqual({ update: { labels: [{ remove: 'SRE' }] } })
  })
  it('builds parent set/clear', () => {
    expect(setParentEdit('ABC-1')).toEqual({ fields: { parent: { key: 'ABC-1' } } })
    expect(clearParentEdit()).toEqual({ update: { parent: [{ set: { none: true } }] } })
  })
})

describe('parseIssueKey', () => {
  it('extracts a leading key from a datalist label', () => {
    expect(parseIssueKey('ABC-8322 — Upgrade the database')).toBe('ABC-8322')
    expect(parseIssueKey('  abc-12 ')).toBe('ABC-12')
  })
  it('rejects text without a key', () => {
    expect(parseIssueKey('pg_vector')).toBeNull()
    expect(parseIssueKey('ABC-')).toBeNull()
    expect(parseIssueKey('')).toBeNull()
  })
})
