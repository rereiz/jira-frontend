import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { addWorklog, deleteWorklog, fetchWorklogs, updateWorklog, type Issue, type TimeTracking as TT, type Worklog } from '../api'
import { textToAdf } from '../adf'
import { adfPlainText, formatSeconds, jiraStarted, parseDuration } from '../worklog'
import { initials } from './ResultList'

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const today = () => ymd(new Date())

/** Logged/estimate totals, a "log time" form and the worklog list. Tempo reads these same Jira worklogs. */
export default function TimeTracking({ issue, myId }: { issue: Issue; myId: string }) {
  const qc = useQueryClient()
  const worklogs = useQuery({ queryKey: ['worklogs', issue.key], queryFn: () => fetchWorklogs(issue.key) })
  const [spent, setSpent] = useState('')
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [deletingId, setDeletingId] = useState<string | null>(null) // row asking "Delete? Yes / No"
  const remove = useMutation({
    mutationFn: (id: string) => deleteWorklog(issue.key, id),
    onSuccess: () => {
      setDeletingId(null)
      return Promise.all([qc.invalidateQueries({ queryKey: ['worklogs', issue.key] }), qc.invalidateQueries({ queryKey: ['issue', issue.key] })])
    },
  })
  const secs = parseDuration(spent)
  const log = useMutation({
    mutationFn: (secs: number) => {
      // Today: the work just ended, so it started `secs` ago. Another day: 09:00 that day.
      const started = date === today() ? new Date(Date.now() - secs * 1000) : new Date(`${date}T09:00:00`)
      return addWorklog(issue.key, { timeSpentSeconds: secs, started: jiraStarted(started), ...(note.trim() && { comment: textToAdf(note.trim()) }) })
    },
    onSuccess: () => {
      setSpent(''); setNote('')
      return Promise.all([
        qc.invalidateQueries({ queryKey: ['worklogs', issue.key] }),
        qc.invalidateQueries({ queryKey: ['issue', issue.key] }),
      ])
    },
  })
  const submit = () => { if (secs && !log.isPending) log.mutate(secs) }

  const tt = (issue.fields.timetracking ?? {}) as TT
  const list = [...(worklogs.data?.worklogs ?? [])].sort((a, b) => b.started.localeCompare(a.started))
  const mine = list.filter((w) => w.author.accountId === myId).reduce((n, w) => n + w.timeSpentSeconds, 0)
  const est = tt.originalEstimateSeconds, used = tt.timeSpentSeconds ?? 0
  const pct = est ? Math.min(100, Math.round((used / est) * 100)) : null

  return (
    <>
      <h3>Time <span className="muted">
        {tt.timeSpent ?? '0m'} logged{mine > 0 && mine !== used ? ` (${formatSeconds(mine)} by you)` : ''}
        {tt.originalEstimate && ` · ${tt.originalEstimate} estimated`}
        {tt.remainingEstimate && ` · ${tt.remainingEstimate} left`}
      </span></h3>
      {pct !== null && <div className={used > est! ? 'timebar over' : 'timebar'} title={`${pct}% of estimate`}><span style={{ width: `${pct}%` }} /></div>}
      <form className="logtime" onSubmit={(e) => { e.preventDefault(); submit() }}>
        <input className="spent" placeholder="1h 30m" value={spent} onChange={(e) => setSpent(e.target.value)} disabled={log.isPending}
          aria-invalid={spent.trim() !== '' && !secs} title="Time spent: 1h 30m, 45m, or hours like 1.5" />
        <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value || today())} disabled={log.isPending} />
        <input className="note" placeholder="What did you work on? (optional)" value={note} onChange={(e) => setNote(e.target.value)} disabled={log.isPending} />
        <button type="submit" className="primary" disabled={!secs || log.isPending}>{log.isPending ? 'Logging…' : secs ? `Log ${formatSeconds(secs)}` : 'Log time'}</button>
      </form>
      {log.error && <p className="error">{String(log.error)}</p>}
      {worklogs.error && <p className="error">{String(worklogs.error)}</p>}
      {remove.error && <p className="error">Couldn't delete: {String(remove.error)}</p>}
      {list.length > 0 && (
        <ul className="worklogs">
          {list.map((w) => editingId === w.id ? (
            <li key={w.id} className="mine"><WorklogEdit issueKey={issue.key} worklog={w} onDone={() => setEditingId(null)} /></li>
          ) : (
            <li key={w.id} className={w.author.accountId === myId ? 'mine' : ''}>
              <span className="avatar" title={w.author.displayName}>{initials(w.author.displayName)}</span>
              <span className="when" title={new Date(w.started).toLocaleString()}>{new Date(w.started).toLocaleDateString()}</span>
              <strong className="dur">{formatSeconds(w.timeSpentSeconds)}</strong>
              <span className="note">{adfPlainText(w.comment)}</span>
              {w.author.accountId === myId && (deletingId === w.id ? (
                <span className="confirm">
                  Delete {formatSeconds(w.timeSpentSeconds)}?
                  <button type="button" className="link danger" disabled={remove.isPending} onClick={() => remove.mutate(w.id)}>{remove.isPending ? 'Deleting…' : 'Yes'}</button>
                  <button type="button" className="link" disabled={remove.isPending} onClick={() => setDeletingId(null)}>No</button>
                </span>
              ) : (
                <>
                  <button type="button" className="link" title="Edit this worklog" onClick={() => setEditingId(w.id)}>Edit</button>
                  <button type="button" className="link" title="Delete this worklog" onClick={() => { remove.reset(); setDeletingId(w.id) }}>Delete</button>
                </>
              ))}
            </li>
          ))}
        </ul>
      )}
    </>
  )
}

