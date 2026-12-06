import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AssistantTaskStore } from './store'

test('the workspace panel pages by task identity and keeps ended watches across project switches', () => {
  const root = mkdtempSync(join(tmpdir(), 'phaneris-panel-query-'))
  const store = new AssistantTaskStore({ id: 'test', rootPath: root })
  try {
    const task = (key: string) => store.create({ requestId: key, goalTitle: 'Research', title: key, acceptance: ['Review the result'] }).task.id
    const older = task('older'), middle = task('middle'), newest = task('newest')
    const first = store.list({ limit: 2 })
    expect(first.items.map(row => row.task.id)).toEqual([newest, middle])
    expect(first.nextBeforeTaskId).toBe(middle)
    task('inserted after first page')
    const rest = store.list({ limit: 2, beforeTaskId: first.nextBeforeTaskId })
    expect(rest.items.map(row => row.task.id)).toEqual([older])
    expect(rest.nextBeforeTaskId).toBeUndefined()

    const expiresAt = Date.now() + 60_000
    const watch = (project: string, id: string, expires?: number) => store.acceptCommission(id, project, { action: 'intake', goal: id,
      items: [{ kind: 'watch', purpose: id, authorizationQuote: 'Watch for the report', materials: [{ kind: 'project_artifacts', count: 1 }], expiresAt: expires }] })[0]!
    const ended = watch('project-a', 'expired watch', expiresAt)
    watch('project-b', 'second project')
    watch('project-a', 'live watch')
    expect(store.endWatch(ended.inputId, ended.position, 'expired')).toBe(true)
    expect(store.panelWatches()).toEqual([
      expect.objectContaining({ purpose: 'live watch', state: 'active', expiresAt: null }),
      expect.objectContaining({ purpose: 'second project', state: 'active' }),
      { inputId: ended.inputId, position: ended.position, goalId: ended.goalId, purpose: 'expired watch', state: 'expired', expiresAt },
    ])
  } finally {
    store.close()
    rmSync(root, { recursive: true, force: true })
  }
})
