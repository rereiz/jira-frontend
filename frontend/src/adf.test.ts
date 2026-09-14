import { describe, expect, it } from 'vitest'
import { textToAdf } from './adf'

const p = (...parts: unknown[]) => ({ type: 'paragraph', content: parts })
const t = (s: string) => ({ type: 'text', text: s })
const br = { type: 'hardBreak' }

describe('textToAdf', () => {
  it('splits paragraphs on blank lines and keeps single newlines as hard breaks', () => {
    expect(textToAdf('one\ntwo\n\nthree')).toEqual({
      type: 'doc', version: 1,
      content: [p(t('one'), br, t('two')), p(t('three'))],
    })
  })

  it('turns "- " and "* " lines into one bullet list', () => {
    expect(textToAdf('- a\n* b\nafter').content).toEqual([
      { type: 'bulletList', content: [{ type: 'listItem', content: [p(t('a'))] }, { type: 'listItem', content: [p(t('b'))] }] },
      p(t('after')),
    ])
  })

  it('turns fenced blocks into codeBlock with optional language', () => {
    expect(textToAdf('```sql\nselect 1;\n\nselect 2;\n```\ndone').content).toEqual([
      { type: 'codeBlock', attrs: { language: 'sql' }, content: [t('select 1;\n\nselect 2;')] },
      p(t('done')),
    ])
    expect(textToAdf('```\nx\n').content).toEqual([{ type: 'codeBlock', content: [t('x')] }])
  })

  it('handles empty and CRLF input', () => {
    expect(textToAdf('').content).toEqual([])
    expect(textToAdf('a\r\nb').content).toEqual([p(t('a'), br, t('b'))])
  })
})
