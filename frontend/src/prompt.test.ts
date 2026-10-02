import { describe, expect, it } from 'vitest'
import { DEFAULT_TEMPLATE, renderPrompt } from './prompt'

describe('renderPrompt', () => {
  const vars = { key: 'ABC-12345', summary: 'Fix the "thing"', url: 'https://x.atlassian.net/browse/ABC-12345' }
  it('fills the default template', () => {
    expect(renderPrompt(DEFAULT_TEMPLATE, vars)).toBe(
      'Go into plan mode. We need to start work on ABC-12345 "Fix the "thing"" (https://x.atlassian.net/browse/ABC-12345). Create a worktree and start planning a solution.',
    )
  })
  it('supports repeated and unknown placeholders', () => {
    expect(renderPrompt('{key} {key} {nope}', vars)).toBe('ABC-12345 ABC-12345 {nope}')
  })
})
