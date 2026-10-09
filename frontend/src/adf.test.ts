import { describe, expect, it } from 'vitest'
import { adfToText, textToAdf } from './adf'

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

describe('adfToText', () => {
  it('round-trips what textToAdf produces', () => {
    for (const sample of ['one\ntwo\n\nthree', '- a\n- b\n\nafter', '```sql\nselect 1;\n```\n\ndone', 'plain']) {
      expect(adfToText(textToAdf(sample))).toBe(sample)
    }
  })
  it('returns empty for missing docs and null for content the subset cannot express', () => {
    const doc = (...content: unknown[]) => ({ type: 'doc', version: 1, content })
    expect(adfToText(null)).toBe('')
    expect(adfToText(doc(p({ type: 'mention', attrs: { id: '1' } })))).toBeNull()
    expect(adfToText(doc({ type: 'table', content: [] }))).toBeNull()
    expect(adfToText(doc(p({ type: 'text', text: 'x', marks: [{ type: 'strong' }, { type: 'code' }] })))).toBeNull()
    expect(adfToText(doc(p({ type: 'text', text: 'x', marks: [{ type: 'underline' }] })))).toBeNull()
  })

  it('refuses text that would read back as formatting, so editing never changes it', () => {
    // Stored as plain text, but "*b*" would come back as italics.
    expect(adfToText({ type: 'doc', version: 1, content: [p(t('a *b* c'))] })).toBeNull()
    expect(adfToText({ type: 'doc', version: 1, content: [p(t('2 * 3 = 6'))] })).toBe('2 * 3 = 6')
  })

  it('reads documents shaped by Jira: localIds, explicit list order, split text and empty paragraphs', () => {
    const jira = {
      type: 'doc', version: 1,
      content: [
        { type: 'orderedList', attrs: { order: 1, localId: 'a1' }, content: [{ type: 'listItem', attrs: { localId: 'b2' }, content: [p(t('Run '), t('plan'))] }] },
        { type: 'paragraph', content: [] },
      ],
    }
    expect(adfToText(jira)).toBe('1. Run plan')
  })
})

describe('markdown subset', () => {
  const m = (s: string, mark: object) => ({ type: 'text', text: s, marks: [mark] })

  it('parses inline code, bold, italics, links and link cards', () => {
    expect(textToAdf('Run `tofu plan` **now**, *please*: [docs](https://x.io/a) <https://bitbucket.org/pr/1>').content).toEqual([
      p(t('Run '), m('tofu plan', { type: 'code' }), t(' '), m('now', { type: 'strong' }), t(', '), m('please', { type: 'em' }), t(': '),
        m('docs', { type: 'link', attrs: { href: 'https://x.io/a' } }), t(' '), { type: 'inlineCard', attrs: { url: 'https://bitbucket.org/pr/1' } }),
    ])
  })

  it('leaves lone asterisks and snake_case alone', () => {
    expect(textToAdf('2 * 3 and my_var_name').content).toEqual([p(t('2 * 3 and my_var_name'))])
  })

  it('parses headings and numbered lists', () => {
    expect(textToAdf('## Plan\n3. one\n4. two').content).toEqual([
      { type: 'heading', attrs: { level: 2 }, content: [t('Plan')] },
      { type: 'orderedList', attrs: { order: 3 }, content: [{ type: 'listItem', content: [p(t('one'))] }, { type: 'listItem', content: [p(t('two'))] }] },
    ])
  })

  it('round-trips every construct', () => {
    const sample = '# Title\n\nSee `x` and **y**, *z*, [l](https://a.b/c) <https://d.e/f>\nnext line\n\n- a\n- `b`\n\n1. one\n2. two\n\n```sh\nls *\n```'
    expect(adfToText(textToAdf(sample))).toBe(sample)
  })
})
