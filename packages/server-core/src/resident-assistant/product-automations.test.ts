import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateAutomationsConfig, type MessageAction } from '@phaneris/shared/automations'
import { changeSchedule, inspectSchedules, runSavedAutomation } from './product-automations'
import { AutomationOccurrences } from '../automations/occurrences'

test('manual runs keep the scheduler revision, deduplicate an input and reject a changed revision', async () => {
  const root = mkdtempSync(join(tmpdir(), 'phaneris-assistant-schedule-'))
  mkdirSync(join(root, 'assistant'))
  const ledger = new AutomationOccurrences(root, 'workspace')
  try {
    const rule = { id: '1a4f0c', cron: '0 8 * * *', timezone: 'UTC',
      actions: [{ type: 'prompt' as const, prompt: 'Produce the summary' }] }
    const path = join(root, 'automations.json')
    const config = { automations: { SchedulerTick: [rule] } }
    writeFileSync(path, JSON.stringify(config))
    const now = Date.parse('2026-12-14T08:00:00Z')
    ledger.synchronize(validateAutomationsConfig(config).config!.automations.SchedulerTick!, now)
    let executions = 0
    const run = (id: string) => runSavedAutomation(root, 'session', id, rule.id, (event, matcher) => {
      expect(event).toBe('SchedulerTick')
      expect(matcher).not.toHaveProperty('configuredName')
      expect(matcher).not.toHaveProperty('event')
      return ledger.runAdditional(matcher, id, async () => {
        executions++
        return { type: 'prompt', sessionId: 'child' }
      }, now)
    })
    await run('one')
    await run('one')
    expect(executions).toBe(1)
    await run('two')
    expect(executions).toBe(2)
    rule.cron = '0 9 * * *'
    writeFileSync(path, JSON.stringify(config))
    await expect(run('three')).rejects.toThrow(/inactive/)
    expect(executions).toBe(2)
  } finally {
    await ledger.drain()
    ledger.close()
    rmSync(root, { recursive: true, force: true })
  }
})

test('replace a single existing send by target-bound actions with an original-revision precondition', async () => {
  const root=mkdtempSync(join(tmpdir(),'phaneris-replace-'))
  const path=join(root,'automations.json')
  const original={id:'ab1234',name:'Independent delivery',enabled:false,cron:'40 8 * * *',timezone:'UTC',actions:[
    {type:'prompt',prompt:'Compile summary'}, {type:'script',script:'scripts/old-send.ts'}]}
  writeFileSync(path,JSON.stringify({automations:{SchedulerTick:[original]}}))
  try {
    const before=inspectSchedules(root)[0]!
    const action:MessageAction={type:'message',platform:'wecom',accountId:'isolated',bindingId:'test',channelId:'test',text:'Sample'}
    const change={id:before.id,cron:'0 9 * * *',missedRuns:{mode:'ask' as const,windowMinutes:60},replaceDelivery:{index:1,expectedRevision:before.revision,actions:[action]}}
    const after=await changeSchedule(root,change)
    expect(after.id).toBe(before.id)
    expect(after.enabled).toBe(false)
    expect(after.actions).toEqual([before.actions[0]!,action])
    expect(after.missedRuns).toEqual(change.missedRuns)
    expect(after.cron).toBe('0 9 * * *')
    const version=readFileSync(path,'utf8')
    await expect(changeSchedule(root,change)).rejects.toThrow(/revision/)
    expect(readFileSync(path,'utf8')).toBe(version)
    expect(validateAutomationsConfig({automations:{SessionStatusChange:[{actions:[action]}]}}).valid).toBe(false)
  } finally {rmSync(root,{recursive:true,force:true})}
})

test('a retired condition cannot be bypassed with a manual run or schedule update', async () => {
  const root = mkdtempSync(join(tmpdir(), 'retired-schedule-'))
  try {
    mkdirSync(join(root, 'assistant'))
    const rule = { id: 'legacy', cron: '0 8 * * *', timezone: 'UTC', semanticCondition: { question: 'Ready?' },
      actions: [{ type: 'prompt', prompt: 'Should not run' }] }
    const file = join(root, 'automations.json')
    const raw = JSON.stringify({ automations: { SchedulerTick: [rule] } })
    writeFileSync(file, raw)
    expect(inspectSchedules(root)[0]?.enabled).toBe(false)
    let dispatched = false
    await expect(runSavedAutomation(root, 's', 'input', rule.id, async () => {
      dispatched = true
      return []
    })).rejects.toThrow('retired semantic condition')
    expect(dispatched).toBe(false)
    await expect(changeSchedule(root, { id: rule.id, enabled: true })).rejects.toThrow('retired semantic condition')
    expect(readFileSync(file, 'utf8')).toBe(raw)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
