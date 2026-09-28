import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { addComment, assignableForIssue, doTransition, editLabels, fetchActiveAssignees, fetchTransitions, setAssignee, splitActive, type Issue, type Meta } from '../api'
import { textToAdf } from '../adf'
import { labelStyle } from './ResultList'

type Props = { issue: Issue; meta: Meta }

/** Wraps a mutation so every successful edit refetches the issue, its comments and the result list. */
function useEdit<T>(key: string, fn: (arg: T) => Promise<unknown>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['issue', key] }),
        qc.invalidateQueries({ queryKey: ['comments', key] }),
        qc.invalidateQueries({ queryKey: ['search'] }),
      ]),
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
        placeholder="Add a comment… (blank line = paragraph, - bullets, ``` code; Ctrl+Enter to post)"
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
