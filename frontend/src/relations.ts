/** Issue links grouped the way they read from the ticket being viewed ("is blocked by", "blocks", …). */
import type { Named, Status } from './api'

export type LinkedIssue = { key: string; fields: { summary: string; status: Status; issuetype: Named & { iconUrl?: string } } }
export type IssueLink = { id: string; type: { name: string; inward: string; outward: string }; inwardIssue?: LinkedIssue; outwardIssue?: LinkedIssue }
export type LinkGroup = { label: string; blockedBy: boolean; issues: LinkedIssue[] }

/** Groups by the phrase from this ticket's side. "is blocked by" comes first, then "blocks", then the
 *  rest alphabetically; `blockedBy` marks the group whose open tickets hold this one up. */
export function groupLinks(links: IssueLink[] | undefined): LinkGroup[] {
  const groups = new Map<string, LinkGroup>()
  for (const l of links ?? []) {
    const other = l.outwardIssue ?? l.inwardIssue
    if (!other) continue
    const label = l.outwardIssue ? l.type.outward : l.type.inward
    const g = groups.get(label) ?? { label, blockedBy: l.type.name === 'Blocks' && !l.outwardIssue, issues: [] }
    g.issues.push(other)
    groups.set(label, g)
  }
  const rank = (g: LinkGroup) => (g.blockedBy ? 0 : g.label === 'blocks' ? 1 : 2)
  return [...groups.values()].sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label))
}
