import { describe, expect, it } from 'vitest'
import { editorKind, mergePayloads, toInput, toPayload, type FieldMeta } from './fields'

const meta = (schema: FieldMeta['schema'], allowed = false): FieldMeta => ({ key: 'f', name: 'F', required: false, schema, ...(allowed ? { allowedValues: [{ id: '1' }] } : {}) })

describe('editorKind', () => {
  it('maps schemas to editors', () => {
    expect(editorKind(meta({ type: 'string', system: 'summary' }))).toBe('text')
    expect(editorKind(meta({ type: 'string', system: 'description' }))).toBe('richtext')
    expect(editorKind(meta({ type: 'array', items: 'string', system: 'labels' }))).toBe('labels')
    expect(editorKind(meta({ type: 'array', items: 'json', custom: 'com.pyxis.greenhopper.jira:gh-sprint' }))).toBe('sprint')
    expect(editorKind(meta({ type: 'issuelink', system: 'parent' }))).toBe('parent')
    expect(editorKind(meta({ type: 'priority', system: 'priority' }, true))).toBe('option')
    expect(editorKind(meta({ type: 'priority', system: 'priority' }))).toBe('unsupported')
    expect(editorKind(meta({ type: 'array', items: 'option', custom: 'x:multiselect' }, true))).toBe('options')
    expect(editorKind(meta({ type: 'team', custom: 'x:team' }))).toBe('unsupported')
  })
})

describe('toInput / toPayload', () => {
  it('scalars and options', () => {
    expect(toInput('option', { id: '3', name: 'Medium' })).toBe('3')
    expect(toPayload('option', 'priority', '3')).toEqual({ fields: { priority: { id: '3' } } })
    expect(toPayload('option', 'priority', '')).toEqual({ fields: { priority: null } })
    expect(toInput('options', [{ id: 'a' }, { id: 'b' }])).toEqual(['a', 'b'])
    expect(toPayload('options', 'components', ['a'])).toEqual({ fields: { components: [{ id: 'a' }] } })
    expect(toPayload('number', 'sp', '')).toEqual({ fields: { sp: null } })
    expect(toPayload('number', 'sp', '5')).toEqual({ fields: { sp: 5 } })
  })
  it('sprint uses the active sprint id and sends a number', () => {
    expect(toInput('sprint', [{ id: 1, state: 'closed' }, { id: 2, state: 'active' }])).toBe('2')
    expect(toPayload('sprint', 'customfield_10020', '2')).toEqual({ fields: { customfield_10020: 2 } })
    expect(toPayload('sprint', 'customfield_10020', '')).toEqual({ fields: { customfield_10020: null } })
  })
  it('parent sets by key or clears via update', () => {
    expect(toPayload('parent', 'parent', 'ABC-1')).toEqual({ fields: { parent: { key: 'ABC-1' } } })
    expect(toPayload('parent', 'parent', '')).toEqual({ update: { parent: [{ set: { none: true } }] } })
  })
  it('richtext guards unsupported ADF and rebuilds ADF on save', () => {
    expect(toInput('richtext', { type: 'doc', version: 1, content: [{ type: 'heading', content: [] }] })).toBeNull()
    expect(toPayload('richtext', 'description', 'hi')).toEqual({ fields: { description: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'hi' }] }] } } })
  })
  it('merges payloads', () => {
    expect(mergePayloads([{ fields: { a: 1 } }, { update: { p: [{ set: { none: true } }] } }, { fields: { b: 2 } }])).toEqual({
      fields: { a: 1, b: 2 }, update: { p: [{ set: { none: true } }] },
    })
  })
})

describe('Tempo Account, Team, time tracking and request language', () => {
  const account = meta({ type: 'object', custom: 'ari:cloud:ecosystem::extension/aaa/bbb/static/account' })
  const team = meta({ type: 'team', custom: 'com.atlassian.jira.plugin.system.customfieldtypes:atlassian-team' })
  const tt = meta({ type: 'timetracking', system: 'timetracking' })
  const lang = { ...meta({ type: 'sd-request-lang', custom: 'com.atlassian.servicedesk.servicedesk-lingo-integration-plugin:sd-request-language' }), allowedValues: [{ languageCode: 'en', displayName: 'English' }] } as unknown as FieldMeta
  it('picks the right editors', () => {
    expect([account, team, tt, lang].map(editorKind)).toEqual(['account', 'team', 'timetracking', 'language'])
  })
  it('reads current values', () => {
    expect(toInput('account', { id: 5, value: 'Administration' })).toBe('5')
    expect(toInput('team', { id: 'uuid-1', name: 'Product Development' })).toBe('uuid-1')
    expect(toInput('timetracking', { originalEstimate: '1h', remainingEstimate: '12m' })).toEqual(['1h', '12m'])
    expect(toInput('timetracking', null)).toEqual(['', ''])
    expect(toInput('language', { languageCode: 'en', displayName: 'English' })).toBe('en')
  })
  it('writes what Jira expects', () => {
    expect(toPayload('account', 'cf', '5')).toEqual({ fields: { cf: { id: '5' } } }) // Tempo's documented Forge format
    expect(toPayload('account', 'cf', '')).toEqual({ fields: { cf: null } })
    expect(toPayload('team', 'cf', 'uuid-1')).toEqual({ fields: { cf: 'uuid-1' } })
    expect(toPayload('team', 'cf', '')).toEqual({ fields: { cf: null } })
    expect(toPayload('timetracking', 'timetracking', ['2h', ''])).toEqual({ fields: { timetracking: { originalEstimate: '2h' } } })
    expect(toPayload('timetracking', 'timetracking', ['2h', '30m'])).toEqual({ fields: { timetracking: { originalEstimate: '2h', remainingEstimate: '30m' } } })
    expect(toPayload('language', 'cf', 'en')).toEqual({ fields: { cf: { languageCode: 'en' } } })
  })
})
