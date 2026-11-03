import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type ReactElement } from 'react'
import { fetchChildren, jira, type Issue } from '../api'
import type { BulkResult } from '../bulk'
import { issueKeys } from '../jql'
import { refreshAfterEdit } from '../refresh'
import { createLinks, deleteLink, fetchLinkTypes, groupLinks, linkPhrases, type LinkedIssue, type LinkPhrase } from '../relations'

type Props = { issue: Issue; onOpen: (key: string) => void }

/** Everything the ticket is connected to: where it sits in the hierarchy (grandparent › parent › this),
 *  its children (an epic's issues or a ticket's subtasks) and its issue links, blockers first.
 *  Every related ticket opens in the panel with one click. */
export default function Relations({ issue, onOpen }: Props) {
  const f = issue.fields
  const parentKey = f.parent?.key
  // The parent object on an issue doesn't carry its own parent, so fetch one level up.
  const parent = useQuery({
    queryKey: ['issueParent', parentKey],
    queryFn: () => jira<Issue>(`rest/api/3/issue/${parentKey}?fields=parent,summary,status,issuetype`),
    enabled: !!parentKey,
    staleTime: 60_000,
  })
  const isEpic = f.issuetype.hierarchyLevel === 1
  const children = useQuery({ queryKey: ['children', [issue.key]], queryFn: () => fetchChildren([issue.key]), enabled: isEpic, staleTime: 30_000 })
  const links = groupLinks(f.issuelinks as never)
  const subtasks = f.subtasks ?? []
  const kids: LinkedIssue[] = isEpic ? (children.data ?? []) : subtasks
  const grand = parent.data?.fields.parent

  const [adding, setAdding] = useState(false)
  const done = (list: LinkedIssue[]) => list.filter((i) => i.fields.status.statusCategory.key === 'done').length

  return (
    <section className="relations">
      <h3>Relations <button type="button" className={`link small${adding ? ' active' : ''}`} onClick={() => setAdding(!adding)}>+ link</button></h3>
      {adding && <AddLinks issueKey={issue.key} onDone={() => setAdding(false)} />}
      {parentKey && (
        <nav className="relpath" aria-label="Hierarchy">
          {grand && <><button type="button" className="link inline" title={grand.fields.summary} onClick={() => onOpen(grand.key)}>{grand.key}</button><span className="muted"> {grand.fields.issuetype.name} › </span></>}
          <button type="button" className="link inline" onClick={() => onOpen(parentKey)}>{parentKey}</button>
          <span className="muted"> {f.parent!.fields.issuetype.name}</span> {f.parent!.fields.summary}
          <span className="muted"> › </span><strong>{issue.key}</strong>
        </nav>
      )}
      {(kids.length > 0 || (isEpic && children.isLoading)) && (
        <div className="relgroup">
          <h4>{isEpic ? 'Child issues' : 'Subtasks'} {kids.length > 0 && <span className="muted">{done(kids)}/{kids.length} done</span>}</h4>
          {isEpic && children.isLoading ? <p className="muted small">Loading…</p> : <RelList issues={kids} onOpen={onOpen} />}
        </div>
      )}
      {links.map((g) => (
        <div key={g.label} className="relgroup">
          <h4 className={g.blockedBy && g.issues.some((i) => i.fields.status.statusCategory.key !== 'done') ? 'warn' : ''}>
            {g.label} <span className="muted">{g.issues.length}</span>
          </h4>
          <RelList issues={g.issues} onOpen={onOpen} blockers={g.blockedBy} issueKey={issue.key} />
        </div>
      ))}
    </section>
  )
}

