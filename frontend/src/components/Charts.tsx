import { useState } from 'react'

/* Inline SVG charts following the dataviz method: two validated series colours (blue, orange), thin marks,
   hairline grid, a legend for two series, hover tooltips, and a table view for accessibility. */

const W = 640, H = 260, PAD = { l: 40, r: 16, t: 12, b: 28 }
const nice = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

function yTicks(max: number): number[] {
  if (max <= 0) return [0]
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 500].find((s) => max / s <= 5) ?? Math.ceil(max / 5)
  const ticks: number[] = []
  for (let v = 0; v < max + step - 1e-9; v += step) ticks.push(v) // last tick is always >= max
  return ticks
}

function Frame({ children, ticks, yMax, footer }: { children: React.ReactNode; ticks: number[]; yMax: number; footer?: React.ReactNode }) {
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / yMax)
  return (
    <>
      <svg className="chart" viewBox={`0 0 ${W} ${H}`} role="img">
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD.l} x2={W - PAD.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={PAD.l - 6} y={y(t)} dy="0.32em" textAnchor="end" className="tick">{nice(t)}</text>
          </g>
        ))}
        {children}
      </svg>
      {footer}
    </>
  )
}

export type LineSeries = { name: string; values: (number | null)[]; className: string }

export function LineChart({ labels, series, unit }: { labels: string[]; series: LineSeries[]; unit: string }) {
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const yMax = Math.max(1, ...series.flatMap((s) => s.values.filter((v): v is number => v !== null)))
  const ticks = yTicks(yMax)
  const top = ticks[ticks.length - 1] || yMax
  const x = (i: number) => PAD.l + ((W - PAD.l - PAD.r) * i) / Math.max(1, labels.length - 1)
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / top)
  const path = (vals: (number | null)[]) =>
    vals.map((v, i) => (v === null ? null : `${x(i)},${y(v)}`)).filter(Boolean).map((p, i) => (i === 0 ? `M${p}` : `L${p}`)).join(' ')
  const lastIdx = (vals: (number | null)[]) => vals.reduce<number>((acc, v, i) => (v !== null ? i : acc), -1)
  const every = Math.ceil(labels.length / 8)

  return (
    <div className="chartbox">
      <Frame ticks={ticks} yMax={top}>
        {labels.map((l, i) => (i === labels.length - 1 || (i % every === 0 && labels.length - 1 - i >= every / 2)) ? (
          <text key={l} x={x(i)} y={H - PAD.b + 16} textAnchor="middle" className="tick">{l.slice(5)}</text>
        ) : null)}
        {series.map((s) => {
          const li = lastIdx(s.values)
          const lv = li >= 0 ? s.values[li] : null
          return (
            <g key={s.name} className={s.className}>
              <path d={path(s.values)} className="line" />
              {lv !== null && <circle cx={x(li)} cy={y(lv)} r={4} className="dot" />}
            </g>
          )
        })}
        {hover !== null && <line x1={x(hover)} x2={x(hover)} y1={PAD.t} y2={H - PAD.b} className="crosshair" />}
        <rect x={PAD.l} y={PAD.t} width={W - PAD.l - PAD.r} height={H - PAD.t - PAD.b} fill="transparent"
          onMouseMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHover(Math.round(((e.clientX - r.left) / r.width) * (labels.length - 1))) }}
          onMouseLeave={() => setHover(null)} />
      </Frame>
      <div className="legend">
        {series.map((s) => <span key={s.name} className={s.className}><i className="swatch" /> {s.name}</span>)}
        {hover !== null && <span className="tooltip">{labels[hover]}: {series.map((s) => { const v = s.values[hover]; return `${s.name} ${v === null ? '–' : nice(v)}` }).join(' · ')} {unit}</span>}
        <button type="button" className="link" onClick={() => setTable(!table)}>{table ? 'Hide table' : 'Table'}</button>
      </div>
      {table && (
        <table className="datatable"><thead><tr><th>Day</th>{series.map((s) => <th key={s.name}>{s.name}</th>)}</tr></thead>
          <tbody>{labels.map((l, i) => <tr key={l}><td>{l}</td>{series.map((s) => <td key={s.name}>{s.values[i] === null ? '–' : nice(s.values[i]!)}</td>)}</tr>)}</tbody></table>
      )}
    </div>
  )
}

