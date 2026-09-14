import type { Issue, Sprint, User } from '../api'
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
    default:
      return <span className="muted">not editable here</span>
  }
}
