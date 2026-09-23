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
