/** Time tracking helpers. Tempo stores its worklogs as Jira worklogs, so these go through the Jira API. */

/** "1h 30m", "45m", "1.5h" or a bare number of hours ("1,5") to seconds; null when unparseable or zero. */
export function parseDuration(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/,/g, '.')
  if (!s) return null
  let secs: number
  if (/^\d+(\.\d+)?$/.test(s)) secs = parseFloat(s) * 3600
  else {
    const m = s.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+)\s*m)?$/)
    if (!m || (!m[1] && !m[2])) return null
    secs = parseFloat(m[1] ?? '0') * 3600 + parseInt(m[2] ?? '0', 10) * 60
  }
  secs = Math.round(secs / 60) * 60
  return secs > 0 ? secs : null
}

export function formatSeconds(secs: number): string {
  const h = Math.floor(secs / 3600), m = Math.round((secs % 3600) / 60)
  return h && m ? `${h}h ${m}m` : h ? `${h}h` : `${m}m`
}

const pad = (n: number, w = 2) => String(n).padStart(w, '0')

/** Jira's worklog `started` format: local time with a numeric offset, e.g. 2026-09-28T09:05:00.000+0200. */
export function jiraStarted(d: Date): string {
  const off = -d.getTimezoneOffset(), a = Math.abs(off)
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}.000${off >= 0 ? '+' : '-'}${pad(Math.floor(a / 60))}${pad(a % 60)}`
}

/** Plain text of an ADF document, one line per top-level block (worklog comments come back as ADF). */
export function adfPlainText(doc: unknown): string {
  const walk = (n: any): string => (n?.type === 'text' ? n.text ?? '' : (n?.content ?? []).map(walk).join(''))
  return ((doc as any)?.content ?? []).map(walk).join('\n')
}
