import { useQuery } from '@tanstack/react-query'
import { fetchAccounts, fetchTeams, type Issue, type Sprint, type User } from '../api'
import { optionLabel, type FieldMeta, type Kind } from '../fields'
import MultiSelect from './MultiSelect'

export type EditorContext = { users: User[]; epics: Issue[]; sprints: Sprint[]; labels: string[] }

type Props = {
  meta: FieldMeta
  kind: Kind
  value: string | string[]
  onChange: (v: string | string[]) => void
  ctx: EditorContext
  disabled?: boolean
}

/** One form control for a Jira field, chosen by `kind`. Values are strings (or string[] for multi-value). */
export default function FieldEditor({ meta, kind, value, onChange, ctx, disabled }: Props) {
  const s = value as string
  const listId = `dl-${meta.key}`
  switch (kind) {
    case 'text':
      return <input value={s} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    case 'richtext':
      return <textarea rows={6} value={s} disabled={disabled} onChange={(e) => onChange(e.target.value)} placeholder="Blank line = paragraph, - bullets, ``` code" />
    case 'number':
      return <input type="number" step="any" value={s} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    case 'date':
      return <input type="date" value={s} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    case 'datetime':
      return <input type="datetime-local" value={s} disabled={disabled} onChange={(e) => onChange(e.target.value)} />
    case 'option':
      return (
        <select value={s} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {!meta.required && <option value="">—</option>}
          {meta.allowedValues?.map((o) => <option key={o.id} value={o.id}>{optionLabel(o)}</option>)}
        </select>
      )
    case 'options':
      return (
        <MultiSelect
          label={meta.name}
          options={(meta.allowedValues ?? []).map((o) => ({ value: o.id, label: optionLabel(o) }))}
          selected={value as string[]}
          onChange={onChange}
        />
      )
    case 'user':
      return (
        <select value={s} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="">Unassigned</option>
          {s && !ctx.users.some((u) => u.accountId === s) && <option value={s}>{s}</option>}
          {ctx.users.map((u) => <option key={u.accountId} value={u.accountId}>{u.displayName}</option>)}
        </select>
      )
    case 'labels':
      return (
        <>
          <input
            list={listId}
            value={(value as string[]).join(' ')}
            disabled={disabled}
            placeholder="space-separated"
            onChange={(e) => onChange(e.target.value.split(/[\s,]+/).filter(Boolean))}
          />
          <datalist id={listId}>{ctx.labels.map((l) => <option key={l} value={l} />)}</datalist>
        </>
      )
    case 'sprint':
      return (
        <select value={s} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          <option value="">No sprint</option>
          {s && !ctx.sprints.some((x) => String(x.id) === s) && <option value={s}>Sprint {s}</option>}
          {ctx.sprints.map((x) => <option key={x.id} value={String(x.id)}>{x.name} ({x.state})</option>)}
        </select>
      )
    case 'parent':
      return (
        <>
          <input list={listId} value={s} disabled={disabled} placeholder="epic key, empty = none" onChange={(e) => onChange(e.target.value.trim().split(/\s/)[0].toUpperCase())} />
          <datalist id={listId}>{ctx.epics.map((e) => <option key={e.key} value={e.key}>{e.fields.summary}</option>)}</datalist>
        </>
      )
    case 'account':
      return <LoadedSelect value={s} onChange={onChange} disabled={disabled} required={meta.required} queryKey={['accounts', meta.key]} load={() => fetchAccounts(meta.key)} />
    case 'team':
      return <LoadedSelect value={s} onChange={onChange} disabled={disabled} required={meta.required} queryKey={['teams', meta.key]} load={() => fetchTeams(meta.key)} />
    case 'timetracking': {
      const [original, remaining] = value as string[]
      return (
        <span className="estimates">
          <label>Original <input value={original} disabled={disabled} placeholder="e.g. 2h 30m" onChange={(e) => onChange([e.target.value, remaining])} /></label>
          <label>Remaining <input value={remaining} disabled={disabled} placeholder="e.g. 1h" onChange={(e) => onChange([original, e.target.value])} /></label>
        </span>
      )
    }
    case 'language': {
      const langs = (meta.allowedValues ?? []) as unknown as { languageCode: string; displayName: string }[]
      return (
        <select value={s} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {!meta.required && <option value="">—</option>}
          {langs.map((l) => <option key={l.languageCode} value={l.languageCode}>{l.displayName}</option>)}
        </select>
      )
    }
    default:
      return <span className="muted">not editable here</span>
  }
}

/** A select whose options are loaded on demand (Tempo Accounts, teams). Keeps the current value listed. */
function LoadedSelect({ value, onChange, disabled, required, queryKey, load }: {
  value: string; onChange: (v: string) => void; disabled?: boolean; required: boolean; queryKey: unknown[]; load: () => Promise<{ id: string; name: string }[]>
}) {
  const options = useQuery({ queryKey, queryFn: load, staleTime: 10 * 60_000 })
  const list = options.data ?? []
  return (
    <>
      <select value={value} disabled={disabled || options.isLoading} onChange={(e) => onChange(e.target.value)}>
        {!required && <option value="">{options.isLoading ? 'Loading…' : '—'}</option>}
        {value && !list.some((o) => o.id === value) && <option value={value}>{options.isLoading ? 'Loading…' : `#${value}`}</option>}
        {list.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
      </select>
      {options.error && <span className="error">{String(options.error)}</span>}
    </>
  )
}
