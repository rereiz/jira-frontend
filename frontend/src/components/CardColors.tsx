import { nextDefaultColor, type CardColor } from '../cardcolor'

type Props = { rules: CardColor[]; onChange: (rules: CardColor[]) => void; onClose: () => void; labels: string[] }

/** Popover editor for board card colors: one row per label, first matching row wins. Saves as you edit. */
export default function CardColors({ rules, onChange, onClose, labels }: Props) {
  const set = (i: number, patch: Partial<CardColor>) => onChange(rules.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  /** Swaps row i with the one above (-1) or below (+1). */
  const move = (i: number, d: -1 | 1) => { const next = [...rules]; [next[i + d], next[i]] = [next[i], next[i + d]]; onChange(next) }
  return (
    <div className="help-pop colors-pop">
      <h4>Board card colors</h4>
      <p className="muted small">Cards with one of these labels get its color. When a card has several, the highest priority wins: 1 beats 2. Use ↑ ↓ to reorder.</p>
      {rules.map((r, i) => (
        <div key={i} className="color-row">
          <span className="prio" title={`Priority ${i + 1}`}>{i + 1}</span>
          <input type="color" value={r.color} onChange={(e) => set(i, { color: e.target.value })} title="Pick a color" />
          <input list="color-labels" placeholder="label" value={r.label} autoFocus={i === rules.length - 1 && !r.label} onChange={(e) => set(i, { label: e.target.value.trim() })} />
          <button type="button" className="icon" title="Higher priority" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
          <button type="button" className="icon" title="Lower priority" disabled={i === rules.length - 1} onClick={() => move(i, 1)}>↓</button>
          <button type="button" className="icon" title="Remove" onClick={() => onChange(rules.filter((_, j) => j !== i))}>×</button>
        </div>
      ))}
      <datalist id="color-labels">{labels.map((l) => <option key={l} value={l} />)}</datalist>
      <div className="color-actions">
        <button type="button" onClick={() => onChange([...rules, { label: '', color: nextDefaultColor(rules) }])}>+ Add label</button>
        <span className="grow" />
        <button type="button" className="primary" onClick={onClose}>Done</button>
      </div>
    </div>
  )
}
