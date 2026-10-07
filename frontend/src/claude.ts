/** Claude Code sessions per ticket, run by the backend in tmux (backend/claude_term.py). */

export type Worktree = { path: string; repo: string; branch: string; session: { id: string; updated: number } | null }
export type ClaudeLookup = { available: false } | { available: true; running: boolean; worktrees: Worktree[]; repos: string[] }

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/claude/${path}`, init)
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(body.detail ?? `${r.status} ${r.statusText}`)
  return body as T
}

export const lookupClaude = (key: string) => call<ClaudeLookup>(encodeURIComponent(key))

export const startClaude = (key: string, body: { path?: string; repo?: string; prompt?: string }) =>
  call<{ started: boolean }>(`${encodeURIComponent(key)}/start`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

const REPO = 'jira-front.claudeRepo'
export const lastRepo = () => { try { return localStorage.getItem(REPO) ?? '' } catch { return '' } }
export const rememberRepo = (repo: string) => { try { localStorage.setItem(REPO, repo) } catch { /* private window */ } }