function RelList({ issues, onOpen, blockers = false, issueKey }: { issues: (LinkedIssue & { linkId?: string })[]; onOpen: (key: string) => void; blockers?: boolean; issueKey?: string }) {
  const qc = useQueryClient()
  const [confirm, setConfirm] = useState<string | null>(null)
  const [error, setError] = useState('')
  const remove = async (i: { key: string; linkId?: string }) => {
    setError('')
    try {
      await deleteLink(i.linkId!)
      setConfirm(null)
      await refreshAfterEdit(qc, [issueKey!, i.key])
    } catch (e) {
      setError(`${i.key}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return (<>
    <ul className="rellist">
      {issues.map((i) => {
        const cat = i.fields.status.statusCategory.key
        return (
          <li key={i.key} className={[cat === 'done' && 'done', blockers && cat !== 'done' && 'blocking'].filter(Boolean).join(' ')}>
            {i.fields.issuetype.iconUrl && <img src={i.fields.issuetype.iconUrl} alt={i.fields.issuetype.name} title={i.fields.issuetype.name} />}
            <button type="button" className="link inline" onClick={() => onOpen(i.key)}>{i.key}</button>
            <span className="sum">{i.fields.summary}</span>
            <span className={`status ${cat}`}>{i.fields.status.name}</span>
            {i.linkId && (confirm === i.linkId
              ? <span className="small">Remove link? <button type="button" onClick={() => remove(i)}>Remove</button> <button type="button" className="link" onClick={() => setConfirm(null)}>Cancel</button></span>
              : <button type="button" className="link unlink" title="Remove this link" onClick={() => setConfirm(i.linkId!)}>×</button>)}
          </li>
        )
      })}
    </ul>
    {error && <p className="error small">{error}</p>}
  </>)
}

/** Link type as read from the ticket you start at ("blocks", "is blocked by", …); "relates to" is the default.
 *  Returns the chosen phrase (null until the types load) and its select. */
export function usePhrase(disabled: boolean): [LinkPhrase | null, ReactElement] {
  const types = useQuery({ queryKey: ['linkTypes'], queryFn: fetchLinkTypes, staleTime: 60 * 60_000 })
  const phrases = linkPhrases(types.data ?? []).sort((a, b) => Number(b.type === 'Relates') - Number(a.type === 'Relates'))
  const [sel, setSel] = useState('')
  const phrase = phrases.find((p) => p.value === sel) ?? phrases[0] ?? null
  return [phrase, (
    <select value={phrase?.value ?? ''} disabled={disabled || !phrases.length} onChange={(e) => setSel(e.target.value)}>
      {phrases.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}
    </select>
  )]
}

export function LinkResult({ result, verb }: { result: BulkResult; verb: string }) {
  return (
    <span className={result.failed.length ? 'error small' : 'muted small'}>
      {result.ok.length} {verb}{result.failed.length > 0 && `, ${result.failed.length} failed: ${result.failed.map((f) => `${f.key} (${f.error})`).join('; ')}`}
    </span>
  )
}

/** "This ticket <phrase> each of these keys": paste or type several keys, separated by spaces or commas. */
function AddLinks({ issueKey, onDone }: { issueKey: string; onDone: () => void }) {
  const qc = useQueryClient()
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [phrase, phraseSelect] = usePhrase(busy)
  const [result, setResult] = useState<BulkResult | null>(null)
  const keys = (issueKeys(text) ?? []).filter((k) => k !== issueKey)
  const valid = !!text.trim() && issueKeys(text) !== null
  const submit = async () => {
    if (!phrase || !keys.length) return
    setBusy(true)
    setResult(null)
    const r = await createLinks(phrase, keys.map((k) => ({ from: issueKey, to: k, report: k })))
    setBusy(false)
    setResult(r)
    if (!r.failed.length) { setText(''); onDone() }
    await refreshAfterEdit(qc, [issueKey, ...r.ok])
  }
  return (
    <div className="addlinks">
      <span className="muted small">{issueKey}</span>
      {phraseSelect}
      <input autoFocus placeholder="keys, e.g. QBD-1 QBD-2" value={text} disabled={busy} onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') submit(); if (e.key === 'Escape') onDone() }} />
      <button type="button" disabled={busy || !phrase || !keys.length} onClick={submit}>{busy ? 'Linking…' : `Link ${keys.length || ''}`.trim()}</button>
      <button type="button" className="link" onClick={onDone}>Cancel</button>
      {text.trim() && !valid && <span className="error small">Only issue keys, separated by spaces or commas</span>}
      {result && <LinkResult result={result} verb="linked" />}
    </div>
  )
}
