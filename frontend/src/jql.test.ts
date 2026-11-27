import { describe, expect, it } from 'vitest'
import { countJql, defaultFilter, issueKeys, labelVariants, quote, toJql, type FilterState } from './jql'

const f = (over: Partial<FilterState>): FilterState => ({ ...defaultFilter, involvement: 'any', unresolvedOnly: false, ...over })

describe('toJql', () => {
  it('compiles the default "My work" view', () => {
    expect(toJql(defaultFilter)).toEqual({
      jql: '(assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser()) AND resolution is EMPTY ORDER BY updated DESC',
      bounded: true,
    })
  })

  it('an issue key in the text box looks up that issue and its children, ignoring other filters', () => {
    expect(toJql({ ...defaultFilter, text: 'ABC-6706' }).jql).toBe('key in (ABC-6706) OR (parent in (ABC-6706) AND resolution is EMPTY) ORDER BY updated DESC')
    expect(toJql(f({ text: ' abc-1, ABC-2 abc-1 ', projects: ['XYZ'] })).jql).toBe('key in (ABC-1, ABC-2) OR parent in (ABC-1, ABC-2) ORDER BY updated DESC')
    expect(issueKeys('ABC-1 fix login')).toBeNull()
    expect(issueKeys('ABC-')).toBeNull()
    expect(issueKeys('')).toBeNull()
  })

  it('quotes and escapes values', () => {
    expect(quote('a "b" \\c')).toBe('"a \\"b\\" \\\\c"')
    expect(toJql(f({ text: ' say "hi" ' })).jql).toBe('text ~ "say \\"hi\\"" ORDER BY updated DESC')
  })

  it('named statuses and categories combine with OR', () => {
    const both = f({ statuses: ['IN REVIEW'], statusCategories: ['new'], projects: ['ABC'] })
    expect(toJql(both).jql).toBe('project in ("ABC") AND (status in ("IN REVIEW") OR statusCategory in ("To Do")) ORDER BY updated DESC')
    const cats = f({ statusCategories: ['new', 'indeterminate'], projects: ['ABC'] })
    expect(toJql(cats).jql).toBe('project in ("ABC") AND statusCategory in ("To Do", "In Progress") ORDER BY updated DESC')
  })

  it('labels any vs all', () => {
    const base = { projects: ['ABC'], labels: ['SRE', 'observability'] }
    expect(toJql(f({ ...base })).jql).toBe('project in ("ABC") AND labels in ("SRE", "observability") ORDER BY updated DESC')
    expect(toJql(f({ ...base, labelsMode: 'all' })).jql).toBe(
      'project in ("ABC") AND labels = "SRE" AND labels = "observability" ORDER BY updated DESC',
    )
  })

  it('labels match every case variant Jira has', () => {
    const variants = labelVariants(['SRE', 'sre', 'AWS', 'other'])
    expect(variants).toEqual({ sre: ['SRE', 'sre'], aws: ['AWS'], other: ['other'] })
    expect(toJql(f({ projects: ['ABC'], labels: ['sre', 'AWS'] }), variants).jql).toBe(
      'project in ("ABC") AND labels in ("SRE", "sre", "AWS") ORDER BY updated DESC',
    )
    expect(toJql(f({ projects: ['ABC'], labels: ['sre', 'AWS'], labelsMode: 'all' }), variants).jql).toBe(
      'project in ("ABC") AND labels in ("SRE", "sre") AND labels = "AWS" ORDER BY updated DESC',
    )
    expect(toJql(f({ projects: ['ABC'], labels: ['New'] }), variants).jql).toBe('project in ("ABC") AND labels in ("New") ORDER BY updated DESC')
  })

  it('negated selections use not in and keep empties for labels and epics', () => {
    expect(toJql(f({ projects: ['ABC'], statuses: ['Done', 'REJECTED'], negate: ['status'] })).jql).toBe(
      'project in ("ABC") AND status not in ("Done", "REJECTED") ORDER BY updated DESC',
    )
    expect(toJql(f({ projects: ['ABC'], statusCategories: ['done'], negate: ['status'] })).jql).toBe(
      'project in ("ABC") AND statusCategory not in ("Done") ORDER BY updated DESC',
    )
    expect(toJql(f({ projects: ['ABC'], statuses: ['REJECTED'], statusCategories: ['done'], negate: ['status'] })).jql).toBe(
      'project in ("ABC") AND status not in ("REJECTED") AND statusCategory not in ("Done") ORDER BY updated DESC',
    )
    expect(toJql(f({ projects: ['ABC'], issueTypes: ['Epic'], negate: ['issueTypes'] })).jql).toBe('project in ("ABC") AND issuetype not in ("Epic") ORDER BY updated DESC')
    expect(toJql(f({ projects: ['ABC'], labels: ['SRE'], negate: ['labels'] })).jql).toBe(
      'project in ("ABC") AND (labels not in ("SRE") OR labels is EMPTY) ORDER BY updated DESC',
    )
    expect(toJql(f({ projects: ['ABC'], epics: ['E-1'], negate: ['epics'] })).jql).toBe(
      'project in ("ABC") AND (parent not in ("E-1") OR parent is EMPTY) ORDER BY updated DESC',
    )
    expect(toJql(f({ projects: ['ABC'], epics: ['none'], negate: ['epics'] })).jql).toBe('project in ("ABC") AND parent is not EMPTY ORDER BY updated DESC')
    expect(toJql(f({ projects: ['ABC'], epics: ['E-1', 'none'], negate: ['epics'] })).jql).toBe('project in ("ABC") AND parent not in ("E-1") ORDER BY updated DESC')
  })

  it('a negated status alone does not bound the query', () => {
    expect(toJql(f({ statuses: ['Done'], negate: ['status'] }))).toEqual({
      jql: 'status not in ("Done") AND updated >= -30d ORDER BY updated DESC',
      bounded: false,
    })
  })

  it('components and Tempo accounts: in, not in (keeping empties), never bounding', () => {
    expect(toJql(f({ projects: ['ABC'], components: ['qbank', 'a "b"'] })).jql).toBe('project in ("ABC") AND component in ("qbank", "a \\"b\\"") ORDER BY updated DESC')
    expect(toJql(f({ projects: ['ABC'], components: ['qbank'], negate: ['components'] })).jql).toBe(
      'project in ("ABC") AND (component not in ("qbank") OR component is EMPTY) ORDER BY updated DESC',
    )
    // The Tempo Account field only answers to "<field name>.id"; ids are numbers, anything else is dropped.
    expect(toJql(f({ projects: ['ABC'], accounts: ['2', '3', 'x) OR 1=1'] })).jql).toBe('project in ("ABC") AND Account.id in (2, 3) ORDER BY updated DESC')
    expect(toJql(f({ projects: ['ABC'], accounts: ['2'], negate: ['accounts'] }), {}, 'Konto').jql).toBe(
      'project in ("ABC") AND (Konto.id not in (2) OR Konto is EMPTY) ORDER BY updated DESC',
    )
    expect(toJql(f({ components: ['qbank'], accounts: ['2'] })).bounded).toBe(false)
    // views saved before these filters existed lack the keys
    expect(toJql({ ...f({ projects: ['ABC'] }), components: undefined, accounts: undefined } as unknown as FilterState).jql).toBe('project in ("ABC") ORDER BY updated DESC')
  })

  it('sprint variants', () => {
    expect(toJql(f({ sprint: 'active' })).jql).toBe('sprint in openSprints() ORDER BY updated DESC')
    expect(toJql(f({ sprint: 'future' })).jql).toBe('sprint in futureSprints() ORDER BY updated DESC')
    expect(toJql(f({ sprint: { id: 1795, name: 'x' }, projects: ['ABC'] })).jql).toBe(
      'project in ("ABC") AND sprint = 1795 ORDER BY updated DESC',
    )
    expect(toJql(f({ sprint: 'none', projects: ['ABC'] })).jql).toBe('project in ("ABC") AND sprint is EMPTY ORDER BY updated DESC')
  })

  it('epic variants', () => {
    // the selected epics themselves are listed along with their children, past the other filters
    expect(toJql(f({ epics: ['ABC-1', 'ABC-2'] })).jql).toBe('(parent in ("ABC-1", "ABC-2")) OR key in ("ABC-1", "ABC-2") ORDER BY updated DESC')
    expect(toJql(f({ involvement: 'mine', epics: ['ABC-1'] })).jql).toBe(
      '((assignee = currentUser() OR reporter = currentUser() OR watcher = currentUser()) AND parent in ("ABC-1")) OR key in ("ABC-1") ORDER BY updated DESC',
    )
    expect(toJql(f({ epics: ['none'] })).jql).toBe('parent is EMPTY ORDER BY updated DESC')
    expect(toJql(f({ epics: ['ABC-1', 'none'] })).jql).toBe('((parent in ("ABC-1") OR parent is EMPTY)) OR key in ("ABC-1") ORDER BY updated DESC')
  })

  it('assignee variants', () => {
    expect(toJql(f({ assignee: ['me'] })).jql).toBe('assignee = currentUser() ORDER BY updated DESC')
    expect(toJql(f({ assignee: ['unassigned'] })).jql).toBe('assignee is EMPTY ORDER BY updated DESC')
    expect(toJql(f({ assignee: [{ accountId: '70121:abc', displayName: 'T' }] })).jql).toBe('assignee = "70121:abc" ORDER BY updated DESC')
    expect(toJql(f({ assignee: ['me', 'unassigned'] })).jql).toBe('(assignee = currentUser() OR assignee is EMPTY) ORDER BY updated DESC')
    expect(toJql(f({ projects: ['ABC'], assignee: ['me', { accountId: 'a', displayName: 'A' }, { accountId: 'b', displayName: 'B' }] })).jql).toBe(
      'assignee in (currentUser(), "a", "b") AND project in ("ABC") ORDER BY updated DESC',
    )
    expect(toJql(f({ assignee: [] })).bounded).toBe(false)
    // views saved before several assignees could be chosen
    expect(toJql(f({ assignee: 'me' })).jql).toBe('assignee = currentUser() ORDER BY updated DESC')
    expect(toJql(f({ assignee: { accountId: '70121:abc', displayName: 'T' } })).jql).toBe('assignee = "70121:abc" ORDER BY updated DESC')
    expect(toJql(f({ assignee: 'any' })).bounded).toBe(false)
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
    expect(toJql(f({ raw: 'key = ABC-1' }))).toEqual({ jql: 'key = ABC-1', bounded: true })
  })
})

describe('countJql', () => {
  it('strips the ORDER BY clause', () => {
    expect(countJql('project = ABC ORDER BY updated DESC')).toBe('project = ABC')
    expect(countJql('project = ABC order by Rank ASC, key DESC')).toBe('project = ABC')
    expect(countJql('project = ABC')).toBe('project = ABC')
  })
})
