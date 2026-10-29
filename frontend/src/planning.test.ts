import { describe, expect, it } from 'vitest'
import { applyOrder, moveKey } from './planning'

const e = (...keys: string[]) => keys.map((key) => ({ key }))

describe('applyOrder', () => {
  it('uses Jira order until something is saved, without marking anything new', () => {
    const r = applyOrder(e('A', 'B', 'C'), [])
    expect(r.ordered.map((x) => x.key)).toEqual(['A', 'B', 'C'])
    expect([...r.fresh]).toEqual([])
  })
  it('puts saved keys first, then new epics in Jira order, and drops gone ones', () => {
    const r = applyOrder(e('A', 'B', 'C', 'D'), ['C', 'GONE', 'A'])
    expect(r.ordered.map((x) => x.key)).toEqual(['C', 'A', 'B', 'D'])
    expect([...r.fresh]).toEqual(['B', 'D'])
  })
})

describe('moveKey', () => {
  it('moves up, down and clamps to the ends', () => {
    expect(moveKey(['A', 'B', 'C', 'D'], 'D', 0)).toEqual(['D', 'A', 'B', 'C'])
    expect(moveKey(['A', 'B', 'C', 'D'], 'A', 2)).toEqual(['B', 'C', 'A', 'D'])
    expect(moveKey(['A', 'B', 'C'], 'B', 99)).toEqual(['A', 'C', 'B'])
    expect(moveKey(['A', 'B', 'C'], 'B', -1)).toEqual(['B', 'A', 'C'])
  })
})
