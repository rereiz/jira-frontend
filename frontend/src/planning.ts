/** A personal priority order of epics, kept in this browser only (localStorage, per project). Nothing is
 *  written to Jira. */

const storageKey = (project: string) => `jira-front.planning.${project}`

export function loadOrder(project: string): string[] {
  try { return JSON.parse(localStorage.getItem(storageKey(project)) ?? '[]') as string[] } catch { return [] }
}

export function saveOrder(project: string, order: string[]) {
  try {
    if (order.length) localStorage.setItem(storageKey(project), JSON.stringify(order))
    else localStorage.removeItem(storageKey(project))
  } catch { /* private window: the order lasts until reload */ }
}

/** Epics in the saved order; ones not in it yet (new, or never ordered) follow in Jira's rank order and are
 *  reported as `fresh`. Saved keys of epics that are gone (done, moved) are dropped. */
export function applyOrder<T extends { key: string }>(epics: T[], saved: string[]): { ordered: T[]; fresh: Set<string> } {
  const byKey = new Map(epics.map((e) => [e.key, e]))
  const known = saved.filter((k) => byKey.has(k))
  const fresh = epics.filter((e) => !known.includes(e.key))
  return { ordered: [...known.map((k) => byKey.get(k)!), ...fresh], fresh: saved.length ? new Set(fresh.map((e) => e.key)) : new Set() }
}

/** The order with `key` moved to position `to` (0-based, in the order without it). */
export function moveKey(order: string[], key: string, to: number): string[] {
  const rest = order.filter((k) => k !== key)
  const at = Math.max(0, Math.min(to, rest.length))
  return [...rest.slice(0, at), key, ...rest.slice(at)]
}
