import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { parseBoardAssignees } from './board'
import { accountField, approximateCount, fetchChildren, fetchEpics, fetchMeta, fetchRankOrder, fetchSprints, rankIssues, search, sprintFieldId, type RankPlan, type Sprint } from './api'
import Board, { type BoardQuick } from './components/Board'
import BulkBar from './components/BulkBar'
import CreateIssue from './components/CreateIssue'
import Reports from './components/Reports'
import Timeline from './components/Timeline'
import Planning from './components/Planning'
import FilterBar, { SortControl } from './components/FilterBar'
import IssuePanel from './components/IssuePanel'
import ResultList, { GROUP_LABELS, currentSprint, groupIssues, visibleIssues, type GroupBy } from './components/ResultList'
import { countJql, defaultFilter, labelVariants, toJql, type FilterState } from './jql'
import { copyText, loadTemplate, renderPrompt, saveTemplate } from './prompt'
import { loadCardColors, saveCardColors, type CardColor } from './cardcolor'
import { countChildren } from './epiclist'
import CardColors from './components/CardColors'
import type { DockSide } from './components/TerminalDock'
import { filterFromUrl, filterToUrl, loadViews, saveViews, type SavedView } from './views'

// xterm.js is only downloaded once a terminal tab is open.
const TerminalDock = lazy(() => import('./components/TerminalDock'))

const SHORTCUTS: [string, string][] = [
  ['j / k', 'Next / previous issue'],
  ['Enter', 'Open issue'],
  ['Esc', 'Close panel'],
  ['x', 'Select for bulk change'],
  ['c', 'Copy Claude Code prompt'],
  ['o', 'Open in Jira'],
  ['n', 'New issue'],
  ['/', 'Focus search'],
  ['?', 'This help'],
]

