import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { assignableUsers, createIssue, fetchCreateFields, fetchCreateTypes, fetchEpics, isActiveHuman, type Meta, type Sprint } from '../api'
import { CREATE_EXCLUDED, CREATE_PREFERRED, editorKind, mergePayloads, toPayload, type FieldMeta, type Kind } from '../fields'
import FieldEditor from './FieldEditor'

type Props = { meta: Meta; sprints: Sprint[]; defaultProject: string; onCreated: (key: string) => void; onCancel: () => void }

const empty = (kind: Kind): string | string[] => (kind === 'options' || kind === 'labels' ? [] : '')

export default function CreateIssue({ meta, sprints, defaultProject, onCreated, onCancel }: Props) {
  const qc = useQueryClient()
  const [project, setProject] = useState(defaultProject)
  const [typeId, setTypeId] = useState('')
  const [values, setValues] = useState<Record<string, string | string[]>>({})

  const types = useQuery({ queryKey: ['createTypes', project], queryFn: () => fetchCreateTypes(project), staleTime: 10 * 60_000 })
  const effectiveType = typeId && types.data?.issueTypes.some((t) => t.id === typeId) ? typeId : types.data?.issueTypes.find((t) => !t.subtask)?.id ?? ''
  const fields = useQuery({
    queryKey: ['createFields', project, effectiveType],
    queryFn: () => fetchCreateFields(project, effectiveType),
    enabled: !!effectiveType,
    staleTime: 10 * 60_000,
  })
  const users = useQuery({ queryKey: ['assignable', project], queryFn: () => assignableUsers(project), staleTime: 10 * 60_000 })
  const epics = useQuery({ queryKey: ['epics', [project]], queryFn: () => fetchEpics([project]), staleTime: 5 * 60_000 })

  const entries = (fields.data?.fields ?? [])
    .filter((f) => !CREATE_EXCLUDED.has(f.fieldId))
    .map((f) => ({ id: f.fieldId, m: { ...f, key: f.fieldId } as FieldMeta, kind: editorKind({ ...f, key: f.fieldId }) }))
    .filter((e) => e.m.required || CREATE_PREFERRED.has(e.id) || e.kind === 'sprint')
    .sort((a, b) => Number(b.id === 'summary') - Number(a.id === 'summary') || Number(b.id === 'description') - Number(a.id === 'description') || a.m.name.localeCompare(b.m.name))
  const missing = entries.filter((e) => e.m.required && e.kind !== 'unsupported' && !(values[e.id] ?? '').length).map((e) => e.m.name)
  const blocked = entries.filter((e) => e.m.required && e.kind === 'unsupported').map((e) => e.m.name)

  const create = useMutation({
    mutationFn: () => {
      const payload = mergePayloads(
        entries.filter((e) => e.kind !== 'unsupported' && (values[e.id] ?? '').length > 0).map((e) => toPayload(e.kind, e.id, values[e.id])),
      )
      return createIssue({ project: { key: project }, issuetype: { id: effectiveType }, ...payload.fields })
    },
    onSuccess: async (created) => {
      await qc.invalidateQueries({ queryKey: ['search'] })
      onCreated(created.key)
    },
  })
  const ctx = { users: (users.data ?? []).filter(isActiveHuman), epics: epics.data?.issues ?? [], sprints, labels: meta.labels }

  return (
    <aside className="panel">
      <header><strong>New issue</strong><button type="button" className="link" onClick={onCancel} title="Close (Esc)">✕</button></header>
      <form className="editform" onSubmit={(e) => { e.preventDefault(); if (!missing.length && !blocked.length) create.mutate() }}>
        <label><span>Project</span>
          <select value={project} onChange={(e) => { setProject(e.target.value); setTypeId(''); setValues({}) }}>
            {meta.projects.map((p) => <option key={p.key} value={p.key}>{p.key} · {p.name}</option>)}
          </select>
        </label>
        <label><span>Type</span>
          <select value={effectiveType} disabled={!types.data} onChange={(e) => { setTypeId(e.target.value); setValues({}) }}>
            {types.data?.issueTypes.filter((t) => !t.subtask).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
        {fields.isLoading && <p className="muted">Loading fields…</p>}
        {entries.map(({ id, m, kind }) => (
          <label key={id}>
            <span>{m.name}{m.required && ' *'}</span>
            <FieldEditor meta={m} kind={kind} value={values[id] ?? empty(kind)} onChange={(v) => setValues({ ...values, [id]: v })} ctx={ctx} disabled={create.isPending} />
          </label>
        ))}
        {blocked.length > 0 && <p className="error">Required fields this form can't fill: {blocked.join(', ')}. Create in Jira instead.</p>}
        <div className="formactions">
          <button type="submit" disabled={create.isPending || !effectiveType || missing.length > 0 || blocked.length > 0} title={missing.length ? `Missing: ${missing.join(', ')}` : ''}>
            {create.isPending ? 'Creating…' : 'Create'}
          </button>
          <button type="button" className="link" onClick={onCancel}>Cancel</button>
          {create.error && <span className="error">{String(create.error)}</span>}
        </div>
      </form>
    </aside>
  )
}
