import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { AutomationSystem, RetryScheduler, type AutomationMatcher, type RetryQueueEntry } from '@phaneris/shared/automations'
import { AutomationOccurrences } from './occurrences'

test.each([false,true])('idempotent receiver recovers one committed delivery. Revoked before retry=%s',async revoke => {
  const root=mkdtempSync(join(tmpdir(),'phaneris-http-'))
  const accepted = new Set<string>(), attempts: string[] = []
  const receiver = Bun.serve({hostname:'127.0.0.1',port:0,fetch(request) {
    const key=request.headers.get('Idempotency-Key')!
    attempts.push(key)
    accepted.add(key)
    return new Response(attempts.length===1 ? 'Receipt unavailable' : 'already received',{status:attempts.length===1 ? 503 : 200})
  }})
  const row:AutomationMatcher={id:'ab1234',cron:'* * * * *',timezone:'UTC',actions:[{type:'webhook',url:receiver.url.href,method:'POST',retryPolicy:'idempotent'}]}
  const config=join(root,'automations.json')
  const save=(rule:AutomationMatcher) => writeFileSync(config,JSON.stringify({automations:{SchedulerTick:[rule]}}))
  save(row)
  let ledger=new AutomationOccurrences(root,'workspace')
  const boot=() => new AutomationSystem({workspaceId:'workspace',workspaceRootPath:root,enableScheduler:false,occurrences:ledger})
  let system=boot()
  const retries=new RetryScheduler({workspaceRootPath:root,permitsScheduledRetry:id => ledger.permitsRetry(id)})
  try {
    const saved=system.getConfig()!.automations.SchedulerTick![0]!
    const due=Math.floor(Date.now()/60000)*60000
    const started=await system.runOccurrence(saved,due)
    expect(started[0]?.outcome).toBe('retry_pending')
    await system.dispose()
    if (revoke) save({...row,enabled:false})
    ledger=new AutomationOccurrences(root,'workspace'); system=boot()
    const queue=join(root,'automations-retry-queue.jsonl')
    const entry=JSON.parse(readFileSync(queue,'utf8').trim()) as RetryQueueEntry
    expect(entry.id).toBe(started[0]!.deliveryId!)
    writeFileSync(queue,JSON.stringify({...entry,nextRetryAt:0})+'\n')
    retries.start()
    await (retries as unknown as {tick():Promise<void>}).tick()
    expect(accepted.size).toBe(1)
    expect(attempts).toHaveLength(revoke ? 1 : 2)
    expect([...accepted][0]).toBe(started[0]!.deliveryId!)
    if (!revoke) {
      const recovered=await system.runOccurrence(saved,due)
      expect(recovered[0]?.success).toBe(true)
      expect(ledger.inspect(row.id!)[0]?.state).toBe('settled')
    } else expect(ledger.inspect(row.id!)[0]?.state).toBe('withdrawn')
  } finally {retries.dispose(); await system.dispose(); receiver.stop(true); rmSync(root,{recursive:true,force:true})}
})
