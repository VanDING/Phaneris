import { describe, expect, it } from 'bun:test'
import { commitBatchSessionChanges, summarizeSelectedSessions, toggleBatchLabel } from '../session-batch-actions'

describe('batch chat commands', () => {
  const selected = [
    { id: 'first', workspaceId: 'ws', sessionStatus: 'todo', labels: ['keep', 'first'] },
    { id: 'second', workspaceId: 'ws', labels: ['keep', 'second'] },
  ]

  it('shows labels shared by the selection and applies a mixed label only where it is absent', () => {
    expect(summarizeSelectedSessions(selected)).toMatchObject({
      activeStatusId: 'todo', appliedLabelIds: new Set(['keep']),
    })
    expect(toggleBatchLabel(selected, 'first', false)).toEqual([{ id: 'second', labels: ['keep', 'second', 'first'] }])
    expect(toggleBatchLabel(selected, 'keep', true)).toEqual([
      { id: 'first', labels: ['first'] }, { id: 'second', labels: ['second'] },
    ])
  })

  it('distinguishes rejected and unsuccessful writes from committed actions', async () => {
    const results = await commitBatchSessionChanges(
      [{ id: 'first' }, { id: 'second' }, { id: 'third' }, { id: 'fourth' }, { id: 'fifth' }],
      async ({ id }) => {
        if (id === 'second') return false
        if (id === 'third') throw new Error('write failed')
        return true
      },
    )
    expect(results).toEqual({ succeeded: ['first', 'fourth', 'fifth'], failed: ['second', 'third'] })
  })
})
