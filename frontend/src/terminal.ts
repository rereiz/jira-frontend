/** An xterm.js terminal attached over a WebSocket to the ticket's tmux session (backend/claude_term.py).
 *  Disposing it only detaches; the session keeps running and `tmux attach -t <key>` reaches it too. */
import { FitAddon } from '@xterm/addon-fit'
import { Terminal } from '@xterm/xterm'
import '@xterm/xterm/css/xterm.css'

export type Attached = { fit: () => void; focus: () => void; dispose: () => void }

export function attachTerminal(el: HTMLElement, key: string): Attached {
  const term = new Terminal({ cursorBlink: true, fontSize: 13, fontFamily: 'ui-monospace, monospace', theme: { background: '#1e1e1e' } })
  const fitter = new FitAddon()
  term.loadAddon(fitter)
  term.open(el)

  const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/claude/${encodeURIComponent(key)}/term`)
  ws.binaryType = 'arraybuffer'
  const send = (msg: object) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)) }
  // A hidden tab has no size; fitting it would shrink the session to nothing.
  const fit = () => { if (el.clientWidth && el.clientHeight) { fitter.fit(); send({ t: 'resize', cols: term.cols, rows: term.rows }) } }
  ws.onopen = () => { fit(); term.focus() }
  ws.onmessage = (e) => term.write(new Uint8Array(e.data as ArrayBuffer))
  ws.onclose = () => term.write(`\r\n\x1b[2m[${key}: session ended or detached. Close the tab and open it again to reattach.]\x1b[0m\r\n`)
  term.onData((d) => send({ t: 'in', d }))
  // Fit once the size settles, so dragging the dock edge resizes tmux once instead of on every frame.
  // (xterm 6.0 draws tmux's screen rows off after widening; stay on 5.5.)
  let settle: ReturnType<typeof setTimeout> | undefined
  const observer = new ResizeObserver(() => { clearTimeout(settle); settle = setTimeout(fit, 100) })
  observer.observe(el)

  return { fit, focus: () => term.focus(), dispose: () => { clearTimeout(settle); observer.disconnect(); ws.close(); term.dispose() } }
}
