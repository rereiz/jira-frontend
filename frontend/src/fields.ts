import { adfToText, textToAdf } from './adf'
import { SPRINT_SCHEMA, type Sprint } from './api'

export type FieldSchema = { type: string; items?: string; system?: string; custom?: string }
export type FieldMeta = {
  key: string
  name: string
  required: boolean
  schema: FieldSchema
  allowedValues?: { id: string; name?: string; value?: string }[]
  operations?: string[]
}
export type Kind = 'text' | 'richtext' | 'number' | 'date' | 'datetime' | 'option' | 'options' | 'user' | 'labels' | 'sprint' | 'parent' | 'account' | 'team' | 'timetracking' | 'language' | 'unsupported'

/** Fields handled elsewhere (quick actions, transitions) or not editable through a form. */
export const EDIT_EXCLUDED = new Set(['assignee', 'labels', 'status', 'issuetype', 'project', 'reporter', 'comment', 'attachment', 'issuelinks', 'worklog', 'security'])
export const CREATE_EXCLUDED = new Set(['project', 'issuetype', 'reporter', 'attachment', 'issuelinks', 'timetracking', 'security'])
/** Shown in the create form even when optional. */
export const CREATE_PREFERRED = new Set(['summary', 'description', 'priority', 'labels', 'parent', 'assignee'])

export function editorKind(m: FieldMeta): Kind {
  const s = m.schema
  if (s.custom === SPRINT_SCHEMA) return 'sprint'
  if (s.system === 'parent') return 'parent'
  if (s.system === 'timetracking') return 'timetracking'
  if (s.custom?.endsWith('/static/account')) return 'account' // Tempo Account (Forge)
  if (s.custom?.endsWith(':atlassian-team')) return 'team'
  if (s.custom?.endsWith(':sd-request-language')) return 'language'
  if (s.system === 'description' || s.system === 'environment' || s.custom?.endsWith(':textarea')) return 'richtext'
  if (s.system === 'labels' || s.custom?.endsWith(':labels')) return 'labels'
  if (s.type === 'string') return 'text'
  if (s.type === 'number') return 'number'
  if (s.type === 'date') return 'date'
  if (s.type === 'datetime') return 'datetime'
  if (s.type === 'user') return 'user'
  if (['option', 'priority', 'version', 'component', 'resolution'].includes(s.type)) return m.allowedValues ? 'option' : 'unsupported'
  if (s.type === 'array' && ['option', 'version', 'component'].includes(s.items ?? '')) return m.allowedValues ? 'options' : 'unsupported'
  return 'unsupported'
}

export const optionLabel = (o: { name?: string; value?: string; id: string }) => o.name ?? o.value ?? o.id

/** Form value for a field's current Jira value. Strings for scalars, string[] for multi. Null = rich text we must not flatten. */
export function toInput(kind: Kind, value: unknown): string | string[] | null {
  const v = value as never
  switch (kind) {
    case 'text': return (value as string | null) ?? ''
    case 'richtext': return adfToText(value)
    case 'number': return value == null ? '' : String(value)
    case 'date': return (value as string | null) ?? ''
    case 'datetime': return value ? toLocalDateTime(value as string) : ''
    case 'option': return (value as { id: string } | null)?.id ?? ''
    case 'options': return ((value as { id: string }[] | null) ?? []).map((o) => o.id)
    case 'user': return (value as { accountId: string } | null)?.accountId ?? ''
    case 'labels': return ((value as string[] | null) ?? [])
    case 'sprint': { const s = (value as Sprint[] | null) ?? []; return String((s.find((x) => x.state === 'active') ?? s.at(-1))?.id ?? '') }
    case 'parent': return (value as { key: string } | null)?.key ?? ''
    case 'account': { const id = (value as { id: number | string } | null)?.id; return id == null ? '' : String(id) }
    case 'team': return (value as { id: string } | null)?.id ?? ''
    case 'timetracking': { const t = value as { originalEstimate?: string; remainingEstimate?: string } | null; return [t?.originalEstimate ?? '', t?.remainingEstimate ?? ''] }
    case 'language': return (value as { languageCode: string } | null)?.languageCode ?? ''
    default: return v
  }
}

export type Payload = { fields?: Record<string, unknown>; update?: Record<string, unknown[]> }

/** Jira request fragment for one edited field. */
export function toPayload(kind: Kind, fieldId: string, input: string | string[]): Payload {
  const f = (v: unknown): Payload => ({ fields: { [fieldId]: v } })
  const s = input as string
  switch (kind) {
    case 'text': return f(s)
    case 'richtext': return f(textToAdf(s))
    case 'number': return f(s.trim() === '' ? null : Number(s))
    case 'date': return f(s || null)
    case 'datetime': return f(s ? new Date(s).toISOString().replace('Z', '+0000') : null)
    case 'option': return f(s ? { id: s } : null)
    case 'options': return f((input as string[]).map((id) => ({ id })))
    case 'user': return f(s ? { accountId: s } : null)
    case 'labels': return f(input as string[])
    case 'sprint': return f(s ? Number(s) : null)
    case 'parent': return s ? f({ key: s }) : { update: { [fieldId]: [{ set: { none: true } }] } }
    // Tempo documents the Forge Account field as { id: "<account id>" }.
    case 'account': return f(s ? { id: s } : null)
    case 'team': return f(s || null)
    case 'timetracking': {
      const [original, remaining] = (input as string[]).map((x) => x.trim())
      return f({ ...(original && { originalEstimate: original }), ...(remaining && { remainingEstimate: remaining }) })
    }
    case 'language': return f(s ? { languageCode: s } : null)
    default: return {}
  }
}

export function mergePayloads(parts: Payload[]): Payload {
  return parts.reduce<Payload>((acc, p) => ({
    ...(acc.fields || p.fields ? { fields: { ...acc.fields, ...p.fields } } : {}),
    ...(acc.update || p.update ? { update: { ...acc.update, ...p.update } } : {}),
  }), {})
}

function toLocalDateTime(iso: string): string {
  const d = new Date(iso)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}
