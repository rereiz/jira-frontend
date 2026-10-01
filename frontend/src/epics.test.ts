import { afterEach, expect, it, vi } from 'vitest'
import { fetchEpics } from './api'

afterEach(() => vi.unstubAllGlobals())

it('fetchEpics follows nextPageToken until the last page', async () => {
  const pages = [
    { issues: [{ key: 'E-1' }, { key: 'E-2' }], nextPageToken: 't2', isLast: false },
    { issues: [{ key: 'E-3' }], isLast: true },
  ]
  const bodies: { nextPageToken?: string; jql: string }[] = []
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    bodies.push(JSON.parse(init.body as string))
    return new Response(JSON.stringify(pages[bodies.length - 1]), { status: 200 })
  }))
  const r = await fetchEpics(['ABC'])
  expect(r.issues.map((i) => i.key)).toEqual(['E-1', 'E-2', 'E-3'])
  expect(bodies.map((b) => b.nextPageToken)).toEqual([undefined, 't2'])
  expect(bodies[0].jql).toContain('issuetype = Epic')
})
