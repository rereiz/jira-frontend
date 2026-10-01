import { describe, expect, it } from 'vitest'
import type { Issue } from './api'
import { countChildren, epicsForLabels } from './epiclist'

const epic = (key: string, labels: string[]) => ({ key, fields: { labels } }) as unknown as Issue
const child = (key: string, parent: string, done: boolean) =>
  ({ key, fields: { parent: { key: parent }, status: { statusCategory: { key: done ? 'done' : 'new' } } } }) as unknown as Issue

describe('epicsForLabels', () => {
  const epics = [epic('E-1', ['SRE', 'infra']), epic('E-2', ['sre']), epic('E-3', ['qbank']), epic('E-4', [])]
  const keys = (l: Issue[]) => l.map((e) => e.key)
  it('keeps every epic when no label is chosen', () => expect(keys(epicsForLabels(epics, [], 'any', false))).toEqual(['E-1', 'E-2', 'E-3', 'E-4']))
  it('any / all, case-insensitive', () => {
    expect(keys(epicsForLabels(epics, ['sre'], 'any', false))).toEqual(['E-1', 'E-2'])
    expect(keys(epicsForLabels(epics, ['sre', 'qbank'], 'any', false))).toEqual(['E-1', 'E-2', 'E-3'])
    expect(keys(epicsForLabels(epics, ['sre', 'INFRA'], 'all', false))).toEqual(['E-1'])
  })
  it('"is not" keeps epics carrying none of them', () => expect(keys(epicsForLabels(epics, ['sre'], 'any', true))).toEqual(['E-3', 'E-4']))
  it('always keeps the epics already chosen', () => expect(keys(epicsForLabels(epics, ['qbank'], 'any', false, ['E-4']))).toEqual(['E-3', 'E-4']))
})

it('countChildren tallies done and total per parent', () => {
  const c = countChildren([child('A', 'E-1', true), child('B', 'E-1', false), child('C', 'E-2', false)])
  expect(Object.fromEntries(c)).toEqual({ 'E-1': { done: 1, total: 2 }, 'E-2': { done: 0, total: 1 } })
})
