import { useQuery } from '@tanstack/react-query'
import { fetchChildren, jira, type Issue } from '../api'
import { groupLinks, type LinkedIssue } from '../relations'

type Props = { issue: Issue; onOpen: (key: string) => void }

/** Everything the ticket is connected to: where it sits in the hierarchy (grandparent › parent › this),
 *  its children (an epic's issues or a ticket's subtasks) and its issue links, blockers first.
 *  Every related ticket opens in the panel with one click. */
export default function Relations({ issue, onOpen }: Props) {
  const f = issue.fields
  const parentKey = f.parent?.key
  // The parent object on an issue doesn't carry its own parent, so fetch one level up.
  const parent = useQuery({
    queryKey: ['issueParent', parentKey],
    queryFn: () => jira<Issue>(`rest/api/3/issue/${parentKey}?fields=parent,summary,status,issuetype`),
    enabled: !!parentKey,
    staleTime: 60_000,
  })
  const isEpic = f.issuetype.hierarchyLevel === 1
  const children = useQuery({ queryKey: ['children', [issue.key]], queryFn: () => fetchChildren([issue.key]), enabled: isEpic, staleTime: 30_000 })
  const links = groupLinks(f.issuelinks as never)
  const subtasks = f.subtasks ?? []
  const kids: LinkedIssue[] = isEpic ? (children.data ?? []) : subtasks
  const grand = parent.data?.fields.parent

  if (!parentKey && !kids.length && !links.length && !(isEpic && children.isLoading)) return null
  const done = (list: LinkedIssue[]) => list.filter((i) => i.fields.status.statusCategory.key === 'done').length

  return (
    <section className="relations">
      <h3>Relations</h3>
      {parentKey && (
        <nav className="relpath" aria-label="Hierarchy">
          {grand && <><button type="button" className="link inline" title={grand.fields.summary} onClick={() => onOpen(grand.key)}>{grand.key}</button><span className="muted"> {grand.fields.issuetype.name} › </span></>}
          <button type="button" className="link inline" onClick={() => onOpen(parentKey)}>{parentKey}</button>
          <span className="muted"> {f.parent!.fields.issuetype.name}</span> {f.parent!.fields.summary}
          <span className="muted"> › </span><strong>{issue.key}</strong>
        </nav>
      )}
      {(kids.length > 0 || (isEpic && children.isLoading)) && (
        <div className="relgroup">
          <h4>{isEpic ? 'Child issues' : 'Subtasks'} {kids.length > 0 && <span className="muted">{done(kids)}/{kids.length} done</span>}</h4>
          {isEpic && children.isLoading ? <p className="muted small">Loading…</p> : <RelList issues={kids} onOpen={onOpen} />}
        </div>
      )}
      {links.map((g) => (
        <div key={g.label} className="relgroup">
          <h4 className={g.blockedBy && g.issues.some((i) => i.fields.status.statusCategory.key !== 'done') ? 'warn' : ''}>
            {g.label} <span className="muted">{g.issues.length}</span>
          </h4>
          <RelList issues={g.issues} onOpen={onOpen} blockers={g.blockedBy} />
        </div>
      ))}
    </section>
  )
}

function RelList({ issues, onOpen, blockers = false }: { issues: LinkedIssue[]; onOpen: (key: string) => void; blockers?: boolean }) {
  return (
    <ul className="rellist">
      {issues.map((i) => {
        const cat = i.fields.status.statusCategory.key
        return (
          <li key={i.key} className={[cat === 'done' && 'done', blockers && cat !== 'done' && 'blocking'].filter(Boolean).join(' ')}>
            {i.fields.issuetype.iconUrl && <img src={i.fields.issuetype.iconUrl} alt={i.fields.issuetype.name} title={i.fields.issuetype.name} />}
            <button type="button" className="link inline" onClick={() => onOpen(i.key)}>{i.key}</button>
            <span className="sum">{i.fields.summary}</span>
            <span className={`status ${cat}`}>{i.fields.status.name}</span>
          </li>
        )
      })}
    </ul>
  )
}
