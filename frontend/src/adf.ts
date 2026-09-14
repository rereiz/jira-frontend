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

/** Inverse of textToAdf for documents it could have produced. Returns null when the document contains
 *  anything else (marks, mentions, headings, tables…), so rich content is never silently flattened. */
export function adfToText(doc: unknown): string | null {
  const d = doc as Node | null | undefined
  if (!d) return ''
  if (d.type !== 'doc') return null
  const blocks: string[] = []
  for (const node of d.content ?? []) {
    if (node.type === 'paragraph') {
      const line = inline(node.content ?? [])
      if (line === null) return null
      blocks.push(line)
    } else if (node.type === 'bulletList') {
      const items: string[] = []
      for (const li of node.content ?? []) {
        if (li.type !== 'listItem' || (li.content ?? []).length !== 1 || li.content![0].type !== 'paragraph') return null
        const line = inline(li.content![0].content ?? [])
        if (line === null || line.includes('\n')) return null
        items.push(`- ${line}`)
      }
      blocks.push(items.join('\n'))
    } else if (node.type === 'codeBlock') {
      const parts = node.content ?? []
      if (parts.some((p) => p.type !== 'text' || (p as { marks?: unknown[] }).marks)) return null
      const lang = (node.attrs?.language as string | undefined) ?? ''
      blocks.push('```' + lang + '\n' + parts.map((p) => p.text).join('') + '\n```')
    } else return null
  }
  return blocks.join('\n\n')
}

function inline(nodes: Node[]): string | null {
  let out = ''
  for (const n of nodes) {
    if (n.type === 'text' && !(n as { marks?: unknown[] }).marks) out += n.text ?? ''
    else if (n.type === 'hardBreak') out += '\n'
    else return null
  }
  return out
}
