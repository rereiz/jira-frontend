import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { accountField, fetchComments, fetchIssue, type Meta, type Sprint, type TimeTracking as TT } from '../api'
import { adfToText } from '../adf'
import { copyText } from '../prompt'
import ClaudeLauncher from './ClaudeLauncher'
import ConvertSubtasks from './ConvertSubtasks'
import EditIssue from './EditIssue'
import { AssigneeSelect, CommentBox, CommentEditor, LabelEditor, SprintSelect, TransitionSelect } from './QuickActions'
import { ago, initials } from './ResultList'
import Relations from './Relations'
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
  openTerminal: (key: string) => void
}

export default function IssuePanel({ issueKey, onClose, sprintField, site, meta, allSprints, promptFor, onOpen, openTerminal }: Props) {
  const issue = useQuery({ queryKey: ['issue', issueKey], queryFn: () => fetchIssue(issueKey) })
  const comments = useQuery({ queryKey: ['comments', issueKey], queryFn: () => fetchComments(issueKey) })
  const [copied, setCopied] = useState(false)
  const [editing, setEditing] = useState(false)
  const [claude, setClaude] = useState(false)
  const [editingComment, setEditingComment] = useState<string | null>(null)
  const copyPrompt = async (summary: string) => {
    await copyText(promptFor(issueKey, summary))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  if (issue.isLoading) return <aside className="panel"><p className="muted">Loading {issueKey}…</p></aside>
  if (issue.error || !issue.data) return <aside className="panel"><p className="error">{String(issue.error)}</p></aside>
  const f = issue.data.fields
  const sprints = (sprintField ? (f[sprintField] as Sprint[] | null) : null) ?? []
  const accountId = accountField(meta)?.id
  const account = accountId ? (f[accountId] as { value?: string } | null) : null
  const due = f.duedate as string | null | undefined
  const tt = (f.timetracking ?? {}) as TT

  return (
    <aside className="panel">
      <header>
        <a href={`${site}/browse/${issueKey}`} target="_blank" rel="noreferrer">{issueKey}</a>
        <span className={`status ${f.status.statusCategory.key}`}>{f.status.name}</span>
        <TransitionSelect issue={issue.data} />
        <button type="button" title="Copy a Claude Code prompt for this ticket (or drag the row into a terminal)" onClick={() => copyPrompt(f.summary)}>
          {copied ? 'Copied' : 'Copy prompt'}
        </button>
        <button type="button" className={claude ? 'active' : ''} title="Open this ticket's Claude Code session in a terminal tab (tmux)" onClick={() => setClaude(!claude)}>▶ Claude</button>
        <button type="button" className="link" onClick={onClose} title="Close (Esc)">✕</button>
      </header>
      {claude && <ClaudeLauncher issueKey={issueKey} prompt={promptFor(issueKey, f.summary)} onClose={() => setClaude(false)} openTerminal={openTerminal} />}
      <h2>{f.summary}</h2>
      <dl>
        <dt>Type</dt><dd>{f.issuetype.name} {f.issuetype.subtask && <ConvertSubtasks issues={[issue.data]} notify={false} />}</dd>
        <dt>Parent</dt><dd>{f.parent ? <button type="button" className="link" onClick={() => onOpen(f.parent!.key)}>{f.parent.key} · {f.parent.fields.summary}</button> : '—'}</dd>
        <dt>Assignee</dt><dd><AssigneeSelect issue={issue.data} meta={meta} /></dd>
        <dt>Reporter</dt><dd>{f.reporter?.displayName}</dd>
        <dt>Priority</dt><dd>{f.priority?.name}</dd>
        {sprintField ? <><dt>Sprint</dt><dd><SprintSelect issue={issue.data} sprintField={sprintField} /></dd></> : sprints.length > 0 && <><dt>Sprint</dt><dd>{sprints.map((s) => s.name).join(', ')}</dd></>}
        <dt>Labels</dt><dd><LabelEditor issue={issue.data} meta={meta} /></dd>
        <dt>Components</dt><dd>{f.components?.map((c) => c.name).join(', ') || '—'}</dd>
        {accountId && <><dt>Account</dt><dd>{account?.value ?? '—'}</dd></>}
        <dt>Due date</dt><dd>{due ? new Date(`${due}T00:00:00`).toLocaleDateString() : '—'}</dd>
        <dt>Original estimate</dt><dd>{tt.originalEstimate ?? '—'}</dd>
        <dt>Time remaining</dt><dd>{tt.remainingEstimate ?? '—'}</dd>
        <dt>Created</dt><dd title={new Date(f.created).toLocaleString()}>{ago(f.created)} ago</dd>
        <dt>Updated</dt><dd title={new Date(f.updated).toLocaleString()}>{ago(f.updated)} ago</dd>
      </dl>
      <Relations issue={issue.data} onOpen={onOpen} />
      <TimeTracking issue={issue.data} myId={meta.myself.accountId} />
      {editing ? (
        <EditIssue issue={issue.data} meta={meta} sprints={allSprints} site={site} onClose={() => setEditing(false)} />
      ) : (
        <>
          <button type="button" className="link editlink" onClick={() => setEditing(true)}>Edit fields…</button>
          <section className="rich" dangerouslySetInnerHTML={{ __html: issue.data.renderedFields?.description || '<p class="muted">No description</p>' }} />
        </>
      )}
      <h3>Comments {comments.data && <span className="muted">({comments.data.comments.length})</span>}</h3>
      <CommentBox issue={issue.data} />
      {comments.data?.comments.map((c) => {
        const mine = c.author.accountId === meta.myself.accountId
        // Only comments textToAdf could have written are edited here; rich ones (mentions, formatting,
        // tables…) open in Jira so nothing is flattened.
        const text = mine ? adfToText(c.body) : null
        return (
          <article key={c.id} className="comment">
            <header>
              <span className="avatar">{initials(c.author.displayName)}</span> {c.author.displayName}
              <span className="muted" title={c.updated !== c.created ? `Edited ${new Date(c.updated).toLocaleString()}` : undefined}>{ago(c.created)} ago{c.updated !== c.created && ' · edited'}</span>
              {mine && editingComment !== c.id && (text !== null
                ? <button type="button" className="link small" onClick={() => setEditingComment(c.id)}>Edit</button>
                : <a className="small" href={`${site}/browse/${issueKey}?focusedCommentId=${c.id}`} target="_blank" rel="noreferrer" title="Has formatting this editor would lose">Edit in Jira</a>)}
            </header>
            {editingComment === c.id && text !== null
              ? <CommentEditor issueKey={issueKey} comment={c} text={text} onDone={() => setEditingComment(null)} />
              : <div className="rich" dangerouslySetInnerHTML={{ __html: c.renderedBody ?? '' }} />}
          </article>
        )
      })}
    </aside>
  )
}
