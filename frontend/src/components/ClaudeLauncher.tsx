import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { lastRepo, lookupClaude, rememberRepo, startClaude } from '../claude'
import { ago } from './ResultList'

type Props = { issueKey: string; prompt: string; onClose: () => void; openTerminal: (key: string) => void }

/** Opens the ticket's Claude Code session in a terminal tab: attaches to a running tmux session,
 *  resumes the latest session of a worktree named after the ticket, or starts one in a repo with the prompt. */
export default function ClaudeLauncher({ issueKey, prompt, onClose, openTerminal }: Props) {
  const found = useQuery({ queryKey: ['claude', issueKey], queryFn: () => lookupClaude(issueKey), staleTime: 0 })
  const [repo, setRepo] = useState(lastRepo)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const launch = async (body: { path?: string; repo?: string; prompt?: string }) => {
    setBusy(true)
    setError('')
    try {
      await startClaude(issueKey, body)
      openTerminal(issueKey)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }

  const d = found.data
  return (
    <section className="claude">
      <h3>Claude Code <button type="button" className="link" onClick={onClose}>close</button></h3>
      {found.isLoading && <p className="muted small">Looking for worktrees and sessions…</p>}
      {found.error && <p className="error">{String(found.error)}</p>}
      {d && !d.available && <p className="muted small">Needs tmux and claude on PATH where the backend runs: start it with <code>nix develop</code> on this machine, not in the container.</p>}
      {d?.available && (
        <>
          {d.running && (
            <p>tmux session <code>{issueKey}</code> is running. <button type="button" onClick={() => { openTerminal(issueKey); onClose() }}>Open terminal</button></p>
          )}
          {!d.running && d.worktrees.length > 0 && (
            <ul className="rellist">
              {d.worktrees.map((w) => (
                <li key={w.path}>
                  <span className="sum" title={w.path}><strong>{w.repo}</strong> {w.path.split('/').pop()} <span className="muted">{w.branch}</span></span>
                  <span className="muted small">{w.session ? `session ${ago(new Date(w.session.updated * 1000).toISOString())} ago` : 'no session'}</span>
                  <button type="button" disabled={busy} onClick={() => launch({ path: w.path })}>{w.session ? 'Resume' : 'Start here'}</button>
                </li>
              ))}
            </ul>
          )}
          {!d.running && (
            <p className="claude-new">
              {d.worktrees.length ? 'Or start a new session in ' : 'No worktree or session for this ticket yet. Start one in '}
              <select value={repo} onChange={(e) => setRepo(e.target.value)}>
                <option value="">repo…</option>
                {d.repos.map((r) => <option key={r} value={r}>{r}</option>)}
              </select>{' '}
              <button type="button" disabled={busy || !d.repos.includes(repo)} title={prompt} onClick={() => { rememberRepo(repo); launch({ repo, prompt }) }}>Start with prompt</button>
            </p>
          )}
          {error && <p className="error">{error}</p>}
        </>
      )}
    </section>
  )
}
