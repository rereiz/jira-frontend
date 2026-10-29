import { useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { fetchBoards, fetchChildren, fetchEpics } from '../api'
import { countChildren } from '../epiclist'
import { applyOrder, loadOrder, moveKey, saveOrder } from '../planning'
import { Labels } from './ResultList'

type Props = { boardId: number | undefined; onBoardChange: (id: number) => void; selectedKey: string | null; onSelect: (key: string) => void }

/** The board's project's open epics in your own priority order: drag a row (or use ↑ ↓) to reorder.
 *  The order lives in this browser only; nothing is written to Jira. */
export default function Planning({ boardId, onBoardChange, selectedKey, onSelect }: Props) {
  const boards = useQuery({ queryKey: ['boards'], queryFn: fetchBoards, staleTime: 30 * 60_000 })
  const project = boards.data?.find((b) => b.id === boardId)?.location?.projectKey
  const epics = useQuery({ queryKey: ['epics', [project]], queryFn: () => fetchEpics([project!]), enabled: !!project, staleTime: 5 * 60_000 })
  const keys = epics.data?.issues.map((e) => e.key) ?? []
  const counts = useQuery({ queryKey: ['childCounts', keys], queryFn: async () => countChildren(await fetchChildren(keys)), enabled: keys.length > 0, staleTime: 30_000 })

  const [saved, setSaved] = useState<string[]>([])
  useEffect(() => setSaved(project ? loadOrder(project) : []), [project])
  const [confirmReset, setConfirmReset] = useState(false)
  const [drop, setDrop] = useState<{ key: string; after: boolean } | null>(null)

  const { ordered, fresh } = applyOrder(epics.data?.issues ?? [], saved)
  const reorder = (key: string, to: number) => {
    const next = moveKey(ordered.map((e) => e.key), key, to)
    setSaved(next)
    saveOrder(project!, next)
  }
  const reset = () => { setSaved([]); saveOrder(project!, []); setConfirmReset(false) }

  return (
    <div className="planning">
      <div className="toolbar">
        <select value={boardId ?? ''} onChange={(e) => onBoardChange(Number(e.target.value))}>
          {!boardId && <option value="">Choose a board…</option>}
          {boards.data?.map((b) => <option key={b.id} value={b.id}>{b.location?.projectKey ? `${b.location.projectKey} · ` : ''}{b.name}</option>)}
        </select>
        <span className="muted small">
          {epics.isFetching ? 'Loading…' : `${ordered.length} open epics`} · your order, kept in this browser only; Jira is not changed
        </span>
        <span className="grow" />
        {saved.length > 0 && (confirmReset
          ? <><span className="small">Back to Jira's order?</span> <button type="button" onClick={reset}>Reset</button> <button type="button" className="link" onClick={() => setConfirmReset(false)}>Cancel</button></>
          : <button type="button" className="link" onClick={() => setConfirmReset(true)}>Reset to Jira order</button>)}
      </div>
      {!project && boards.data && <p className="muted">This board has no project; choose a project board.</p>}
      {epics.error && <p className="error">{String(epics.error)}</p>}
      <ol className="planlist">
        {ordered.map((e, i) => {
          const f = e.fields
          const n = counts.data?.get(e.key)
          return (
            <li
              key={e.key}
              draggable
              className={[selectedKey === e.key && 'sel', drop?.key === e.key && (drop.after ? 'drop-after' : 'drop-before')].filter(Boolean).join(' ')}
              onClick={() => onSelect(e.key)}
              onDragStart={(ev) => { ev.dataTransfer.setData('application/x-plan', e.key); ev.dataTransfer.effectAllowed = 'move' }}
              onDragOver={(ev) => {
                if (!ev.dataTransfer.types.includes('application/x-plan')) return
                ev.preventDefault()
                const r = ev.currentTarget.getBoundingClientRect()
                setDrop({ key: e.key, after: ev.clientY > r.top + r.height / 2 })
              }}
              onDragLeave={() => setDrop((d) => (d?.key === e.key ? null : d))}
              onDrop={(ev) => {
                ev.preventDefault()
                const key = ev.dataTransfer.getData('application/x-plan')
                setDrop(null)
                if (!key || key === e.key) return
                // Position among the others: this row's index without the dragged one, plus one if dropped below it.
                const others = ordered.map((x) => x.key).filter((k) => k !== key)
                reorder(key, others.indexOf(e.key) + (drop?.after ? 1 : 0))
              }}
              onDragEnd={() => setDrop(null)}
            >
              <span className="rank">{i + 1}</span>
              <span className="grip" aria-hidden="true">⋮⋮</span>
              {f.issuetype.iconUrl && <img src={f.issuetype.iconUrl} alt="" />}
              <span className="key">{e.key}</span>
              <span className="sum" title={f.summary}>{f.summary}</span>
              {fresh.has(e.key) && <span className="plan-new" title="Not placed in your order yet">new</span>}
              <Labels labels={f.labels} />
              {n && <span className="muted small" title="Child issues done / total">{n.done}/{n.total}</span>}
              <span className={`status ${f.status.statusCategory.key}`}>{f.status.name}</span>
              <span className="moves" onClick={(ev) => ev.stopPropagation()}>
                <button type="button" className="link" disabled={i === 0} title="Move up" onClick={() => reorder(e.key, i - 1)}>↑</button>
                <button type="button" className="link" disabled={i === ordered.length - 1} title="Move down" onClick={() => reorder(e.key, i + 1)}>↓</button>
              </span>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
