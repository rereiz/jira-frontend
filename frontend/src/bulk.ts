import { jira } from './api'

/** Request bodies for PUT /rest/api/3/issue/{key}. */
export const labelEdit = (op: 'add' | 'remove', label: string) => ({ update: { labels: [{ [op]: label }] } })
export const setParentEdit = (parentKey: string) => ({ fields: { parent: { key: parentKey } } })
export const clearParentEdit = () => ({ update: { parent: [{ set: { none: true } }] } })

/** "ABC-123 — Some summary" or "abc-123" → "ABC-123"; null when no key is present. */
export function parseIssueKey(input: string): string | null {
  const m = input.trim().match(/^([A-Za-z][A-Za-z0-9_]+-\d+)\b/)
  return m ? m[1].toUpperCase() : null
}

export type BulkResult = { ok: string[]; failed: { key: string; error: string }[] }

/** Applies the same edit to every issue, a few at a time; never throws, reports per issue.
 *  Unless `notify` is set, Jira is told not to email watchers (needs project or Jira admin rights). */
export async function bulkEdit(keys: string[], body: unknown, notify = false, concurrency = 4): Promise<BulkResult> {
  const result: BulkResult = { ok: [], failed: [] }
  const queue = [...keys]
  const worker = async () => {
    for (let key = queue.shift(); key !== undefined; key = queue.shift()) {
      try {
        await jira<void>(`rest/api/3/issue/${key}${notify ? '' : '?notifyUsers=false'}`, { method: 'PUT', body: JSON.stringify(body) })
        result.ok.push(key)
      } catch (e) {
        result.failed.push({ key, error: e instanceof Error ? e.message : String(e) })
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, keys.length) }, worker))
  return result
}
