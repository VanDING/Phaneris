import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { validateAutomationsConfig, type MessageAction } from '@phaneris/shared/automations'
import { changeSchedule, inspectSchedules } from './product-automations'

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
