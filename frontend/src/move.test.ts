import { describe, expect, it } from 'vitest'
import type { Issue } from './api'
import { defaultMap, planMove, runMove, strandedChildren, subtasksWithoutParent, ticketsWithoutParent } from './move'

const st = (id: string, name: string) => ({ id, name, statusCategory: { key: 'new' as const, name: 'To Do', colorName: 'x' } })
type Opt = { type?: [string, string]; status?: [string, string]; parent?: [string, string]; subtasks?: [string, string][]; project?: string }
const issue = (key: string, id: string, o: Opt = {}) => ({
  id, key,
  fields: {
    project: { key: o.project ?? key.split('-')[0], name: '' },
    issuetype: { id: o.type?.[0] ?? 's', name: o.type?.[1] ?? 'Story', subtask: o.type?.[1] === 'Subtask' },
    status: st(...(o.status ?? ['todo', 'To Do'])),
    parent: o.parent && { id: o.parent[0], key: o.parent[1], fields: { summary: '', issuetype: { id: 'e', name: 'Epic' } } },
    subtasks: (o.subtasks ?? []).map(([sid, skey]) => ({ id: sid, key: skey, fields: { summary: '', status: st('ip', 'In Progress'), issuetype: { id: 'sub', name: 'Subtask' } } })),
    labels: [], summary: key,
  },
}) as unknown as Issue

describe('defaultMap', () => {
  it('matches by name ignoring case, leaves the rest unmapped', () => {
    expect(defaultMap([{ id: 'a', name: 'IN REVIEW' }, { id: 'b', name: 'To be groomed' }], [{ id: 'x', name: 'In Review' }, { id: 'y', name: 'To Do' }]))
      .toEqual({ a: 'x' })
  })
})

describe('planMove', () => {
  const base = { target: 'NEW', typeMap: { s: 'T-STORY', e: 'T-EPIC' }, statusMap: { todo: 'T-TODO', ip: 'T-IP' }, subtaskType: 'T-SUB', notify: false }
  const m = (keys: string[], statuses: Record<string, string[]>) =>
    ({ issueIdsOrKeys: keys, inferClassificationDefaults: true, inferFieldDefaults: true, inferStatusDefaults: false, inferSubtaskTypeDefault: false, targetStatus: [{ statuses }] })

  it('moves epics first, then children with the epic as parent; subtasks travel with their parent without naming it', () => {
    const epic = issue('OLD-1', '101', { type: ['e', 'Epic'] })
    const story = issue('OLD-2', '102', { parent: ['101', 'OLD-1'], subtasks: [['103', 'OLD-3']] })
    const sub = issue('OLD-3', '103', { type: ['sub', 'Subtask'], status: ['ip', 'In Progress'], parent: ['102', 'OLD-2'] })
    const plan = planMove({ ...base, issues: [story, sub, epic] })
    expect(plan.phases).toEqual([
      [{ sendBulkNotification: false, targetToSourcesMapping: { 'NEW,T-EPIC': m(['OLD-1'], { 'T-TODO': ['todo'] }) } }],
      [{ sendBulkNotification: false, targetToSourcesMapping: {
        'NEW,T-STORY,101': m(['OLD-2'], { 'T-TODO': ['todo'] }),
        // Jira wants every subtask of a moving parent in the same request, and refuses a parent that isn't
        // in the target yet, so the subtask key names none and they keep the one they have
        'NEW,T-SUB': m(['OLD-3'], { 'T-IP': ['ip'] }),
      } }],
    ])
    expect(plan.skipped).toEqual([{ key: 'OLD-3', reason: 'moves with its parent' }])
    expect(plan.droppedParent).toEqual([])
    expect(plan.moving).toBe(3) // epic, story and the story's subtask
  })

  it('drops a parent that stays behind, keeps one already in the target project, skips orphan subtasks and issues already moved', () => {
    const keeps = issue('OLD-5', '105', { parent: ['900', 'NEW-9'] })
    const loses = issue('OLD-6', '106', { parent: ['901', 'OLD-99'] })
    const orphanSub = issue('OLD-7', '107', { type: ['sub', 'Subtask'], parent: ['902', 'OLD-98'] })
    const done = issue('NEW-1', '108')
    const plan = planMove({ ...base, issues: [keeps, loses, orphanSub, done] })
    // Jira takes one target (project, type, parent) per request, so each mapping is its own request.
    expect(plan.phases[0].map((p) => Object.keys(p.targetToSourcesMapping))).toEqual([['NEW,T-STORY,900'], ['NEW,T-STORY']])
    expect(plan.droppedParent).toEqual(['OLD-6'])
    expect(plan.skipped).toEqual([{ key: 'OLD-7', reason: 'subtask: select its parent to move it' }, { key: 'NEW-1', reason: 'already in NEW' }])
  })

  it('splits large moves into requests of at most `limit` issues, counting subtasks', () => {
    const many = Array.from({ length: 5 }, (_, i) => issue(`OLD-${i + 10}`, `${i + 10}`, { subtasks: [[`s${i}`, `OLD-S${i}`]] }))
    const plan = planMove({ ...base, issues: many, limit: 4 })
    expect(plan.phases[0].map((p) => p.targetToSourcesMapping['NEW,T-STORY'].issueIdsOrKeys)).toEqual([['OLD-10', 'OLD-11'], ['OLD-12', 'OLD-13'], ['OLD-14']])
    expect(plan.phases[0].map((p) => p.targetToSourcesMapping['NEW,T-SUB'].issueIdsOrKeys)).toEqual([['OLD-S0', 'OLD-S1'], ['OLD-S2', 'OLD-S3'], ['OLD-S4']])
    expect(plan.phases).toHaveLength(1)
    expect(plan.moving).toBe(10)
  })

  it('moves a selected subtask on its own when its parent is already in the target project', () => {
    const left = issue('OLD-8', '108', { type: ['sub', 'Subtask'], parent: ['950', 'NEW-50'] })
    const plan = planMove({ ...base, issues: [left] })
    expect(plan.phases).toEqual([[{ sendBulkNotification: false, targetToSourcesMapping: { 'NEW,T-SUB,950': m(['OLD-8'], { 'T-TODO': ['todo'] }) } }]])
    expect(plan.skipped).toEqual([])
  })

  it('reports source types or statuses that still need a target', () => {
    const plan = planMove({ ...base, typeMap: {}, statusMap: {}, issues: [issue('OLD-1', '1'), issue('OLD-2', '2', { parent: ['99', 'OLD-99'] })] })
    expect(plan.missing).toEqual({ types: ['s'], statuses: ['todo'] })
    expect(plan.phases).toEqual([])
    expect(plan.droppedParent).toEqual(['OLD-2']) // known before the mapping is complete
  })
})

