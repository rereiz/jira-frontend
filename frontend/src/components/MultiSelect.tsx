import { useEffect, useRef, useState } from 'react'

export type Option = { value: string; label: string; group?: string }

type Props = {
  label: string
  options: Option[]
  selected: string[]
  onChange: (selected: string[]) => void
  /** When given, the popup offers an "is / is not" switch and the button shows "not" while inverted. */
  negated?: boolean
  onNegate?: (negated: boolean) => void
}

export default function MultiSelect({ label, options, selected, onChange, negated = false, onNegate }: Props) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  const toggle = (v: string) => onChange(selected.includes(v) ? selected.filter((s) => s !== v) : [...selected, v])
  const q = query.toLowerCase()
  const visible = options.filter((o) => o.label.toLowerCase().includes(q))
  const summary = selected.length === 0 ? 'Any' : selected.length <= 2 ? selected.map((v) => options.find((o) => o.value === v)?.label ?? v).join(', ') : `${selected.length} selected`

  return (
    <div className="ms" ref={root}>
      <button type="button" className={selected.length ? (negated ? 'ms-btn active not' : 'ms-btn active') : 'ms-btn'} onClick={() => setOpen(!open)}>
        <span className="ms-label">{label}{negated && selected.length > 0 && <b> not</b>}:</span> <span className="ms-value" title={summary}>{summary}</span>
      </button>
      {open && (
        <div className="ms-pop">
          <input autoFocus placeholder="Filter…" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setOpen(false)} />
          {onNegate && (
            <div className="ms-mode">
              <button type="button" className={negated ? '' : 'on'} onClick={() => onNegate(false)}>is</button>
              <button type="button" className={negated ? 'on' : ''} onClick={() => onNegate(true)}>is not</button>
            </div>
          )}
          <div className="ms-list">
            {visible.map((o, i) => (
              <label key={o.value} className={o.group && visible[i - 1]?.group !== o.group ? 'ms-item group-start' : 'ms-item'}>
                <input type="checkbox" checked={selected.includes(o.value)} onChange={() => toggle(o.value)} />
                {o.label}
              </label>
            ))}
            {visible.length === 0 && <div className="ms-empty">No matches</div>}
          </div>
          {selected.length > 0 && (
            <button type="button" className="link" onClick={() => onChange([])}>Clear</button>
          )}
        </div>
      )}
    </div>
  )
}
