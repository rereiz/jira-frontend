import { describe, expect, it } from 'vitest'
import { clearParentEdit, labelEdit, parseIssueKey, setParentEdit } from './bulk'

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
