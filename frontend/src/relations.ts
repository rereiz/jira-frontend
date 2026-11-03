/** Issue links grouped the way they read from the ticket being viewed ("is blocked by", "blocks", …). */
import { jira, type Named, type Status } from './api'
import type { BulkResult } from './bulk'

export type LinkedIssue = { key: string; fields: { summary: string; status: Status; issuetype: Named & { iconUrl?: string } } }
export type IssueLink = { id: string; type: { name: string; inward: string; outward: string }; inwardIssue?: LinkedIssue; outwardIssue?: LinkedIssue }
export type LinkGroup = { label: string; blockedBy: boolean; issues: (LinkedIssue & { linkId: string })[] }

/** Groups by the phrase from this ticket's side. "is blocked by" comes first, then "blocks", then the
 *  rest alphabetically; `blockedBy` marks the group whose open tickets hold this one up. */
export function groupLinks(links: IssueLink[] | undefined): LinkGroup[] {
  const groups = new Map<string, LinkGroup>()
  for (const l of links ?? []) {
    const other = l.outwardIssue ?? l.inwardIssue
    if (!other) continue
    const label = l.outwardIssue ? l.type.outward : l.type.inward
    const g = groups.get(label) ?? { label, blockedBy: l.type.name === 'Blocks' && !l.outwardIssue, issues: [] }
    g.issues.push({ ...other, linkId: l.id })
    groups.set(label, g)
  }
  const rank = (g: LinkGroup) => (g.blockedBy ? 0 : g.label === 'blocks' ? 1 : 2)
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label))
}

export type LinkType = { id: string; name: string; inward: string; outward: string }
/** One way to read a link type from the ticket you start at: "blocks" (out) or "is blocked by" (in). */
export type LinkPhrase = { value: string; label: string; type: string; dir: 'out' | 'in' }

export const fetchLinkTypes = async () => (await jira<{ issueLinkTypes: LinkType[] }>('rest/api/3/issueLinkType')).issueLinkTypes

/** Both readings of each type; a symmetric type ("relates to") appears once. */
export const linkPhrases = (types: LinkType[]): LinkPhrase[] =>
  types.flatMap((t) => [
    { value: `${t.id}:out`, label: t.outward, type: t.name, dir: 'out' as const },
    ...(t.inward === t.outward ? [] : [{ value: `${t.id}:in`, label: t.inward, type: t.name, dir: 'in' as const }]),
  ])

/** Request body for "`from` <phrase> `to`". In Jira's link record the inward issue is the one the outward
 *  phrase is said of: "A blocks B" is { inwardIssue: A, outwardIssue: B }. */
export const linkBody = (p: LinkPhrase, from: string, to: string) => {
  const [a, b] = p.dir === 'out' ? [from, to] : [to, from]
  return { type: { name: p.type }, inwardIssue: { key: a }, outwardIssue: { key: b } }
}

/** Creates "from <phrase> to" for each pair, a few at a time; never throws, reports per pair (keyed by `report`). */
export async function createLinks(p: LinkPhrase, pairs: { from: string; to: string; report: string }[], concurrency = 4): Promise<BulkResult> {
  const result: BulkResult = { ok: [], failed: [] }
  const queue = [...pairs]
  const worker = async () => {
    for (let x = queue.shift(); x !== undefined; x = queue.shift()) {
      try {
        await jira<void>('rest/api/3/issueLink', { method: 'POST', body: JSON.stringify(linkBody(p, x.from, x.to)) })
        result.ok.push(x.report)
      } catch (e) {
        result.failed.push({ key: x.report, error: e instanceof Error ? e.message : String(e) })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, pairs.length) }, worker))
  return result
}

export const deleteLink = (id: string) => jira<void>(`rest/api/3/issueLink/${id}`, { method: 'DELETE' })
