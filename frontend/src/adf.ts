/** Atlassian Document Format from and to a small Markdown subset.
 *  Blocks: blank lines separate paragraphs, single newlines become hard breaks, "- " / "* " lines form
 *  bullet lists, "1. " lines numbered lists, "# " to "###### " headings, ``` fences code blocks.
 *  Inline: `code`, **bold**, *italic*, [text](url) links and <url> link cards. */

type Mark = { type: string; attrs?: Record<string, unknown> }
type Node = { type: string; attrs?: Record<string, unknown>; content?: Node[]; text?: string; marks?: Mark[] }

const text = (s: string, mark?: Mark): Node => (mark ? { type: 'text', text: s, marks: [mark] } : { type: 'text', text: s })

// Leftmost match wins; at the same spot code beats bold beats italic.
const INLINE = /`([^`]+)`|\*\*(\S(?:[^*]*\S)?)\*\*|\*(\S(?:[^*]*\S)?)\*|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|<(https?:\/\/[^>\s]+)>/g

function inlineNodes(line: string): Node[] {
  const out: Node[] = []
  let last = 0
  for (const m of line.matchAll(INLINE)) {
    if (m.index > last) out.push(text(line.slice(last, m.index)))
    if (m[1] !== undefined) out.push(text(m[1], { type: 'code' }))
    else if (m[2] !== undefined) out.push(text(m[2], { type: 'strong' }))
    else if (m[3] !== undefined) out.push(text(m[3], { type: 'em' }))
    else if (m[4] !== undefined) out.push(text(m[4], { type: 'link', attrs: { href: m[5] } }))
    else out.push({ type: 'inlineCard', attrs: { url: m[6] } })
    last = m.index + m[0].length
  }
  if (last < line.length) out.push(text(line.slice(last)))
  return out
}

function paragraph(lines: string[]): Node {
  const content: Node[] = []
  lines.forEach((l, i) => {
    if (i > 0) content.push({ type: 'hardBreak' })
    content.push(...inlineNodes(l))
  })
  return { type: 'paragraph', content }
}

const BULLET = /^[-*] /, NUMBERED = /^(\d+)\. /, HEADING = /^(#{1,6}) (.*)$/

export function textToAdf(input: string): Node {
  const content: Node[] = []
  const lines = input.replace(/\r\n?/g, '\n').split('\n')
  const special = (l: string) => l.startsWith('```') || BULLET.test(l) || NUMBERED.test(l) || HEADING.test(l)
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
    const heading = HEADING.exec(line)
    if (heading) {
      content.push({ type: 'heading', attrs: { level: heading[1].length }, content: inlineNodes(heading[2]) })
      i++
      continue
    }
    const at = i
    for (const [re, type] of [[BULLET, 'bulletList'], [NUMBERED, 'orderedList']] as const) {
      if (!re.test(lines[i] ?? '')) continue
      const start = type === 'orderedList' ? Number(NUMBERED.exec(lines[i])![1]) : 0
      const items: Node[] = []
      while (i < lines.length && re.test(lines[i])) items.push({ type: 'listItem', content: [paragraph([lines[i++].replace(re, '')])] })
      content.push({ type, ...(type === 'orderedList' ? { attrs: { order: start } } : {}), content: items })
    }
    if (i === at) {
      const para: string[] = []
      while (i < lines.length && lines[i].trim() !== '' && (para.length === 0 || !special(lines[i]))) para.push(lines[i++])
      content.push(paragraph(para))
    }
  }
  return { type: 'doc', version: 1, content } as Node
}

/** Inverse of textToAdf. Returns null unless the text converts back to the same document, so content
 *  this subset can't express (tables, mentions, mixed marks, nested lists…) is never silently changed. */
export function adfToText(doc: unknown): string | null {
  const d = doc as Node | null | undefined
  if (!d) return ''
  if (d.type !== 'doc') return null
  const blocks: string[] = []
  for (const node of d.content ?? []) {
    const block = blockText(node)
    if (block === null) return null
    if (block !== '') blocks.push(block)
  }
  const out = blocks.join('\n\n')
  return same(textToAdf(out), d) ? out : null
}

function blockText(node: Node): string | null {
  switch (node.type) {
    case 'paragraph': return inline(node.content ?? [])
    case 'heading': {
      const line = inline(node.content ?? [])
      return line === null || line.includes('\n') ? null : `${'#'.repeat(Number(node.attrs?.level ?? 1))} ${line}`
    }
    case 'bulletList':
    case 'orderedList': {
      let n = Number(node.attrs?.order ?? 1)
      const items: string[] = []
      for (const li of node.content ?? []) {
        if (li.type !== 'listItem' || (li.content ?? []).length !== 1 || li.content![0].type !== 'paragraph') return null
        const line = inline(li.content![0].content ?? [])
        if (line === null || line.includes('\n')) return null
        items.push(`${node.type === 'bulletList' ? '-' : `${n++}.`} ${line}`)
      }
      return items.join('\n')
    }
    case 'codeBlock': {
      const parts = node.content ?? []
      if (parts.some((p) => p.type !== 'text' || p.marks?.length)) return null
      return '```' + ((node.attrs?.language as string | undefined) ?? '') + '\n' + parts.map((p) => p.text).join('') + '\n```'
    }
    default: return null
  }
}

function inline(nodes: Node[]): string | null {
  let out = ''
  for (const n of nodes) {
    if (n.type === 'hardBreak') out += '\n'
    else if (n.type === 'inlineCard' && typeof n.attrs?.url === 'string') out += `<${n.attrs.url}>`
    else if (n.type !== 'text') return null
    else if (!n.marks?.length) out += n.text ?? ''
    else if (n.marks.length > 1) return null
    else {
      const [m] = n.marks
      if (m.type === 'code') out += '`' + n.text + '`'
      else if (m.type === 'strong') out += `**${n.text}**`
      else if (m.type === 'em') out += `*${n.text}*`
      else if (m.type === 'link' && typeof m.attrs?.href === 'string') out += `[${n.text}](${m.attrs.href})`
      else return null
    }
  }
  return out
}

/** Structural equality, ignoring what Jira adds that doesn't change the content: localIds, empty
 *  paragraphs, the default list start and how text is split into nodes. */
function same(a: Node, b: Node): boolean {
  return JSON.stringify(canonical(a)) === JSON.stringify(canonical(b))
}

function canonical(node: Node): unknown {
  const attrs = { ...node.attrs }
  delete attrs.localId
  if (node.type === 'orderedList') attrs.order = attrs.order ?? 1
  const content: Node[] = []
  for (const c of node.content ?? []) {
    if (c.type === 'paragraph' && !(c.content ?? []).length && node.type === 'doc') continue
    const prev = content.at(-1)
    if (c.type === 'text' && prev?.type === 'text' && JSON.stringify(prev.marks ?? []) === JSON.stringify(c.marks ?? [])) {
      content[content.length - 1] = { ...prev, text: (prev.text ?? '') + (c.text ?? '') }
    } else content.push(c)
  }
  return {
    type: node.type,
    ...(Object.keys(attrs).length && node.type !== 'doc' ? { attrs } : {}),
    ...(node.text !== undefined ? { text: node.text } : {}),
    ...(node.marks?.length ? { marks: node.marks.map((m) => ({ type: m.type, ...(m.attrs ? { attrs: m.attrs } : {}) })) } : {}),
    content: content.map(canonical),
  }
}
