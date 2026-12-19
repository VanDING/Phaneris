import assert from 'node:assert/strict'
import { mkdirSync,readFileSync,writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { verificationWorkflow } from './verification-artifacts'
const stage = process.env.PHANERIS_CONTINUITY_CRASH_STAGE
const root = process.env.PHANERIS_CONTINUITY_CRASH_ROOT
if (!stage || !root) {
  await verificationWorkflow('conversation-crash-recovery', async run => {
    for (const step of ['writer', 'restore']) {
      const result = spawnSync(process.execPath, [import.meta.path], {
        stdio: 'inherit',
        env: { ...process.env, PHANERIS_CONTINUITY_CRASH_STAGE: step, PHANERIS_CONTINUITY_CRASH_ROOT: run.directory },
      })
      assert.equal(result.status, step === 'writer' ? 71 : 0)
    }
    run.complete(['CC05-accepted-before-durable-dispatch-is-recovered'])
  })
} else {
  const config=join(root,'config'),workspace={id:'audit',slug:'audit',name:'audit',rootPath:join(root,'workspace'),createdAt:1}
  mkdirSync(config,{recursive:true});mkdirSync(workspace.rootPath,{recursive:true})
  process.env.NODE_ENV='test';process.env.PHANERIS_CONFIG_DIR=config
  if (stage === 'writer') writeFileSync(join(workspace.rootPath, 'config.json'), JSON.stringify({ ...workspace }))
  writeFileSync(join(config,'config.json'),JSON.stringify({ workspaces:[workspace],activeWorkspaceId:'audit',llmConnections:[]}))
  const {SessionManager,createManagedSession}=await import('../../packages/server-core/src/sessions/SessionManager')
  const {createSession,loadSession}=await import('@phaneris/shared/sessions')
  const manager:any=new SessionManager()
  if(stage==='writer'){
    const stored=await createSession(workspace.rootPath,{name:'crash probe'})
    const session=createManagedSession(stored,workspace,{messagesLoaded:true})
    manager.registerManagedSession(session)
    // Inject process loss just after acceptance, at the entry to execution.
    manager.runSessionTurn=()=>new Promise(()=>{})
    const receipt=await manager.submitInput(session.id,{text:'Please answer this message'},{kind:'direct_user',channel:'rpc'}).accepted
    writeFileSync(join(root,'receipt.json'),JSON.stringify({sessionId:session.id,receipt}))
    process.exit(71)
  }
  try{
    const {sessionId,receipt}=JSON.parse(readFileSync(join(root,'receipt.json'),'utf8'))
    const stored=loadSession(workspace.rootPath,sessionId)!
    const session=createManagedSession({id:sessionId,name:'crash probe'},workspace,{messagesLoaded:false})
    manager.registerManagedSession(session)
    const replayed = Promise.withResolvers<string>()
    manager.runSessionTurn = async (_session: typeof session, text: string) => { replayed.resolve(text) }
    await manager.ensureMessagesLoaded(session)
    const row=session.messages.find((m:any)=>m.id===receipt.messageId)
    const admission=manager.durableRuntime.queries.inputAdmission(workspace.rootPath,sessionId,receipt.messageId)
    const result={accepted:receipt.accepted,saved:row?.inputReception,delivered:admission?.deliveryObserved,
      queued:session.runtime.messageQueue.length,storedRows:stored.messages.length}
    assert.equal(result.saved?.disposition,'saved');assert.equal(result.delivered,false)
    assert.equal(result.queued, 1)
    const timeout = AbortSignal.timeout(3000)
    const text = await Promise.race([replayed.promise, new Promise<never>((_, reject) => {
      timeout.addEventListener('abort', () => reject(new Error('The recovered input was never dispatched')), { once: true })
    })])
    assert.equal(text, 'Please answer this message')
    writeFileSync(join(root,'result.json'),JSON.stringify(result,null,2))
  }finally{await manager.cleanup()}
}
