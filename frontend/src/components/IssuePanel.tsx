import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { fetchComments, fetchIssue, type Meta, type Sprint } from '../api'
import { copyText } from '../prompt'
import EditIssue from './EditIssue'
import { AssigneeSelect, CommentBox, LabelEditor, SprintSelect, TransitionSelect } from './QuickActions'
import { ago, initials } from './ResultList'
import TimeTracking from './TimeTracking'

type Props = {
  issueKey: string
  onClose: () => void
  sprintField?: string
  site: string
  meta: Meta
  allSprints: Sprint[]
  promptFor: (key: string, summary: string) => string
  onOpen: (key: string) => void
}

export default function IssuePanel({ issueKey, onClose, sprintField, site, meta, allSprints, promptFor, onOpen }: Props) {
  const issue = useQuery({ queryKey: ['issue', issueKey], queryFn: () => fetchIssue(issueKey) })
  const comments = useQuery({ queryKey: ['comments', issueKey], queryFn: () => fetchComments(issueKey) })
  const [copied, setCopied] = useState(false)
  const [editing, setEditing] = useState(false)
  const copyPrompt = async (summary: string) => {
    await copyText(promptFor(issueKey, summary))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  if (issue.isLoading) return <aside className="panel"><p className="muted">Loading {issueKey}…</p></aside>
  if (issue.error || !issue.data) return <aside className="panel"><p className="error">{String(issue.error)}</p></aside>
  const f = issue.data.fields
  const sprints = (sprintField ? (f[sprintField] as Sprint[] | null) : null) ?? []

  return (
    <aside className="panel">
      <header>
        <a href={`${site}/browse/${issueKey}`} target="_blank" rel="noreferrer">{issueKey}</a>
        <span className={`status ${f.status.statusCategory.key}`}>{f.status.name}</span>
        <TransitionSelect issue={issue.data} />
        <button type="button" title="Copy a Claude Code prompt for this ticket (or drag the row into a terminal)" onClick={() => copyPrompt(f.summary)}>
          {copied ? 'Copied' : 'Copy prompt'}
        </button>
        <button type="button" className="link" onClick={onClose} title="Close (Esc)">✕</button>
      </header>
      <h2>{f.summary}</h2>
      <dl>
        <dt>Type</dt><dd>{f.issuetype.name}</dd>
        <dt>Assignee</dt><dd><AssigneeSelect issue={issue.data} meta={meta} /></dd>
        <dt>Reporter</dt><dd>{f.reporter?.displayName}</dd>
        <dt>Priority</dt><dd>{f.priority?.name}</dd>
        {f.parent && <><dt>Parent</dt><dd><button type="button" className="link inline" onClick={() => onOpen(f.parent!.key)}>{f.parent.key}</button> {f.parent.fields.summary}</dd></>}
        {sprintField ? <><dt>Sprint</dt><dd><SprintSelect issue={issue.data} sprintField={sprintField} /></dd></> : sprints.length > 0 && <><dt>Sprint</dt><dd>{sprints.map((s) => s.name).join(', ')}</dd></>}
        <dt>Labels</dt><dd><LabelEditor issue={issue.data} meta={meta} /></dd>
        <dt>Created</dt><dd title={new Date(f.created).toLocaleString()}>{ago(f.created)} ago</dd>
        <dt>Updated</dt><dd title={new Date(f.updated).toLocaleString()}>{ago(f.updated)} ago</dd>
      </dl>
      <TimeTracking issue={issue.data} myId={meta.myself.accountId} />
      {editing ? (
        <EditIssue issue={issue.data} meta={meta} sprints={allSprints} site={site} onClose={() => setEditing(false)} />
      ) : (
        <>
          <button type="button" className="link editlink" onClick={() => setEditing(true)}>Edit fields…</button>
          <section className="rich" dangerouslySetInnerHTML={{ __html: issue.data.renderedFields?.description || '<p class="muted">No description</p>' }} />
        </>
      )}
      {(f.subtasks?.length ?? 0) > 0 && (
        <>
          <h3>Subtasks <span className="muted">({f.subtasks!.filter((s) => s.fields.status.statusCategory.key === 'done').length}/{f.subtasks!.length} done)</span></h3>
          <ul className="subtasks">
            {f.subtasks!.map((s) => (
              <li key={s.key} className={s.fields.status.statusCategory.key === 'done' ? 'done' : ''}>
                <button type="button" className="link inline" onClick={() => onOpen(s.key)}>{s.key}</button>
                <span className="sum">{s.fields.summary}</span>
                <span className={`status ${s.fields.status.statusCategory.key}`}>{s.fields.status.name}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <h3>Comments {comments.data && <span className="muted">({comments.data.comments.length})</span>}</h3>
      <CommentBox issue={issue.data} />
      {comments.data?.comments.map((c) => (
        <article key={c.id} className="comment">
          <header><span className="avatar">{initials(c.author.displayName)}</span> {c.author.displayName} <span className="muted">{ago(c.created)} ago</span></header>
          <div className="rich" dangerouslySetInnerHTML={{ __html: c.renderedBody ?? '' }} />
        </article>
      ))}
    </aside>
  )
}
