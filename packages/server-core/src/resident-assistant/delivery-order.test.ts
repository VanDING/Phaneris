import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openSqliteDatabase } from '../runtime/sqlite'
import { AssistantDelegation, type DelegationHost } from './delegation'

test('automatic result delivery orders by eligibility across retries, backlog, and restart', async () => {
  const root = mkdtempSync(join(tmpdir(), 'resident-inbox-order-'))
  const unexpected = async () => { throw new Error('No worker was dispatched in this inbox test') }
  const host: DelegationHost = {
    plan: unexpected, prepare: unexpected, snapshot: unexpected, start: unexpected, recover: unexpected,
    importLegacy: unexpected, rejectStaged: unexpected, cancel: unexpected, reportError(error) { throw error },
  }
  const workspace = { id:'archive', rootPath:root }
  let owner = new AssistantDelegation(workspace, host)
  try {
    await owner.ready
    const ledger = openSqliteDatabase(join(root,'assistant','delegations.db'))
    try {
      const now = Date.now()
      const event = (id: string, createdAt: number, retry?: { attempts:number; nextAt:number }) => {
        const body = { eventId:id, workspaceId:workspace.id, delegationId:id, kind:'result_ready', createdAt }
        ledger.prepare('INSERT INTO inbox_events(event_id,body) VALUES(?,?)').run(id,JSON.stringify(body))
        if (retry) {
          ledger.prepare("INSERT INTO inbox_consumption(event_id,phase) VALUES(?,'attention')").run(id)
          ledger.prepare('INSERT INTO inbox_retry VALUES(?,?,?)').run(id,retry.attempts,retry.nextAt)
        }
      }
      event('due-before-new', now - 9000, { attempts:1, nextAt:now - 5000 })
      for (let i = 0; i < 22; i++) event('later-retry-'+i, now - 8000, { attempts:1, nextAt:now - 1000 })
      event('new-drawing', now - 4000)
      event('tied-a', now - 3000)
      event('tied-b', now - 3000)
      event('newest', now)
      event('future', now - 6000, { attempts:1, nextAt:now + 60000 })
      event('exhausted', now - 6000, { attempts:3, nextAt:now - 4000 })
    } finally { ledger.close() }

    for (let start = 0; start < 2; start++) {
      const batch = owner.pendingEvents(true)
      expect(batch).toHaveLength(20)
      expect(batch.slice(0,5).map(item => item.eventId)).toEqual([
        'due-before-new', 'new-drawing', 'tied-a', 'tied-b', 'later-retry-0',
      ])
      expect(batch.some(item => ['future','exhausted'].includes(item.eventId))).toBe(false)
      expect(owner.pendingEvents().some(item => item.eventId === 'new-drawing')).toBe(false)
      expect(owner.deliveryEvents(['new-drawing']).map(item => item.eventId)).toEqual(['new-drawing'])
      if (start === 0) {
        await owner.close()
        owner = new AssistantDelegation(workspace, host)
        await owner.ready
      }
    }
  } finally {
    await owner.close()
    rmSync(root, { recursive:true, force:true })
  }
})
