/** Text handed to Claude Code when a ticket is dragged out of the app or "Copy prompt" is pressed. */

export const DEFAULT_TEMPLATE =
  'Go into plan mode. We need to start work on {key} "{summary}" ({url}). Create a worktree and start planning a solution.'

const KEY = 'jira-front.prompt'

export function loadTemplate(): string {
  try {
    return localStorage.getItem(KEY) || DEFAULT_TEMPLATE
  } catch {
    return DEFAULT_TEMPLATE
  }
}

export function saveTemplate(template: string) {
  if (template.trim() && template !== DEFAULT_TEMPLATE) localStorage.setItem(KEY, template)
  else localStorage.removeItem(KEY)
}

export function renderPrompt(template: string, vars: { key: string; summary: string; url: string }): string {
  return template.replace(/\{(key|summary|url)\}/g, (_, name: keyof typeof vars) => vars[name])
}

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) return navigator.clipboard.writeText(text)
  const ta = document.createElement('textarea')
  ta.value = text
  ta.style.position = 'fixed'
  document.body.appendChild(ta)
  ta.select()
  document.execCommand('copy')
  ta.remove()
}
