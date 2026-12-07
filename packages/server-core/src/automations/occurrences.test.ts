import { afterEach, beforeEach, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { AutomationMatcher, ScheduledEffect } from '@phaneris/shared/automations'
import { AutomationOccurrences, readOccurrenceReceipt } from './occurrences'

const due = Date.parse('2026-11-19T08:40:00Z')
const minute = 60000
const rule: AutomationMatcher = {
  id:'abc123', cron:'40 8 * * *', timezone:'UTC', missedRuns:{mode:'catch_up',windowMinutes:20},
  actions:[
    {type:'message',platform:'wecom',accountId:'isolated-account',bindingId:'binding',channelId:'isolated-group',text:'Independent sample.'},
    {type:'message',platform:'wecom',accountId:'isolated-account',bindingId:'binding',channelId:'isolated-group',file:{artifactId:'file',revision:'a'.repeat(64),filename:'sample.txt'}},
  ],
}
let root: string, ledger: AutomationOccurrences
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(),'phaneris-occur-'))
  ledger = new AutomationOccurrences(root,'workspace')
})
afterEach(async () => { await ledger.drain(); ledger.close(); rmSync(root,{force:true,recursive:true}) })

test('wake-up and two requests from separate owners share one period; independent runs use the trusted input', async () => {
  ledger.synchronize([rule],due-minute)
  const second = new AutomationOccurrences(root,'workspace')
  const received = new Map<string,number>()
  const effect: ScheduledEffect = async (_rule,_due,_index,id,reconcile) => {
    if (!reconcile) received.set(id,(received.get(id) ?? 0)+1)
    await Promise.resolve()
    return {type:'message',success:received.has(id),outcome:received.has(id) ? 'platform_accepted' : 'unknown',platformReceipt:id}
  }
  try {
    await Promise.all([ledger.tick([rule],due+minute,effect),ledger.run(rule,due,effect,due+minute),second.run(rule,due,effect,due+minute)])
    expect([...received.values()]).toEqual([1,1])
    expect(ledger.inspect(rule.id!)).toHaveLength(1)
    const [slot] = ledger.inspect(rule.id!)
    expect(slot!.state).toBe('settled')
    expect(slot!.actions[0]!.target.channelId).toBe('isolated-group')
    expect(slot!.actions[1]!.content_revision).toBe('a'.repeat(64))
    await Promise.all([ledger.runAdditional(rule,'input-A',effect,due+minute),ledger.runAdditional(rule,'input-A',effect,due+minute)])
    await ledger.runAdditional(rule,'input-B',effect,due+minute)
    expect([...received.values()]).toEqual([1,1,1,1,1,1])
    expect(readOccurrenceReceipt(root,rule.id!,'unrelated',due)).toHaveLength(2)
    expect(readOccurrenceReceipt(root,rule.id!,'input-A')?.[0]?.deliveryId).not.toBe(readOccurrenceReceipt(root,rule.id!,'input-B')?.[0]?.deliveryId)
    expect(readOccurrenceReceipt(root,rule.id!,'unrelated')).toBeUndefined()
  } finally { second.close() }
})

test.each([true,false])('restart after receipt loss; exact lookup available=%s',async canLookup => {
  const delivered = [0,0], accepted = new Map<string,string>()
  let available = false
  const effect: ScheduledEffect = async (_rule,_due,index,id,reconcile) => {
    if (reconcile) return canLookup && accepted.has(id) ? {type:'message',outcome:'platform_accepted',success:true,platformReceipt:accepted.get(id)} : {type:'message',outcome:'unknown'}
    if (index===1 && !available) return {type:'message',outcome:'not_dispatched'}
    delivered[index]!++
    accepted.set(id,'ack-'+index)
    if (index===0) throw new Error('Receiver committed before disconnect')
    return {type:'message',outcome:'platform_accepted',success:true,platformReceipt:accepted.get(id)}
  }
  ledger.synchronize([rule],due-minute)
  await ledger.tick([rule],due,effect)
  expect(delivered).toEqual([1,0])
  ledger.close()
  ledger = new AutomationOccurrences(root,'workspace')
  available = true
  await ledger.tick([rule],due+minute,effect)
  await ledger.run(rule,due,effect,due+2*minute)
  expect(delivered).toEqual([1,1])
  expect(ledger.inspect(rule.id!)[0]?.state).toBe(canLookup ? 'settled' : 'uncertain')
  expect(ledger.inspect(rule.id!)[0]?.actions[1]?.state).toBe('done')
})

test('scheduled and manual launches retain their original trigger across a clock retry', async () => {
  const promptRule: AutomationMatcher = { ...rule, actions: [{ type: 'prompt', prompt: 'Check' }],
    missedRuns: { mode: 'ask', windowMinutes: 10 } }
  const seen: Array<string | undefined> = []
  let ready = true
  const effect: ScheduledEffect = async (_rule, _due, _index, _id, _reconcile, trigger) => {
    seen.push(trigger)
    return ready ? { type: 'prompt', success: true } : { type: 'prompt', outcome: 'not_dispatched' }
  }
  ledger.synchronize([promptRule], due - minute)
  await ledger.tick([promptRule], due, effect)
  const nextDue = due + 24 * 60 * minute
  await ledger.tick([promptRule], nextDue + minute, effect)
  ready = false
  await ledger.run(promptRule, nextDue, effect, nextDue + minute)
  ledger.close()
  ledger = new AutomationOccurrences(root, 'workspace')
  ready = true
  await ledger.tick([promptRule], nextDue + 2 * minute, effect)
  await ledger.runAdditional(promptRule, 'extra', effect, nextDue + 3 * minute)
  expect(seen).toEqual(['scheduled', 'manual', 'manual', 'manual'])
})

test('ask, skip, configuration revision, pause and initial adoption respect effective intervals',async () => {
  let count=0
  const effect: ScheduledEffect = async () => { count++; return {type:'message',success:true} }
  const ask: AutomationMatcher = {...rule,missedRuns:{mode:'ask',windowMinutes:10}}
  ledger.synchronize([ask],due-minute)
  await ledger.tick([ask],due+minute,effect)
  expect(ledger.inspect(rule.id!)[0]?.state).toBe('awaiting')
  expect(count).toBe(0)
  await ledger.run(ask,due,effect,due+minute)
  expect(count).toBe(2)
  const next = due+24*60*minute
  ledger.synchronize([{...ask,enabled:false}],next-minute)
  ledger.synchronize([ask],next+minute)
  await expect(ledger.run(ask,next,effect,next+minute)).rejects.toThrow()
  const skip = {...rule,id:'skip01',missedRuns:{mode:'skip' as const}}
  ledger.synchronize([skip],next-minute)
  await ledger.tick([skip],next+minute,effect)
  expect(ledger.inspect(skip.id)).toHaveLength(0)
  const other = {...ask,id:'new001',timezone:'Asia/Shanghai'}
  ledger.synchronize([other],next+minute)
  await expect(ledger.run(other,next,effect,next+minute)).rejects.toThrow()
  const stale = {...other,actions:[{type:'prompt' as const,prompt:'updated'}]}
  await expect(ledger.runAdditional(stale,'different',effect,next+minute)).rejects.toThrow()
  expect(count).toBe(2)
})
