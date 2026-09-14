/** Minimal Atlassian Document Format builder for plain-text input.
 *  Blank lines separate paragraphs, single newlines become hard breaks,
 *  lines starting with "- " or "* " form bullet lists, ``` fences form code blocks. */

type Node = { type: string; attrs?: Record<string, unknown>; content?: Node[]; text?: string }

const text = (s: string): Node => ({ type: 'text', text: s })

function paragraph(lines: string[]): Node {
  const content: Node[] = []
  lines.forEach((l, i) => {
    if (i > 0) content.push({ type: 'hardBreak' })
    if (l) content.push(text(l))
  })
  return { type: 'paragraph', content }
}

export function textToAdf(input: string): Node {
  const content: Node[] = []
  const lines = input.replace(/\r\n?/g, '\n').split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.trim() === '') { i++; continue }
    if (line.startsWith('```')) {
      const lang = line.slice(3).trim()
      const code: string[] = []
      i++
      while (i < lines.length && !lines[i].startsWith('```')) code.push(lines[i++])
      i++ // closing fence (or end of input)
      content.push({ type: 'codeBlock', ...(lang ? { attrs: { language: lang } } : {}), content: code.join('\n').trimEnd() ? [text(code.join('\n').trimEnd())] : [] })
      continue
    }
    if (/^[-*] /.test(line)) {
      const items: Node[] = []
      while (i < lines.length && /^[-*] /.test(lines[i])) items.push({ type: 'listItem', content: [paragraph([lines[i++].slice(2)])] })
      content.push({ type: 'bulletList', content: items })
      continue
    }
    const para: string[] = []
    while (i < lines.length && lines[i].trim() !== '' && !lines[i].startsWith('```') && !/^[-*] /.test(lines[i])) para.push(lines[i++])
    content.push(paragraph(para))
  }
  return { type: 'doc', version: 1, content } as Node
}
