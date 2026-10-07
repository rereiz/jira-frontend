import { useEffect, useRef } from 'react'
import { attachTerminal, type Attached } from '../terminal'

export type DockSide = 'bottom' | 'left' | 'right'

type Props = {
  keys: string[]
  active: string | null
  side: DockSide
  size: number // height when at the bottom, width on a side
  minimized: boolean
  onActivate: (key: string) => void
  onClose: (key: string) => void
  onSide: (side: DockSide) => void
  onSize: (px: number) => void
  onMinimize: (min: boolean) => void
}

const SIDES: [DockSide, string, string][] = [['left', 'M1 1h5v12H1z', 'Dock left'], ['bottom', 'M1 8h14v5H1z', 'Dock at the bottom'], ['right', 'M10 1h5v12h-5z', 'Dock right']]

/** Claude Code terminals docked under or beside the app, one tab per ticket. Drag the inner edge to
 *  resize. Every tab stays connected while hidden, so switching keeps scrollback; closing a tab only detaches. */
export default function TerminalDock({ keys, active, side, size, minimized, onActivate, onClose, onSide, onSize, onMinimize }: Props) {
  const drag = (e: React.PointerEvent) => {
    e.preventDefault()
    const start = side === 'bottom' ? e.clientY : e.clientX, startSize = size
    const room = (side === 'bottom' ? window.innerHeight : window.innerWidth) - 200
    const move = (ev: PointerEvent) => {
      const delta = side === 'bottom' ? start - ev.clientY : side === 'right' ? start - ev.clientX : ev.clientX - start
      onSize(Math.min(room, Math.max(160, startSize + delta)))
    }
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up) }
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    if (minimized) onMinimize(false)
  }
  const hide = side === 'bottom' ? (minimized ? '▴' : '▾') : side === 'right' ? (minimized ? '◂' : '▸') : (minimized ? '▸' : '◂')
  return (
    <section className={`dock ${side}${minimized ? ' min' : ''}`} style={minimized ? undefined : side === 'bottom' ? { height: size } : { width: size }}>
      <div className="dock-grip" onPointerDown={drag} title="Drag to resize" />
      <nav className="dock-tabs">
        {keys.map((k) => (
          <span key={k} className={k === active && !minimized ? 'on' : ''}>
            <button type="button" onClick={() => { onActivate(k); onMinimize(false) }}>{k}</button>
            <button type="button" className="x" title="Close tab (the tmux session keeps running)" onClick={() => onClose(k)}>×</button>
          </span>
        ))}
        <span className="grow" />
        {!minimized && SIDES.map(([s, d, title]) => (
          <button key={s} type="button" className={`side${s === side ? ' on' : ''}`} title={title} onClick={() => onSide(s)}>
            <svg width="16" height="14" viewBox="0 0 16 14" aria-hidden="true"><rect x="0.5" y="0.5" width="15" height="13" rx="1.5" fill="none" stroke="currentColor" /><path d={d} fill="currentColor" /></svg>
          </button>
        ))}
        <button type="button" className="link" title={minimized ? 'Show terminals' : 'Minimize'} onClick={() => onMinimize(!minimized)}>{hide}</button>
      </nav>
      {keys.map((k) => <TermView key={k} sessionKey={k} visible={k === active && !minimized} />)}
    </section>
  )
}

function TermView({ sessionKey, visible }: { sessionKey: string; visible: boolean }) {
  const el = useRef<HTMLDivElement>(null)
  const term = useRef<Attached | null>(null)
  useEffect(() => {
    term.current = attachTerminal(el.current!, sessionKey)
    return () => term.current?.dispose()
  }, [sessionKey])
  useEffect(() => { if (visible) { term.current?.fit(); term.current?.focus() } }, [visible])
  return <div ref={el} className="dock-term" hidden={!visible} />
}
