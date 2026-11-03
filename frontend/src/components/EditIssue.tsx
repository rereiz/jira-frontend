import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { assignableForIssue, fetchEditMeta, fetchEpics, isActiveHuman, updateIssue, type Issue, type Meta, type Sprint } from '../api'
import { EDIT_EXCLUDED, editorKind, mergePayloads, toInput, toPayload, type FieldMeta } from '../fields'
import FieldEditor from './FieldEditor'
import { refreshAfterEdit } from '../refresh'

type Props = { issue: Issue; meta: Meta; sprints: Sprint[]; site: string; onClose: () => void }

const FIRST = ['summary', 'description']

export default function EditIssue({ issue, meta, sprints, site, onClose }: Props) {
  const qc = useQueryClient()
  const editmeta = useQuery({ queryKey: ['editmeta', issue.key], queryFn: () => fetchEditMeta(issue.key) })
  const users = useQuery({ queryKey: ['assignable-issue', issue.key], queryFn: () => assignableForIssue(issue.key), staleTime: 10 * 60_000 })
  const epics = useQuery({ queryKey: ['epics', [issue.fields.project.key]], queryFn: () => fetchEpics([issue.fields.project.key]), staleTime: 5 * 60_000 })
  const [edits, setEdits] = useState<Record<string, string | string[]>>({})

  const save = useMutation({
    mutationFn: () => {
      const fields = editmeta.data!.fields
      return updateIssue(issue.key, mergePayloads(Object.entries(edits).map(([id, v]) => toPayload(editorKind(fields[id]), id, v))))
    },
    onSuccess: async () => {
      setEdits({})
      await refreshAfterEdit(qc, issue.key)
      onClose()
    },
  })

  if (editmeta.isLoading) return <p className="muted">Loading fields…</p>
  if (!editmeta.data) return <p className="error">{String(editmeta.error)}</p>

  const entries = Object.entries(editmeta.data.fields)
    .filter(([id]) => !EDIT_EXCLUDED.has(id))
    .map(([id, m]) => ({ id, m: { ...m, key: id } as FieldMeta, kind: editorKind({ ...m, key: id }) }))
    .sort((a, b) => (FIRST.indexOf(b.id) + 1 || -99) - (FIRST.indexOf(a.id) + 1 || -99) || a.m.name.localeCompare(b.m.name))
  const editable = entries.filter((e) => e.kind !== 'unsupported')
  const rest = entries.filter((e) => e.kind === 'unsupported')
  const ctx = { users: (users.data ?? []).filter(isActiveHuman), epics: epics.data?.issues ?? [], sprints, labels: meta.labels }
  const dirty = Object.keys(edits).length > 0

  return (
    <form className="editform" onSubmit={(e) => { e.preventDefault(); if (dirty) save.mutate() }}>
      {editable.map(({ id, m, kind }) => {
        const current = toInput(kind, issue.fields[id])
        // Jira keeps a subtask's parent whatever it's told, so editing it would only look saved.
        if (kind === 'parent' && issue.fields.issuetype.subtask)
          return (
            <label key={id}><span>{m.name}</span>
              <span>{current || '—'} <span className="muted">(a subtask keeps its parent; convert it to a task to detach it)</span></span>
            </label>
          )
        if (current === null)
          return (
            <label key={id}><span>{m.name}</span>
              <span className="muted">Rich formatting — <a href={`${site}/browse/${issue.key}`} target="_blank" rel="noreferrer">edit in Jira</a></span>
            </label>
          )
        return (
          <label key={id} className={id in edits ? 'dirty' : ''}>
            <span>{m.name}{m.required && ' *'}</span>
            <FieldEditor meta={m} kind={kind} value={edits[id] ?? current} onChange={(v) => setEdits({ ...edits, [id]: v })} ctx={ctx} disabled={save.isPending} />
          </label>
        )
      })}
      {rest.length > 0 && <p className="muted small">Not editable here: {rest.map((e) => e.m.name).join(', ')}</p>}
      <div className="formactions">
        <button type="submit" disabled={!dirty || save.isPending}>{save.isPending ? 'Saving…' : `Save${dirty ? ` (${Object.keys(edits).length})` : ''}`}</button>
        <button type="button" className="link" onClick={() => { setEdits({}); onClose() }}>Cancel</button>
        {save.error && <span className="error">{String(save.error)}</span>}
      </div>
    </form>
  )
}
