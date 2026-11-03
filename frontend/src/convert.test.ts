import { expect, it } from 'vitest'
import type { Issue, IssueTypeWithStatus } from './api'
import { planConvert, sprintMoves } from './convert'

const st = (id: string, name: string, cat: 'new' | 'indeterminate' | 'done') => ({ id, name, statusCategory: { key: cat, name: cat, colorName: '' } })
const issue = (key: string, subtask: boolean, status: ReturnType<typeof st>, project = 'QBD') =>
  ({ key, fields: { project: { key: project }, issuetype: { id: subtask ? '5' : '3', name: subtask ? 'Subtask' : 'Task', subtask }, status } }) as unknown as Issue
const task: IssueTypeWithStatus = { id: '3', name: 'Task', subtask: false, statuses: [st('1', 'To Do', 'new'), st('2', 'In Progress', 'indeterminate'), st('3', 'Done', 'done')] }

it('moves subtasks to the new type in their own project, mapping each status', () => {
  const plan = planConvert([
    issue('QBD-1', true, st('1', 'To Do', 'new')),
    issue('QBD-2', true, st('9', 'in progress', 'indeterminate')), // same name, other id
    issue('QBD-3', true, st('8', 'Reviewing', 'indeterminate')), // only the category matches
  ], 'QBD', task, false)
  expect(plan.skipped).toEqual([])
  expect(plan.payloads).toEqual([{
    sendBulkNotification: false,
    targetToSourcesMapping: {
      'QBD,3': {
        issueIdsOrKeys: ['QBD-1', 'QBD-2', 'QBD-3'],
        inferClassificationDefaults: true, inferFieldDefaults: true, inferStatusDefaults: false, inferSubtaskTypeDefault: false,
        targetStatus: [{ statuses: { 1: ['1'], 2: ['9', '8'] } }],
      },
    },
  }])
})

it("puts each subtask under its story's epic, one request per epic", () => {
  const todo = st('1', 'To Do', 'new')
  const plan = planConvert([issue('QBD-1', true, todo), issue('QBD-2', true, todo), issue('QBD-3', true, todo)], 'QBD', task, false, { 'QBD-1': '100', 'QBD-2': '200' })
  expect(plan.payloads.map((p) => Object.entries(p.targetToSourcesMapping).map(([k, m]) => [k, m.issueIdsOrKeys]))).toEqual([
    [['QBD,3,100', ['QBD-1']]], [['QBD,3,200', ['QBD-2']]], [['QBD,3', ['QBD-3']]],
  ])
})

it('skips standard issues, other projects and statuses with no counterpart', () => {
  const plan = planConvert([
    issue('QBD-1', false, st('1', 'To Do', 'new')),
    issue('ABC-1', true, st('1', 'To Do', 'new'), 'ABC'),
    issue('QBD-2', true, st('7', 'Parked', 'done')),
  ], 'QBD', { ...task, statuses: task.statuses.slice(0, 2) }, true)
  expect(plan.payloads).toEqual([])
  expect(plan.skipped.map((s) => s.key)).toEqual(['QBD-1', 'ABC-1', 'QBD-2'])
})

it("puts open subtasks in their story's active or future sprint", () => {
  const sub = (key: string, parent: string, cat: 'new' | 'done' = 'new') =>
    ({ ...issue(key, true, st('1', cat, cat)), fields: { ...issue(key, true, st('1', cat, cat)).fields, parent: { key: parent } } }) as unknown as Issue
  const story = (key: string, sprints: { id: number; state: string }[] | null) => ({ key, fields: { sprint: sprints } }) as unknown as Issue
  const stories = [
    story('S-1', [{ id: 1, state: 'closed' }, { id: 2, state: 'active' }]),
    story('S-2', [{ id: 3, state: 'future' }]),
    story('S-3', [{ id: 4, state: 'closed' }]),
    story('S-4', null),
  ]
  const inSprint = { ...sub('G', 'S-1'), fields: { ...sub('G', 'S-1').fields, sprint: [{ id: 2, state: 'active' }] } } as unknown as Issue
  expect(sprintMoves([sub('A', 'S-1'), sub('B', 'S-1', 'done'), sub('C', 'S-2'), sub('D', 'S-3'), sub('E', 'S-4'), sub('F', 'S-1'), inSprint], stories, 'sprint'))
    .toEqual({ 2: ['A', 'F'], 3: ['C'] })
})
