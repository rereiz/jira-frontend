import { describe, expect, it } from 'vitest'
import { countJql, defaultFilter, labelVariants, quote, toJql, type FilterState } from './jql'

const f = (over: Partial<FilterState>): FilterState => ({ ...defaultFilter, involvement: 'any', unresolvedOnly: false, ...over })

describe('toJql', () => {
  it('compiles the default "My work" view', () => {
    expect(toJql(defaultFilter)).toEqual({
      jql: '(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser()) AND resolution is EMPTY ORDER BY updated DESC',
      bounded: true,
    })
  })

  it('quotes and escapes values', () => {
    expect(quote('a "b" \\c')).toBe('"a \\"b\\" \\\\c"')
    expect(toJql(f({ text: ' say "hi" ' })).jql).toBe('text ~ "say \\"hi\\"" ORDER BY updated DESC')
  })

  it('named statuses take precedence over categories', () => {
    const both = f({ statuses: ['IN REVIEW'], statusCategories: ['new'], projects: ['QD'] })
    expect(toJql(both).jql).toBe('project in ("QD") AND status in ("IN REVIEW") ORDER BY updated DESC')
    const cats = f({ statusCategories: ['new', 'indeterminate'], projects: ['QD'] })
    expect(toJql(cats).jql).toBe('project in ("QD") AND statusCategory in ("To Do", "In Progress") ORDER BY updated DESC')
  })

  it('labels any vs all', () => {
    const base = { projects: ['QD'], labels: ['SRE', 'observability'] }
    expect(toJql(f({ ...base })).jql).toBe('project in ("QD") AND labels in ("SRE", "observability") ORDER BY updated DESC')
    expect(toJql(f({ ...base, labelsMode: 'all' })).jql).toBe(
      'project in ("QD") AND labels = "SRE" AND labels = "observability" ORDER BY updated DESC',
    )
  })

  it('labels match every case variant Jira has', () => {
    const variants = labelVariants(['SRE', 'sre', 'AWS', 'other'])
    expect(variants).toEqual({ sre: ['SRE', 'sre'], aws: ['AWS'], other: ['other'] })
    expect(toJql(f({ projects: ['QD'], labels: ['sre', 'AWS'] }), variants).jql).toBe(
      'project in ("QD") AND labels in ("SRE", "sre", "AWS") ORDER BY updated DESC',
    )
    expect(toJql(f({ projects: ['QD'], labels: ['sre', 'AWS'], labelsMode: 'all' }), variants).jql).toBe(
      'project in ("QD") AND labels in ("SRE", "sre") AND labels = "AWS" ORDER BY updated DESC',
    )
    expect(toJql(f({ projects: ['QD'], labels: ['New'] }), variants).jql).toBe('project in ("QD") AND labels in ("New") ORDER BY updated DESC')
  })

  it('sprint variants', () => {
    expect(toJql(f({ sprint: 'active' })).jql).toBe('sprint in openSprints() ORDER BY updated DESC')
    expect(toJql(f({ sprint: 'future' })).jql).toBe('sprint in futureSprints() ORDER BY updated DESC')
    expect(toJql(f({ sprint: { id: 1795, name: 'x' }, projects: ['QD'] })).jql).toBe(
      'project in ("QD") AND sprint = 1795 ORDER BY updated DESC',
    )
    expect(toJql(f({ sprint: 'none', projects: ['QD'] })).jql).toBe('project in ("QD") AND sprint is EMPTY ORDER BY updated DESC')
  })

  it('epic variants', () => {
    expect(toJql(f({ epics: ['QD-1', 'QD-2'] })).jql).toBe('parent in ("QD-1", "QD-2") ORDER BY updated DESC')
    expect(toJql(f({ epics: ['none'] })).jql).toBe('parent is EMPTY ORDER BY updated DESC')
    expect(toJql(f({ epics: ['QD-1', 'none'] })).jql).toBe('(parent in ("QD-1") OR parent is EMPTY) ORDER BY updated DESC')
  })

  it('assignee variants', () => {
    expect(toJql(f({ assignee: 'me' })).jql).toBe('assignee = currentUser() ORDER BY updated DESC')
    expect(toJql(f({ assignee: 'unassigned' })).jql).toBe('assignee is EMPTY ORDER BY updated DESC')
    expect(toJql(f({ assignee: { accountId: '70121:abc', displayName: 'T' } })).jql).toBe(
      'assignee = "70121:abc" ORDER BY updated DESC',
    )
  })

  it('falls back to a bounded query when nothing restricts the result', () => {
    expect(toJql(f({ unresolvedOnly: true, labels: ['SRE'] }))).toEqual({
      jql: 'labels in ("SRE") AND resolution is EMPTY AND updated >= -30d ORDER BY updated DESC',
      bounded: false,
    })
    expect(toJql(f({ updatedWithinDays: 7, orderBy: { field: 'created', dir: 'ASC' } }))).toEqual({
      jql: 'updated >= -7d ORDER BY created ASC',
      bounded: true,
    })
  })

  it('raw JQL passes through verbatim', () => {
    expect(toJql(f({ raw: 'key = QD-1' }))).toEqual({ jql: 'key = QD-1', bounded: true })
  })
})

describe('countJql', () => {
  it('strips the ORDER BY clause', () => {
    expect(countJql('project = QD ORDER BY updated DESC')).toBe('project = QD')
    expect(countJql('project = QD order by Rank ASC, key DESC')).toBe('project = QD')
    expect(countJql('project = QD')).toBe('project = QD')
  })
})
