import { describe, expect, it } from 'vitest'
import { DEFAULT_TEMPLATE, renderPrompt } from './prompt'

describe('renderPrompt', () => {
  const vars = { key: 'QD-12345', summary: 'Fix the "thing"', url: 'https://x.atlassian.net/browse/QD-12345' }
  it('fills the default template', () => {
    expect(renderPrompt(DEFAULT_TEMPLATE, vars)).toBe(
      'We need to start work on QD-12345 "Fix the "thing"" (https://x.atlassian.net/browse/QD-12345). Create a worktree and start planning a solution.',
    )
  })
  it('supports repeated and unknown placeholders', () => {
    expect(renderPrompt('{key} {key} {nope}', vars)).toBe('QD-12345 QD-12345 {nope}')
  })
})
