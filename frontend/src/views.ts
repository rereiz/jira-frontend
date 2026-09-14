import { defaultFilter, type FilterState } from './jql'

const KEY = 'jira-front.views'

export type SavedView = { name: string; filter: FilterState }

export function loadViews(): SavedView[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '[]')
  } catch {
    return []
  }
}

export function saveViews(views: SavedView[]) {
  localStorage.setItem(KEY, JSON.stringify(views))
}

export function filterFromUrl(): FilterState | null {
  const raw = new URLSearchParams(location.search).get('f')
  if (!raw) return null
  try {
    return { ...defaultFilter, ...JSON.parse(raw) }
  } catch {
    return null
  }
}

export function filterToUrl(filter: FilterState) {
  const params = new URLSearchParams(location.search)
  params.set('f', JSON.stringify(filter))
  history.replaceState(null, '', `${location.pathname}?${params}`)
}