export type BarGroup = { label: string; title?: string; values: number[] }

export type Overlay = { name: string; values: (number | null)[]; className: string }

export function BarChart({ groups, series, unit, overlay }: { groups: BarGroup[]; series: { name: string; className: string }[]; unit: string; overlay?: Overlay }) {
  const [hover, setHover] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  const yMax = Math.max(1, ...groups.flatMap((g) => g.values), ...(overlay?.values.filter((v): v is number => v !== null) ?? []))
  const ticks = yTicks(yMax)
  const top = ticks[ticks.length - 1] || yMax
  const y = (v: number) => PAD.t + (H - PAD.t - PAD.b) * (1 - v / top)
  const slot = (W - PAD.l - PAD.r) / Math.max(1, groups.length)
  const barW = Math.min(24, (slot * 0.7) / series.length)
  const groupW = barW * series.length + 2 * (series.length - 1)
  const every = Math.ceil(groups.length / 8)

  return (
    <div className="chartbox">
      <Frame ticks={ticks} yMax={top}>
        {groups.map((g, gi) => {
          const x0 = PAD.l + slot * gi + (slot - groupW) / 2
          return (
            <g key={g.label} onMouseEnter={() => setHover(gi)} onMouseLeave={() => setHover(null)}>
              <rect x={PAD.l + slot * gi} y={PAD.t} width={slot} height={H - PAD.t - PAD.b} fill="transparent" />
              {g.values.map((v, si) => {
                const h = Math.max(0, y(0) - y(v))
                const bx = x0 + si * (barW + 2)
                return <path key={si} className={`bar ${series[si].className}`} d={`M${bx},${y(0)} v${-Math.max(0, h - 4)} a4,4 0 0 1 4,-4 h${barW - 8} a4,4 0 0 1 4,4 v${Math.max(0, h - 4)} z`} />
              })}
              {(gi === groups.length - 1 || (gi % every === 0 && groups.length - 1 - gi >= every / 2)) && (
                <text x={PAD.l + slot * gi + slot / 2} y={H - PAD.b + 16} textAnchor="middle" className="tick">{g.label.length > 12 ? g.label.slice(0, 11) + '…' : g.label}</text>
              )}
            </g>
          )
        })}
        <line x1={PAD.l} x2={W - PAD.r} y1={y(0)} y2={y(0)} className="axis" />
        {overlay && (
          <g className={overlay.className} pointerEvents="none">
            <path className="line" d={overlay.values.map((v, i) => (v === null ? null : `${PAD.l + slot * i + slot / 2},${y(v)}`)).filter(Boolean).map((p, i) => (i === 0 ? `M${p}` : `L${p}`)).join(' ')} />
            {overlay.values.map((v, i) => v !== null && <circle key={i} cx={PAD.l + slot * i + slot / 2} cy={y(v)} r={4} className="dot" />)}
          </g>
        )}
      </Frame>
      <div className="legend">
        {series.map((s) => <span key={s.name} className={s.className}><i className="swatch" /> {s.name}</span>)}
        {overlay && <span className={overlay.className}><i className="swatch line" /> {overlay.name}</span>}
        {hover !== null && (
          <span className="tooltip">
            {groups[hover].title ?? groups[hover].label}: {series.map((s, si) => `${s.name} ${nice(groups[hover].values[si])}`).join(' · ')}
            {overlay && overlay.values[hover] !== null && ` · ${overlay.name} ${nice(overlay.values[hover]!)}`} {unit}
          </span>
        )}
        <button type="button" className="link" onClick={() => setTable(!table)}>{table ? 'Hide table' : 'Table'}</button>
      </div>
      {table && (
        <table className="datatable"><thead><tr><th></th>{series.map((s) => <th key={s.name}>{s.name}</th>)}{overlay && <th>{overlay.name}</th>}</tr></thead>
          <tbody>{groups.map((g, gi) => <tr key={g.label}><td>{g.title ?? g.label}</td>{g.values.map((v, i) => <td key={i}>{nice(v)}</td>)}{overlay && <td>{overlay.values[gi] === null ? '–' : nice(overlay.values[gi]!)}</td>}</tr>)}</tbody></table>
      )}
    </div>
  )
}
