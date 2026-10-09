import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { addComment, assignableForIssue, doTransition, editLabels, fetchActiveAssignees, fetchBoards, fetchBoardSprints, fetchTransitions, setAssignee, splitActive, updateComment, updateIssue, type Comment, type Issue, type Meta, type Sprint } from '../api'
import { textToAdf } from '../adf'
import { refreshAfterEdit } from '../refresh'
import { labelStyle } from './ResultList'

type Props = { issue: Issue; meta: Meta }

/** Wraps a mutation so every successful edit refetches the issue, its comments, the list and the board. */
function useEdit<T>(key: string, fn: (arg: T) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['comments', key] }); return refreshAfterEdit(qc, key) },
  })
}

export function TransitionSelect({ issue }: { issue: Issue }) {
  const transitions = useQuery({ queryKey: ['transitions', issue.key, issue.fields.status.id], queryFn: () => fetchTransitions(issue.key) })
  const move = useEdit(issue.key, (id: string) => doTransition(issue.key, id))
  return (
    <span className="action">
      <select value="" disabled={move.isPending || !transitions.data} onChange={(e) => e.target.value && move.mutate(e.target.value)}>
        <option value="">{move.isPending ? 'Moving…' : 'Move to…'}</option>
        {transitions.data?.transitions.map((t) => <option key={t.id} value={t.id}>{t.name === t.to.name ? t.name : `${t.name} → ${t.to.name}`}</option>)}
      </select>
      {move.error && <span className="error">{String(move.error)}</span>}
    </span>
  )
}

export function AssigneeSelect({ issue, meta }: Props) {
  const users = useQuery({ queryKey: ['assignable-issue', issue.key], queryFn: () => assignableForIssue(issue.key), staleTime: 10 * 60_000 })
  const active = useQuery({ queryKey: ['activeAssignees', [issue.fields.project.key]], queryFn: () => fetchActiveAssignees([issue.fields.project.key]), staleTime: 10 * 60_000 })
  const people = splitActive(users.data ?? [], active.data ?? [])
  const assign = useEdit(issue.key, (accountId: string | null) => setAssignee(issue.key, accountId))
  const current = issue.fields.assignee?.accountId ?? ''
  const known = [...people.active, ...people.others].some((u) => u.accountId === current)
  return (
    <span className="action">
      <select value={current} disabled={assign.isPending} onChange={(e) => assign.mutate(e.target.value || null)}>
        <option value="">Unassigned</option>
        {issue.fields.assignee && !known && <option value={current}>{issue.fields.assignee.displayName}</option>}
        {people.active.length > 0 && (
          <optgroup label={`Active in ${issue.fields.project.key}`}>
            {people.active.map((u) => <option key={u.accountId} value={u.accountId}>{u.displayName}</option>)}
          </optgroup>
        )}
        {people.others.length > 0 && (
          <optgroup label="Other assignable">
            {people.others.map((u) => <option key={u.accountId} value={u.accountId}>{u.displayName}</option>)}
          </optgroup>
        )}
      </select>
      {current !== meta.myself.accountId && (
        <button type="button" className="link" disabled={assign.isPending} onClick={() => assign.mutate(meta.myself.accountId)}>assign to me</button>
      )}
      {assign.error && <span className="error">{String(assign.error)}</span>}
    </span>
  )
}

export function LabelEditor({ issue, meta }: Props) {
  const [draft, setDraft] = useState('')
  const edit = useEdit(issue.key, ({ op, label }: { op: 'add' | 'remove'; label: string }) => editLabels(issue.key, op, label))
  const add = () => {
    const label = draft.trim().replace(/\s+/g, '-')
    if (label && !issue.fields.labels.includes(label)) edit.mutate({ op: 'add', label })
    setDraft('')
  }
  return (
    <span className="action labels">
      {issue.fields.labels.map((l) => (
        <span key={l} className="label" style={labelStyle(l)}>
          {l} <button type="button" className="x" title="Remove label" disabled={edit.isPending} onClick={() => edit.mutate({ op: 'remove', label: l })}>×</button>
        </span>
      ))}
      <input
        list="all-labels"
        placeholder="+ label"
        value={draft}
        disabled={edit.isPending}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
        onBlur={() => draft && add()}
      />
      <datalist id="all-labels">{meta.labels.map((l) => <option key={l} value={l} />)}</datalist>
      {edit.error && <span className="error">{String(edit.error)}</span>}
    </span>
  )
}