/** Inline editor for one of your worklogs. Changing the date keeps the original start time of day. */
function WorklogEdit({ issueKey, worklog, onDone }: { issueKey: string; worklog: Worklog; onDone: () => void }) {
  const qc = useQueryClient()
  const orig = new Date(worklog.started)
  const [spent, setSpent] = useState(formatSeconds(worklog.timeSpentSeconds))
  const [date, setDate] = useState(ymd(orig))
  const [note, setNote] = useState(adfPlainText(worklog.comment))
  const secs = parseDuration(spent)
  const save = useMutation({
    mutationFn: (secs: number) => {
      const [y, m, d] = date.split('-').map(Number)
      const started = new Date(orig); started.setFullYear(y, m - 1, d)
      // Send the note only if it changed, so formatting in an untouched comment is not flattened to plain text.
      const noteChanged = note.trim() !== adfPlainText(worklog.comment).trim()
      return updateWorklog(issueKey, worklog.id, { timeSpentSeconds: secs, started: jiraStarted(started), ...(noteChanged && { comment: textToAdf(note.trim()) }) })
    },
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ['worklogs', issueKey] }), qc.invalidateQueries({ queryKey: ['issue', issueKey] })])
      onDone()
    },
  })
  const submit = () => { if (secs && !save.isPending) save.mutate(secs) }
  return (
    <form className="logtime editing" onSubmit={(e) => { e.preventDefault(); submit() }} onKeyDown={(e) => e.key === 'Escape' && onDone()}>
      <input className="spent" autoFocus value={spent} onChange={(e) => setSpent(e.target.value)} disabled={save.isPending} aria-invalid={!secs} title="Time spent: 1h 30m, 45m, or hours like 1.5" />
      <input type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value || ymd(orig))} disabled={save.isPending} />
      <input className="note" placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} disabled={save.isPending} />
      <button type="submit" className="primary" disabled={!secs || save.isPending}>{save.isPending ? 'Saving…' : 'Save'}</button>
      <button type="button" onClick={onDone} disabled={save.isPending}>Cancel</button>
      {save.error && <span className="error">{String(save.error)}</span>}
    </form>
  )
}
