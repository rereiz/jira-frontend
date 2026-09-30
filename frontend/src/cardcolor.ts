/** Labels that tint the whole board card, each with a chosen color, in priority order.
 *  Personal, kept in this browser only. */

export type CardColor = { label: string; color: string }

const KEY = 'jira-front.cardLabels'

/** Suggested colors for new rows, well apart from each other (label chip hues can collide). */
export const DEFAULT_COLORS = ['#14b8a6', '#3b82f6', '#f97316', '#a855f7', '#f43f5e', '#22c55e']
export const nextDefaultColor = (rules: CardColor[]) => DEFAULT_COLORS.find((c) => !rules.some((r) => r.color === c)) ?? DEFAULT_COLORS[rules.length % DEFAULT_COLORS.length]

const isHex = (c: unknown): c is string => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)

/** Stored rules; also accepts the earlier comma-separated label list and gives it the default palette. */
export function parseStored(raw: string | null): CardColor[] {
  if (!raw) return []
  if (raw.trimStart().startsWith('[')) {
    try {
      const v = JSON.parse(raw)
      return Array.isArray(v) ? v.filter((r) => typeof r?.label === 'string' && isHex(r.color)).map((r) => ({ label: r.label, color: r.color })) : []
    } catch {
      return []
    }
  }
  const seen = new Set<string>()
  return raw.split(/[\s,]+/)
    .filter((l) => l && !seen.has(l.toLowerCase()) && seen.add(l.toLowerCase()))
    .map((label, i) => ({ label, color: DEFAULT_COLORS[i % DEFAULT_COLORS.length] }))
}

export function loadCardColors(): CardColor[] {
  try {
    return parseStored(localStorage.getItem(KEY))
  } catch {
    return []
  }
}

export function saveCardColors(rules: CardColor[]) {
  try {
    if (rules.length) localStorage.setItem(KEY, JSON.stringify(rules))
    else localStorage.removeItem(KEY)
  } catch { /* storage blocked: colors last for this session only */ }
}

/** Color of the first rule whose label the card carries (case-insensitive), or undefined. */
export function cardColor(labels: string[], rules: CardColor[]): string | undefined {
  const have = new Set(labels.map((l) => l.toLowerCase()))
  return rules.find((r) => r.label.trim() && have.has(r.label.trim().toLowerCase()))?.color
}
