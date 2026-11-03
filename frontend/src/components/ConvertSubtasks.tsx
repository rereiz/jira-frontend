import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { bulkMove, fetchBulkTask, fetchByKeys, fetchMeta, fetchProjectStatuses, sprintFieldId, type Issue } from '../api'
import { bulkEdit, type BulkResult } from '../bulk'
import { planConvert, sprintMoves } from '../convert'
import { runMove, type MoveProgress, type MoveResult } from '../move'
import { refreshAfterEdit } from '../refresh'

type Props = { issues: Issue[]; notify: boolean; onDone?: () => void }

/** Turns subtasks into a standard type (Task by default) in their own project, through Jira's bulk move.
 *  They leave their parent story and land in its epic, if it has one; those not done also join the story's
 *  open sprint, so they stay on the board. */
export default function ConvertSubtasks({ issues, notify, onDone }: Props) {
  const qc = useQueryClient()
  const subtasks = issues.filter((i) => i.fields.issuetype.subtask)
  const project = subtasks[0]?.fields.project.key
  const [open, setOpen] = useState(false)
  const types = useQuery({ queryKey: ['projectStatuses', project], queryFn: () => fetchProjectStatuses(project!), enabled: open && !!project })
  const standard = (types.data ?? []).filter((t) => !t.subtask)
  // The subtask's parent field doesn't carry the story's own parent, so look the stories up.
  const storyKeys = [...new Set(subtasks.flatMap((i) => (i.fields.parent ? [i.fields.parent.key] : [])))].sort()
  const meta = useQuery({ queryKey: ['meta'], queryFn: () => fetchMeta(), staleTime: 10 * 60_000 })
  const sprintField = meta.data ? sprintFieldId(meta.data) : undefined
  const stories = useQuery({ queryKey: ['convertStories', storyKeys, sprintField], queryFn: () => fetchByKeys(storyKeys, sprintField), enabled: open && storyKeys.length > 0 && !!meta.data })
  const epicOf = Object.fromEntries(subtasks.flatMap((i) => {
    const epic = stories.data?.find((s) => s.key === i.fields.parent?.key)?.fields.parent
    return epic ? [[i.key, epic.id]] : []
  }))
  const epicKeys = [...new Set(stories.data?.flatMap((s) => (s.fields.parent ? [s.fields.parent.key] : [])) ?? [])]
  const [typeId, setTypeId] = useState('')
  const target = standard.find((t) => t.id === typeId) ?? standard.find((t) => t.name === 'Task') ?? standard[0]
  const [progress, setProgress] = useState<MoveProgress | null>(null)
  const [result, setResult] = useState<MoveResult | null>(null)
  const [sprinted, setSprinted] = useState<BulkResult | null>(null)
  if (!subtasks.length) return null

  const ready = !!target && (!storyKeys.length || stories.isSuccess)
  const plan = ready ? planConvert(subtasks, project!, target!, notify, epicOf) : null
  const convert = async () => {
    if (!plan?.payloads.length) return
    setResult(null)
    setSprinted(null)
    const r = await runMove([plan.payloads], { submit: bulkMove, poll: fetchBulkTask }, setProgress)
    // Converted tasks don't inherit the story's sprint any more: put the open ones back in it.
    const failedIds = new Set(r.failed.map((f) => f.id))
    const converted = subtasks.filter((i) => plan.payloads.some((p) => Object.values(p.targetToSourcesMapping).some((m) => m.issueIdsOrKeys.includes(i.key))) && !failedIds.has(i.id))
    let sprintFailed = false
    if (!r.errors.length && sprintField && stories.data) {
      const all: BulkResult = { ok: [], failed: [] }
      for (const [id, keys] of Object.entries(sprintMoves(converted, stories.data, sprintField))) {
        const s = await bulkEdit(keys, { fields: { [sprintField]: Number(id) } }, notify)
        all.ok.push(...s.ok); all.failed.push(...s.failed)
      }
      if (all.ok.length || all.failed.length) setSprinted(all)
      sprintFailed = all.failed.length > 0
    }
    setProgress(null)
    setResult(r)
    // Parents list their subtasks, so they change too.
    await refreshAfterEdit(qc, [...subtasks.map((i) => i.key), ...storyKeys, ...epicKeys])
    if (!r.errors.length && !r.failed.length && !sprintFailed) onDone?.()
  }

  const what = issues.length > 1 ? `${subtasks.length} subtask${subtasks.length > 1 ? 's' : ''} ` : ''
  if (!open) return <button type="button" className="link" onClick={() => setOpen(true)}>Convert {what}to task…</button>
  return (
    <span className="action">
      Convert {subtasks.length} subtask{subtasks.length > 1 && 's'} to
      <select value={target?.id ?? ''} disabled={!!progress || !standard.length} onChange={(e) => setTypeId(e.target.value)}>
        {standard.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <button type="button" disabled={!!progress || !plan?.payloads.length} onClick={convert}>{progress ? `Converting… ${progress.percent}%` : 'Convert'}</button>
      <button type="button" className="link" disabled={!!progress} onClick={() => setOpen(false)}>Cancel</button>
      <span className="muted small">{epicKeys.length ? `They leave their story and go under its epic (${epicKeys.join(', ')}).` : 'They leave their parent.'}</span>
      {plan && plan.skipped.length > 0 && <span className="muted small">Skipped: {plan.skipped.map((s) => `${s.key} (${s.reason})`).join(', ')}</span>}
      {(types.error || stories.error) && <span className="error small">{String(types.error || stories.error)}</span>}
      {result && (
        <span className={result.errors.length || result.failed.length ? 'error small' : 'muted small'}>
          {result.moved} converted{result.failed.length > 0 && `, ${result.failed.length} failed: ${result.failed.map((f) => `issue ${f.id} (${f.errors.join('; ')})`).join(', ')}`}
          {result.errors.length > 0 && ` — ${result.errors.join('; ')}`}
        </span>
      )}
      {sprinted && (
        <span className={sprinted.failed.length ? 'error small' : 'muted small'}>
          {sprinted.ok.length} put in their story's sprint{sprinted.failed.length > 0 && `, ${sprinted.failed.length} failed: ${sprinted.failed.map((f) => `${f.key} (${f.error})`).join('; ')}`}
        </span>
      )}
    </span>
  )
}
