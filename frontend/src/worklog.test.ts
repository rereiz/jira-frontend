import { describe, expect, it } from 'vitest'
import { adfPlainText, formatSeconds, jiraStarted, parseDuration } from './worklog'

describe('parseDuration', () => {
  it('reads Jira-style and Tempo-style input', () => {
    expect(parseDuration('1h 30m')).toBe(5400)
    expect(parseDuration('1h30m')).toBe(5400)
    expect(parseDuration('45m')).toBe(2700)
    expect(parseDuration('2h')).toBe(7200)
    expect(parseDuration('1.5h')).toBe(5400)
    expect(parseDuration('1,5')).toBe(5400) // bare number = hours, comma decimal allowed
    expect(parseDuration(' 0.25 ')).toBe(900)
  })
  it('rejects empty, zero and garbage', () => {
    for (const s of ['', '0', '0m', 'abc', '1x', 'h', '1h foo']) expect(parseDuration(s)).toBeNull()
  })
})

it('formatSeconds', () => {
  expect(formatSeconds(5400)).toBe('1h 30m')
  expect(formatSeconds(7200)).toBe('2h')
  expect(formatSeconds(2700)).toBe('45m')
  expect(formatSeconds(0)).toBe('0m')
})

it('jiraStarted formats local time with a numeric offset', () => {
  const d = new Date(2026, 8, 28, 9, 5, 0)
  const s = jiraStarted(d)
  expect(s).toMatch(/^2026-09-28T09:05:00\.000[+-]\d{4}$/)
  const off = -d.getTimezoneOffset()
  const sign = off >= 0 ? '+' : '-'
  expect(s.endsWith(`${sign}${String(Math.floor(Math.abs(off) / 60)).padStart(2, '0')}${String(Math.abs(off) % 60).padStart(2, '0')}`)).toBe(true)
})

it('adfPlainText joins text nodes by block', () => {
  const doc = { type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Fixed ' }, { type: 'text', text: 'it' }] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Second' }] },
  ] }
  expect(adfPlainText(doc)).toBe('Fixed it\nSecond')
  expect(adfPlainText(undefined)).toBe('')
})