describe('runMove', () => {
  const payload = (k: string) => ({ sendBulkNotification: false, targetToSourcesMapping: { [k]: {} as never } })
  it('waits for each task to complete before sending the next, and sums the results', async () => {
    const log: string[] = []
    const states: Record<string, string[]> = { t1: ['RUNNING', 'COMPLETE'], t2: ['COMPLETE'] }
    const r = await runMove([[payload('a')], [payload('b')]], {
      submit: async (p) => { const k = Object.keys(p.targetToSourcesMapping)[0]; log.push(`submit ${k}`); return { taskId: k === 'a' ? 't1' : 't2' } },
      poll: async (id) => { const s = states[id].shift()!; log.push(`${id} ${s}`); return { status: s, processedAccessibleIssues: s === 'COMPLETE' ? [1, 2] : [], failedAccessibleIssues: (id === 't2' ? { '9': ['nope'] } : {}) as Record<string, string[]> } },
      sleep: async () => {},
    }, () => {})
    expect(log).toEqual(['submit a', 't1 RUNNING', 't1 COMPLETE', 'submit b', 't2 COMPLETE'])
    expect(r).toEqual({ moved: 4, failed: [{ id: '9', errors: ['nope'] }], errors: [] })
  })
  it('stops when Jira rejects a request', async () => {
    let submits = 0
    const r = await runMove([[payload('a')], [payload('b')]], { submit: async () => { submits++; throw new Error('400 bad mapping') }, poll: async () => ({ status: 'COMPLETE' }), sleep: async () => {} }, () => {})
    expect(submits).toBe(1)
    expect(r.errors).toEqual(['400 bad mapping'])
  })
})

describe('strandedChildren', () => {
  it('finds unselected children of moving parents that would stay behind', () => {
    const epic = issue('OLD-1', '1', { type: ['e', 'Epic'] })
    const picked = issue('OLD-2', '2', { parent: ['1', 'OLD-1'] })
    const left = issue('OLD-3', '3', { parent: ['1', 'OLD-1'] })
    const moved = issue('NEW-4', '4', { parent: ['1', 'OLD-1'] })
    const sub = issue('OLD-5', '5', { type: ['sub', 'Subtask'], parent: ['1', 'OLD-1'] })
    expect(strandedChildren([epic, picked], [picked, left, moved, sub], 'NEW').map((i) => i.key)).toEqual(['OLD-3'])
  })
})

describe('subtasksWithoutParent', () => {
  it('lists selected subtasks whose parent is neither selected nor already in the target', () => {
    const story = issue('OLD-1', '1')
    const withParent = issue('OLD-2', '2', { type: ['sub', 'Subtask'], parent: ['1', 'OLD-1'] })
    const orphan = issue('OLD-3', '3', { type: ['sub', 'Subtask'], parent: ['9', 'OLD-9'] })
    const orphan2 = issue('OLD-4', '4', { type: ['sub', 'Subtask'], parent: ['9', 'OLD-9'] })
    const parentMoved = issue('OLD-5', '5', { type: ['sub', 'Subtask'], parent: ['8', 'NEW-8'] })
    const r = subtasksWithoutParent([story, withParent, orphan, orphan2, parentMoved], 'NEW')
    expect(r.map((i) => i.key)).toEqual(['OLD-3', 'OLD-4'])
  })
})

describe('ticketsWithoutParent', () => {
  it('lists selected standard tickets whose parent is neither selected nor already in the target', () => {
    const epic = issue('OLD-1', '1', { type: ['e', 'Epic'] })
    const inEpic = issue('OLD-2', '2', { parent: ['1', 'OLD-1'] })
    const lonely = issue('OLD-3', '3', { parent: ['9', 'OLD-9'] })
    const epicMoved = issue('OLD-4', '4', { parent: ['8', 'NEW-8'] })
    const sub = issue('OLD-5', '5', { type: ['sub', 'Subtask'], parent: ['7', 'OLD-7'] })
    expect(ticketsWithoutParent([epic, inEpic, lonely, epicMoved, sub], 'NEW').map((i) => i.key)).toEqual(['OLD-3'])
  })
})
