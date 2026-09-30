import { expect, it } from 'vitest'
import { DEFAULT_COLORS, cardColor, parseStored } from './cardcolor'

it('reads the stored JSON rules, dropping malformed entries', () => {
  expect(parseStored('[{"label":"sre","color":"#112233"},{"label":"x"},{"color":"#000000"},{"label":"dam","color":"#abcdef"}]'))
    .toEqual([{ label: 'sre', color: '#112233' }, { label: 'dam', color: '#abcdef' }])
  expect(parseStored(null)).toEqual([])
  expect(parseStored('[{broken')).toEqual([])
})

it('carries over the earlier comma-separated list with the default palette', () => {
  expect(parseStored('sre, Portal ,,dam  sre ')).toEqual([
    { label: 'sre', color: DEFAULT_COLORS[0] }, { label: 'Portal', color: DEFAULT_COLORS[1] }, { label: 'dam', color: DEFAULT_COLORS[2] },
  ])
})

it('cardColor uses the first rule whose label the card carries, case-insensitively', () => {
  const rules = [{ label: 'sre', color: '#111111' }, { label: '', color: '#999999' }, { label: 'dam', color: '#333333' }]
  expect(cardColor(['DAM', 'SRE'], rules)).toBe('#111111')
  expect(cardColor(['dam'], rules)).toBe('#333333')
  expect(cardColor([], rules)).toBeUndefined()
  expect(cardColor(['backend'], rules)).toBeUndefined()
})
