import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { fetchEpics, type Issue, type Meta } from '../api'
import { bulkEdit, clearParentEdit, labelEdit, parseIssueKey, setParentEdit, type BulkResult } from '../bulk'
import { refreshAfterEdit } from '../refresh'
import { createLinks } from '../relations'
import ConvertSubtasks from './ConvertSubtasks'
import MoveDialog from './MoveDialog'
import { LinkResult, usePhrase } from './Relations'

type Props = { issues: Issue[]; meta: Meta; site: string; onClear: () => void; onDeselect: (keys: string[]) => void }

export default function BulkBar({ issues, meta, site, onClear, onDeselect }: Props) {
  const qc = useQueryClient()
  const [addLabel, setAddLabel] = useState('')
  const [removeLabel, setRemoveLabel] = useState('')
  const [parent, setParent] = useState('')
  const [notify, setNotify] = useState(false)
  const [moving, setMoving] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [result, setResult] = useState<BulkResult | null>(null)
  const [linkTo, setLinkTo] = useState('')
  const [linkResult, setLinkResult] = useState<BulkResult | null>(null)
  const [phrase, phraseSelect] = usePhrase(!!busy)

  const keys = issues.map((i) => i.key)
  const projects = [...new Set(issues.map((i) => i.fields.project.key))].sort()
  const presentLabels = [...new Set(issues.flatMap((i) => i.fields.labels))].sort()
  const epics = useQuery({ queryKey: ['epics', projects], queryFn: () => fetchEpics(projects), staleTime: 5 * 60_000 })

  // `skip`: issues reported as failed without sending anything.
  const run = async (what: string, body: unknown, skip: BulkResult['failed'] = []) => {
    setBusy(what)
    setResult(null)
    const r = await bulkEdit(keys.filter((k) => !skip.some((x) => x.key === k)), body, notify)
    r.failed.push(...skip)
    setResult(r)
    setBusy(null)
    await refreshAfterEdit(qc, r.ok)
  }
  const normalise = (l: string) => l.trim().replace(/\s+/g, '-')
  const parentKey = parseIssueKey(parent)
  // Jira accepts clearing a subtask's parent and silently keeps it: a subtask can't exist without one.
  const subtaskSkips = issues.filter((i) => i.fields.issuetype.subtask).map((i) => ({ key: i.key, error: 'subtask, needs a parent; change its type to detach it' }))
  const linkKey = parseIssueKey(linkTo)
  // Every selected ticket <phrase> the target; the target itself is skipped if selected.
  const link = async () => {
    if (!phrase || !linkKey) return
    setBusy('link')
    setLinkResult(null)
    const r = await createLinks(phrase, keys.filter((k) => k !== linkKey).map((k) => ({ from: k, to: linkKey, report: k })))
    setLinkResult(r)
    setBusy(null)
    if (!r.failed.length) setLinkTo('')
    await refreshAfterEdit(qc, [...r.ok, linkKey])
  }

  return (
    <div className="bulkbar">
      <strong>{keys.length} selected</strong>
      <button type="button" className="link" onClick={onClear}>clear</button>

      <span className="action">
        <input list="bulk-labels" placeholder="add label" value={addLabel} disabled={!!busy} onChange={(e) => setAddLabel(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && normalise(addLabel)) run('add', labelEdit('add', normalise(addLabel))).then(() => setAddLabel('')) }} />
        <button type="button" disabled={!!busy || !normalise(addLabel)} onClick={() => run('add', labelEdit('add', normalise(addLabel))).then(() => setAddLabel(''))}>Add</button>
        <datalist id="bulk-labels">{meta.labels.map((l) => <option key={l} value={l} />)}</datalist>
      </span>

      <span className="action">
        <select value={removeLabel} disabled={!!busy || presentLabels.length === 0} onChange={(e) => setRemoveLabel(e.target.value)}>
          <option value="">remove label…</option>
          {presentLabels.map((l) => <option key={l} value={l}>{l}</option>)}
        </select>
        <button type="button" disabled={!!busy || !removeLabel} onClick={() => run('remove', labelEdit('remove', removeLabel)).then(() => setRemoveLabel(''))}>Remove</button>
      </span>

      <span className="action">
        <input list="epics" placeholder="parent epic (key)" value={parent} disabled={!!busy} onChange={(e) => setParent(e.target.value)} className="parent" />
        <datalist id="epics">{epics.data?.issues.map((e) => <option key={e.key} value={`${e.key} — ${e.fields.summary}`} />)}</datalist>
        <button type="button" disabled={!!busy || !parentKey} onClick={() => run('parent', setParentEdit(parentKey!)).then(() => setParent(''))}>Set parent</button>
        <button type="button" disabled={!!busy} onClick={() => run('clear-parent', clearParentEdit(), subtaskSkips)}>Clear parent</button>
      </span>

      <span className="action">
        {phraseSelect}
        <input placeholder="ticket key" value={linkTo} disabled={!!busy} onChange={(e) => setLinkTo(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && link()} />
        <button type="button" disabled={!!busy || !phrase || !linkKey} onClick={link}>Link</button>
      </span>

      <ConvertSubtasks issues={issues} notify={notify} />

      <button type="button" disabled={!!busy} className={moving ? 'active' : ''} onClick={() => setMoving(!moving)}>Move to project…</button>

      <label className="check" title="Off: Jira sends no update emails for these edits">
        <input type="checkbox" checked={notify} disabled={!!busy} onChange={(e) => setNotify(e.target.checked)} /> Notify watchers
      </label>

      {busy && <span className="muted">Updating {keys.length} issues…</span>}
      {linkResult && <LinkResult result={linkResult} verb="linked" />}
      {result && (
        <span className={result.failed.length ? 'error' : 'muted'}>
          {result.ok.length} updated{result.failed.length > 0 && `, ${result.failed.length} failed: ${result.failed.map((f) => `${f.key} (${f.error})`).join('; ')}`}
        </span>
      )}
      {moving && <MoveDialog issues={issues} meta={meta} site={site} onDeselect={onDeselect} onClose={() => setMoving(false)} onMoved={() => { setMoving(false); onClear() }} />}
    </div>
  )
}