export default function App() {
  const [filter, setFilter] = useState<FilterState>(() => filterFromUrl() ?? defaultFilter)
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [groupBy, setGroupBy] = useState<GroupBy>('none')
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [template, setTemplate] = useState(loadTemplate)
  const [cardColors, setCardColors] = useState(loadCardColors)
  const [colorsOpen, setColorsOpen] = useState(false)
  const changeCardColors = (rules: CardColor[]) => { setCardColors(rules); saveCardColors(rules) }
  const [creating, setCreating] = useState(false)
  const [help, setHelp] = useState(false)
  // Board quick filters live here so they survive switching to List or Reports and back; the assignee is
  // also kept in the browser so it survives a reload.
  const [boardQuick, setBoardQuickState] = useState<BoardQuick>(() => {
    try { return { labels: [], assignees: parseBoardAssignees(localStorage.getItem('jira-front.boardAssignee')) } } catch { return { labels: [] } }
  })
  const setBoardQuick = (q: BoardQuick) => {
    setBoardQuickState(q)
    try { if (q.assignees) localStorage.setItem('jira-front.boardAssignee', JSON.stringify(q.assignees)) } catch { /* storage blocked */ }
  }
  type View = 'list' | 'board' | 'timeline' | 'planning' | 'reports'
  const [view, setView] = useState<View>(() => { const v = localStorage.getItem('jira-front.view'); return v === 'board' || v === 'timeline' || v === 'planning' || v === 'reports' ? v : 'list' })
  const switchView = (v: View) => { setView(v); localStorage.setItem('jira-front.view', v) }
  const [views, setViews] = useState<SavedView[]>(loadViews)
  // Claude Code terminal tabs, one per ticket; the open tabs and the dock's side, size and whether it
  // is minimized survive reloads. Height (bottom) and width (sides) are kept apart.
  const [terms, setTerms] = useState<string[]>(() => JSON.parse(localStorage.getItem('jira-front.terminals') ?? '[]'))
  const [activeTerm, setActiveTerm] = useState<string | null>(() => terms[0] ?? null)
  const [dockSide, setDockSide] = useState<DockSide>(() => { const v = localStorage.getItem('jira-front.dockSide'); return v === 'left' || v === 'right' ? v : 'bottom' })
  const sizeKey = dockSide === 'bottom' ? 'jira-front.dockHeight' : 'jira-front.dockWidth'
  const [dockSize, setDockSize] = useState(() => Number(localStorage.getItem(sizeKey)) || (dockSide === 'bottom' ? 320 : 560))
  const chooseDockSide = (side: DockSide) => {
    setDockSide(side)
    localStorage.setItem('jira-front.dockSide', side)
    const key = side === 'bottom' ? 'jira-front.dockHeight' : 'jira-front.dockWidth'
    setDockSize(Number(localStorage.getItem(key)) || (side === 'bottom' ? 320 : 560))
  }
  const [dockMin, setDockMin] = useState(() => localStorage.getItem('jira-front.dockMin') === '1')
  const saveTerms = (next: string[]) => { setTerms(next); localStorage.setItem('jira-front.terminals', JSON.stringify(next)) }
  const openTerminal = (key: string) => { if (!terms.includes(key)) saveTerms([...terms, key]); setActiveTerm(key); setDockMin(false); localStorage.setItem('jira-front.dockMin', '0') }
  const closeTerminal = (key: string) => { const next = terms.filter((k) => k !== key); saveTerms(next); if (activeTerm === key) setActiveTerm(next.at(-1) ?? null) }
  const textRef = useRef<HTMLInputElement>(null)
  const queryClient = useQueryClient()

  useEffect(() => filterToUrl(filter), [filter])

  const meta = useQuery({ queryKey: ['meta'], queryFn: () => fetchMeta(), staleTime: 10 * 60_000 })
  const sprintField = meta.data ? sprintFieldId(meta.data) : undefined
  const site = meta.data ? new URL(meta.data.myself.self).origin : ''
  const promptFor = (key: string, summary: string) => renderPrompt(template, { key, summary, url: `${site}/browse/${key}` })
  const editTemplate = () => {
    const next = prompt('Prompt template. Placeholders: {key} {summary} {url}', template)
    if (next !== null) { saveTemplate(next); setTemplate(next.trim() ? next : loadTemplate()) }
  }

  const variants = useMemo(() => labelVariants(meta.data?.labels ?? []), [meta.data])
  const { jql, bounded } = toJql(filter, variants, meta.data ? accountField(meta.data)?.name : undefined)
  const results = useInfiniteQuery({
    queryKey: ['search', jql, sprintField],
    queryFn: ({ pageParam }) => search(jql, sprintField, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => (last.isLast ? undefined : last.nextPageToken),
    enabled: !!meta.data,
  })
  const count = useQuery({ queryKey: ['count', jql], queryFn: () => approximateCount(countJql(jql)), enabled: !!meta.data })

  const issues = useMemo(() => results.data?.pages.flatMap((p) => p.issues) ?? [], [results.data])
  const parentKeys = useMemo(() => [...new Set(issues.map((i) => i.fields.parent?.key).filter((k): k is string => !!k))].sort(), [issues])
  const epicOrder = useQuery({
    queryKey: ['rankOrder', parentKeys],
    queryFn: () => fetchRankOrder(parentKeys),
    enabled: groupBy === 'epic' && parentKeys.length > 0,
  })
  // Child counts for the epics in the list (Jira doesn't include an epic's children in search results).
  const epicKeys = useMemo(() => issues.filter((i) => i.fields.issuetype.hierarchyLevel === 1).map((i) => i.key).sort(), [issues])
  const childCounts = useQuery({ queryKey: ['childCounts', epicKeys], queryFn: async () => countChildren(await fetchChildren(epicKeys)), enabled: epicKeys.length > 0, staleTime: 30_000 })
  const groups = useMemo(() => groupIssues(issues, groupBy, sprintField, epicOrder.data), [issues, groupBy, sprintField, epicOrder.data])
  const canRank = /ORDER BY\s+Rank\s+ASC$/i.test(jql)
  const rank = useMutation({
    mutationFn: ({ keys, plan }: { keys: string[]; plan: RankPlan }) => rankIssues(keys, plan),
    onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: ['search'] }), queryClient.invalidateQueries({ queryKey: ['rankOrder'] })]),
  })
  // Parents whose nested children are hidden. j/k walk only the rows on screen; select-all takes every loaded row.
  const [collapsedParents, setCollapsedParents] = useState<Set<string>>(new Set())
  const toggleParent = (key: string) =>
    setCollapsedParents((prev) => { const next = new Set(prev); next.has(key) ? next.delete(key) : next.add(key); return next })
  const ordered = useMemo(() => groups.flatMap((g) => visibleIssues(g, collapsedParents).map((i) => i.key)), [groups, collapsedParents])
  const allKeys = useMemo(() => groups.flatMap((g) => g.issues.map((i) => i.key)), [groups])
  const checkedIssues = useMemo(() => issues.filter((i) => checked.has(i.key)), [issues, checked])
  const toggleChecked = (key: string) =>
    setChecked((prev) => { const next = new Set(prev); next.has(key) ? next.delete(key) : next.add(key); return next })
  const toggleAll = () => setChecked((prev) => (allKeys.every((k) => prev.has(k)) ? new Set() : new Set(allKeys)))

  // Epic filter options: open epics in the selected projects, else in the projects of the loaded issues.
  const epicProjects = useMemo(
    () => (filter.projects.length ? [...filter.projects].sort() : [...new Set(issues.map((i) => i.fields.project.key))].sort()),
    [filter.projects, issues],
  )
  const epics = useQuery({ queryKey: ['epics', epicProjects], queryFn: () => fetchEpics(epicProjects), enabled: epicProjects.length > 0, staleTime: 5 * 60_000 })

  // Board id for the named-sprint list: taken from the first sprint seen in results and remembered, so the
  // list stays available when the current results have no sprints (e.g. the "No sprint" filter).
  const [boardId, setBoardId] = useState<number | undefined>(() => Number(localStorage.getItem('jira-front.boardId')) || undefined)
  useEffect(() => {
    const seen = issues.map((i) => currentSprint(i, sprintField)?.boardId).find(Boolean)
    if (seen && seen !== boardId) { setBoardId(seen); localStorage.setItem('jira-front.boardId', String(seen)) }
  }, [issues, sprintField, boardId])
  const sprints = useQuery({ queryKey: ['sprints', boardId], queryFn: () => fetchSprints(boardId!), enabled: !!boardId, staleTime: 10 * 60_000 })
  // The board picked in the Board and Reports views is the user's choice, kept apart from the list's
  // automatic one above, which would otherwise switch it back to whatever board the listed sprints belong to.
  const [viewBoardId, setViewBoardId] = useState<number | undefined>(() => Number(localStorage.getItem('jira-front.viewBoardId') ?? localStorage.getItem('jira-front.boardId')) || undefined)
  const chooseBoard = (id: number) => { setViewBoardId(id); localStorage.setItem('jira-front.viewBoardId', String(id)) }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (t.closest('.xterm')) return // keys typed in a terminal, Escape included, belong to it
      const typing = t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA'
      if (e.key === 'Escape') {
        if (typing) t.blur()
        else if (help) setHelp(false)
        else if (colorsOpen) setColorsOpen(false)
        else if (creating) setCreating(false)
        else setSelectedKey(null)
        return
      }
      if (typing || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === '?') { setHelp((h) => !h); return }
      if (e.key === '/') { e.preventDefault(); textRef.current?.focus(); return }
      if (e.key === 'n') { setCreating(true); return }
      if (e.key === 'o' && selectedKey) { window.open(`${site}/browse/${selectedKey}`, '_blank'); return }
      if (e.key === 'x' && selectedKey) { toggleChecked(selectedKey); return }
      if (e.key === 'c' && selectedKey) {
        const summary = issues.find((i) => i.key === selectedKey)?.fields.summary ?? ''
        copyText(promptFor(selectedKey, summary))
        return
      }
      if ((e.key === 'j' || e.key === 'k') && view === 'list') {
        const idx = selectedKey ? ordered.indexOf(selectedKey) : -1
        const next = ordered[Math.min(ordered.length - 1, Math.max(0, idx + (e.key === 'j' ? 1 : -1)))]
        if (next) {
          setSelectedKey(next)
          document.querySelector(`tr[data-key="${next}"]`)?.scrollIntoView({ block: 'nearest' })
        }
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [ordered, selectedKey, site, issues, template, creating, view, help, colorsOpen])

  const updateViews = (next: SavedView[]) => { saveViews(next); setViews(next) }

  if (meta.isLoading) return <main className="center muted">Loading Jira metadata…</main>
  if (meta.error || !meta.data) return <main className="center error">Cannot reach backend: {String(meta.error)}</main>

  return (
    <div className={`shell dock-${dockSide}`}>
    <div className={['app', (selectedKey || creating) && 'with-panel', view !== 'list' && 'nofilters'].filter(Boolean).join(' ')}>
      <header className="topbar">
        <span className="brand"><span className="logo">J</span>Jira Front</span>
        <nav className="tabs">
          {(['list', 'board', 'timeline', 'planning', 'reports'] as View[]).map((v) => (
            <button key={v} type="button" className={view === v ? 'on' : ''} onClick={() => switchView(v)}>{v[0].toUpperCase() + v.slice(1)}</button>
          ))}
        </nav>
        <span className="grow" />
        <button type="button" className="primary" onClick={() => setCreating(true)} title="New issue (n)">+ New issue</button>
        <div className="help">
          <button type="button" className={help ? 'icon on' : 'icon'} title="Keyboard shortcuts (?)" onClick={() => setHelp(!help)}>?</button>
          {help && (
            <div className="help-pop">
              <h4>Keyboard</h4>
              <table>
                <tbody>
                  {SHORTCUTS.map(([k, what]) => <tr key={k}><td><kbd>{k}</kbd></td><td>{what}</td></tr>)}
                </tbody>
              </table>
              <p className="muted small">Drag a row or card into a terminal to paste the Claude Code prompt.</p>
              <button type="button" className="link" onClick={() => { setHelp(false); editTemplate() }}>Edit prompt template…</button>
              <button type="button" className="link" onClick={() => { setHelp(false); setColorsOpen(true) }}>Board card colors…</button>
            </div>
          )}
          {colorsOpen && <CardColors rules={cardColors} onChange={changeCardColors} onClose={() => setColorsOpen(false)} labels={meta.data.labels} />}
        </div>
      </header>
      {view === 'timeline' ? (
        <main className="flush">
          <Timeline meta={meta.data} sprintField={sprintField} boardId={viewBoardId} onBoardChange={chooseBoard} selectedKey={selectedKey} onSelect={setSelectedKey} />
        </main>
      ) : view === 'planning' ? (
        <main>
          <Planning boardId={viewBoardId} onBoardChange={chooseBoard} selectedKey={selectedKey} onSelect={setSelectedKey} />
        </main>
      ) : view === 'reports' ? (
        <main>
          <Reports sprintField={sprintField} boardId={viewBoardId} onBoardChange={chooseBoard} />
        </main>
      ) : view === 'board' ? (
        <main>
          <Board
            meta={meta.data}
            sprintField={sprintField}
            boardId={viewBoardId}
            onBoardChange={chooseBoard}
            selectedKey={selectedKey}
            onSelect={setSelectedKey}
            promptFor={promptFor}
            quick={boardQuick}
            cardColors={cardColors}
            onQuickChange={setBoardQuick}
          />
        </main>
      ) : (
      <>
      <FilterBar
        filter={filter}
        onChange={setFilter}
        meta={meta.data}
        jql={jql}
        bounded={bounded}
        sprints={(sprints.data?.values ?? []) as Sprint[]}
        epics={epics.data?.issues ?? []}
        issues={issues}
        views={views}
        onSaveView={(name) => updateViews([...views.filter((v) => v.name !== name), { name, filter }])}
        onDeleteView={(name) => updateViews(views.filter((v) => v.name !== name))}
        textRef={textRef}
      />
      <main>
        {/* Toolbar and bulk bar stay pinned at the top while the list scrolls. */}
        <div className="listhead">
        <div className="toolbar">
          <span className="count">
            {results.isFetching && !results.isFetchingNextPage ? 'Searching…' : <><strong>{issues.length}</strong> loaded</>}
            {count.data && <> of ~{count.data.count}</>}
          </span>
          <select value={groupBy} className={groupBy !== 'none' ? 'active' : ''} onChange={(e) => setGroupBy(e.target.value as GroupBy)}>
            {(Object.keys(GROUP_LABELS) as GroupBy[]).map((g) => <option key={g} value={g}>{g === 'none' ? 'Group: none' : `Group: ${GROUP_LABELS[g]}`}</option>)}
          </select>
          <SortControl filter={filter} onChange={setFilter} />
          {canRank ? (
            <span className="muted small">{rank.isPending ? 'Saving order…' : 'Drag rows to re-rank'}</span>
          ) : (
            <button type="button" className="link small" onClick={() => setFilter({ ...filter, raw: null, orderBy: { field: 'Rank', dir: 'ASC' } })}>
              Sort by rank to reorder
            </button>
          )}
        </div>
        {checkedIssues.length > 0 && <BulkBar issues={checkedIssues} meta={meta.data} site={site} onClear={() => setChecked(new Set())} onDeselect={(keys) => setChecked((prev) => new Set([...prev].filter((k) => !keys.includes(k))))} />}
        </div>
        {results.error && <p className="error">{String(results.error)}</p>}
        {rank.error && <p className="error">Re-rank failed: {String(rank.error)}</p>}
        <ResultList
          groups={groups}
          selectedKey={selectedKey}
          onSelect={setSelectedKey}
          sprintField={sprintField}
          site={site}
          canRank={canRank}
          onRank={(keys, plan) => rank.mutate({ keys, plan })}
          promptFor={promptFor}
          selected={checked}
          onToggle={toggleChecked}
          onToggleAll={toggleAll}
          collapsedParents={collapsedParents}
          childCounts={childCounts.data}
          onToggleParent={toggleParent}
        />
        {results.hasNextPage && (
          <button type="button" className="more" disabled={results.isFetchingNextPage} onClick={() => results.fetchNextPage()}>
            {results.isFetchingNextPage ? 'Loading…' : 'Load more'}
          </button>
        )}
        {!results.isFetching && issues.length === 0 && !results.error && <p className="center muted">No issues match.</p>}
      </main>
      </>
      )}
      {creating ? (
        <CreateIssue
          meta={meta.data}
          sprints={(sprints.data?.values ?? []) as Sprint[]}
          defaultProject={filter.projects[0] ?? issues[0]?.fields.project.key ?? meta.data.projects[0]?.key ?? ''}
          onCreated={(key) => { setCreating(false); setSelectedKey(key) }}
          onCancel={() => setCreating(false)}
        />
      ) : selectedKey && (
        <IssuePanel issueKey={selectedKey} onClose={() => setSelectedKey(null)} sprintField={sprintField} site={site} meta={meta.data} allSprints={(sprints.data?.values ?? []) as Sprint[]} promptFor={promptFor} onOpen={setSelectedKey} openTerminal={openTerminal} />
      )}
    </div>
    {terms.length > 0 && (
      <Suspense>
      <TerminalDock
        keys={terms}
        active={activeTerm}
        side={dockSide}
        size={dockSize}
        minimized={dockMin}
        onActivate={setActiveTerm}
        onClose={closeTerminal}
        onSide={chooseDockSide}
        onSize={(px) => { setDockSize(px); localStorage.setItem(sizeKey, String(px)) }}
        onMinimize={(m) => { setDockMin(m); localStorage.setItem('jira-front.dockMin', m ? '1' : '0') }}
      />
      </Suspense>
    )}
    </div>
  )
}