export function CommentBox({ issue }: { issue: Issue }) {
  const [draft, setDraft] = useState('')
  const post = useEdit(issue.key, (text: string) => addComment(issue.key, textToAdf(text)))
  const submit = () => {
    if (!draft.trim()) return
    post.mutate(draft, { onSuccess: () => setDraft('') })
  }
  return (
    <div className="commentbox">
      <textarea
        rows={3}
        placeholder="Add a comment… (Markdown: **bold**, *italic*, `code`, [link](url), - and 1. lists, # headings, ``` blocks; Ctrl+Enter to post)"
        value={draft}
        disabled={post.isPending}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit() }}
      />
      <div>
        <button type="button" disabled={post.isPending || !draft.trim()} onClick={submit}>{post.isPending ? 'Posting…' : 'Comment'}</button>
        {post.error && <span className="error">{String(post.error)}</span>}
      </div>
    </div>
  )
}

/** Edits a comment in place. Only plain comments get here (see adfToText), so nothing is flattened. */
export function CommentEditor({ issueKey, comment, text, onDone }: { issueKey: string; comment: Comment; text: string; onDone: () => void }) {
  const [draft, setDraft] = useState(text)
  const save = useEdit(issueKey, (t: string) => updateComment(issueKey, comment.id, textToAdf(t)))
  const submit = () => {
    if (!draft.trim()) return
    if (draft === text) return onDone()
    save.mutate(draft, { onSuccess: onDone })
  }
  return (
    <div className="commentbox">
      <textarea
        rows={Math.min(12, Math.max(3, draft.split('\n').length + 1))}
        autoFocus
        value={draft}
        disabled={save.isPending}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit()
          if (e.key === 'Escape') onDone()
        }}
      />
      <div>
        <button type="button" disabled={save.isPending || !draft.trim()} onClick={submit}>{save.isPending ? 'Saving…' : 'Save'}</button>
        <button type="button" className="link" disabled={save.isPending} onClick={onDone}>Cancel</button>
        {save.error && <span className="error">{String(save.error)}</span>}
      </div>
    </div>
  )
}

/** Moves the issue to an active or future sprint of its project's board, or out of sprints (backlog).
 *  Closed sprints it was in are listed beside the picker. Subtasks follow their parent's sprint. */
export function SprintSelect({ issue, sprintField }: { issue: Issue; sprintField: string }) {
  const sprints = (issue.fields[sprintField] as Sprint[] | null) ?? []
  const open = sprints.filter((s) => s.state !== 'closed')
  const closed = sprints.filter((s) => s.state === 'closed')
  const boards = useQuery({ queryKey: ['boards'], queryFn: fetchBoards, staleTime: 30 * 60_000 })
  // The project's own scrum board first; otherwise the board of a sprint the issue is in.
  const boardId = boards.data?.find((b) => b.location?.projectKey === issue.fields.project.key && b.type === 'scrum')?.id ?? sprints.at(-1)?.boardId
  const options = useQuery({ queryKey: ['boardSprints', boardId], queryFn: () => fetchBoardSprints(boardId!), enabled: !!boardId, staleTime: 10 * 60_000 })
  const move = useEdit(issue.key, (id: string) => updateIssue(issue.key, { fields: { [sprintField]: id ? Number(id) : null } }))
  const current = String(open.find((s) => s.state === 'active')?.id ?? open[0]?.id ?? '')
  const list = [...(options.data ?? [])]
  for (const s of open) if (!list.some((x) => x.id === s.id)) list.push(s)
  // Sprints from different boards can share a name; tell them apart by the board they were made on.
  const label = (s: Sprint) => {
    if (list.filter((x) => x.name === s.name).length < 2) return s.name
    const board = boards.data?.find((b) => b.id === (s.originBoardId ?? s.boardId))
    return `${s.name} · ${board?.name ?? `#${s.id}`}`
  }

  if (issue.fields.issuetype.subtask) return <span>{sprints.map((s) => s.name).join(', ') || '—'} <span className="muted">(follows its parent)</span></span>
  return (
    <span className="action">
      <select value={current} disabled={move.isPending || (!options.data && !!boardId)} onChange={(e) => move.mutate(e.target.value)}>
        <option value="">{move.isPending ? 'Moving…' : 'Backlog (no sprint)'}</option>
        {list.map((s) => <option key={s.id} value={String(s.id)}>{label(s)}{s.state === 'active' ? ' (active)' : ''}</option>)}
      </select>
      {closed.length > 0 && <span className="muted small" title={closed.map((s) => s.name).join(', ')}>was in {closed.length === 1 ? closed[0].name : `${closed.length} earlier sprints`}</span>}
      {(move.error || options.error) && <span className="error">{String(move.error ?? options.error)}</span>}
    </span>
  )
}
