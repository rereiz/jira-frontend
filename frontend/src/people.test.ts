import { describe, expect, it } from 'vitest'
import { splitActive, type User } from './api'

const u = (id: string, extra: Partial<User> = {}): User => ({ accountId: id, displayName: id, ...extra })

describe('splitActive', () => {
  it('shows active people only when they are still assignable, others = remaining assignable humans', () => {
    const assignable = [u('a'), u('b'), u('bot', { accountType: 'app' }), u('c')]
    const active = [u('a'), u('suspended')]
    expect(splitActive(assignable, active)).toEqual({ active: [u('a')], others: [u('b'), u('c')] })
  })
  it('falls back to the active list while assignable is still loading', () => {
    expect(splitActive([], [u('a')])).toEqual({ active: [u('a')], others: [] })
  })
})
