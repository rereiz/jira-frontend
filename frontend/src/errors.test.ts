import { expect, it } from 'vitest'
import { errorText } from './api'

it('reads the classic Jira error shape', () => {
  expect(errorText({ errorMessages: ['Issue does not exist'], errors: { summary: 'Summary is required' } })).toBe('Issue does not exist; Summary is required')
})

it('reads arrays of error objects and nested messages, as the bulk APIs return', () => {
  expect(errorText({ errors: [{ message: 'Status mapping missing for 10209' }, { message: 'Cannot move PDI-37' }] })).toBe('Status mapping missing for 10209; Cannot move PDI-37')
  expect(errorText({ errors: { 'QD-1': ['Not allowed'] }, detail: 'Validation failed' })).toBe('Not allowed; Validation failed')
})

it('keeps per-issue bulk-edit entries and falls back to JSON for unknown shapes', () => {
  expect(errorText({ entries: [{ issueKey: 'ABC-1', errors: ['nope'] }] })).toBe('ABC-1: nope')
  expect(errorText({ weird: 1 })).toBe('{"weird":1}')
  expect(errorText({})).toBe('')
})
