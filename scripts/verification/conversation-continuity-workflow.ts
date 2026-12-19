import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'

await verificationWorkflow('conversation-continuity', async run => {
  const evidence = run.directory
  const workspace = {id:'audit', slug:'audit', name:'audit', rootPath:join(evidence,'workspace'), createdAt:1}
  process.env.NODE_ENV='test'
  process.env.PHANERIS_CONFIG_DIR=join(evidence,'config')
  mkdirSync(workspace.rootPath,{recursive:true})
  mkdirSync(process.env.PHANERIS_CONFIG_DIR,{recursive:true})
  writeFileSync(join(workspace.rootPath, 'config.json'), JSON.stringify({ ...workspace }))
  writeFileSync(join(process.env.PHANERIS_CONFIG_DIR,'config.json'),JSON.stringify({ workspaces:[workspace],activeWorkspaceId:'audit',llmConnections:[]}))
  const {SessionManager,createManagedSession,setSessionPlatform}=await import('../../packages/server-core/src/sessions/SessionManager')
  const {Renderer}=await import('../../packages/messaging-gateway/src/renderer')
  const {Router}=await import('../../packages/messaging-gateway/src/router')
  const {MessagingGateway}=await import('../../packages/messaging-gateway/src/gateway')
  const {ResidentAssistantService}=await import('../../packages/server-core/src/resident-assistant/service')
  const {openSqliteDatabase}=await import('../../packages/server-core/src/runtime/sqlite')

  const {createSession,getSessionAttachmentsPath}=await import('@phaneris/shared/sessions')
  const {createHeadlessPlatform}=await import('../../packages/server-core/src/runtime/platform-headless')
  setSessionPlatform(createHeadlessPlatform())
  const manager:any=new SessionManager()
  const findings:any={}
  try {
    const events:any[]=[]
    manager.setEventSink((_ch:any,_t:any,ev:any)=>events.push(ev))
    const make = async(name:string)=>{const stored=await createSession(workspace.rootPath,{name});const session=createManagedSession(stored,workspace,{messagesLoaded:true}); manager.registerManagedSession(session);return session}
    const owner = new ResidentAssistantService(workspace)
    try {
      await manager.initialize()
      await assert.rejects(manager.getResidentAssistantMetadata(workspace.id), /active assistant writer/)
    } finally {
      await owner.close()
    }
    const assistant = await manager.getResidentAssistantMetadata(workspace.id)
    assert.equal(assistant.sessionKind, 'resident_assistant')
    findings.writerRecovery = assistant.id
    const missingConnection = await make('removed connection')
    missingConnection.llmConnection = 'removed-provider'
    await assert.rejects(manager.getOrCreateAgent(missingConnection), /Select an available connection/)
    findings.missingConnection = 'The named provider must be selected again'
    manager.runSessionTurn = async () => {}
    const parent=await make('parent'), child=await make('child')
    parent.contextHandoff={id:'handoff',phase:'complete',childSessionId:child.id}
    child.handoffFromSessionId=parent.id
    await manager.deleteSession(child.id)
    findings.deletedSuccessor=[]
    for (const text of ['first after removal','independent second question']) {
      const result=await manager.submitInput(parent.id,{text},{kind:'direct_user',channel:'rpc'}).accepted
      assert(result.accepted)
      findings.deletedSuccessor.push(result)
    }
    const session=await make('queue')
    manager.execution.begin({sessionId:session.id,workspaceRootPath:workspace.rootPath})
    const data={id:'a',name:'only.txt',type:'text',mimeType:'text/plain',storedPath:join(getSessionAttachmentsPath(workspace.rootPath, session.id),'only.txt'),size:4}
    mkdirSync(getSessionAttachmentsPath(workspace.rootPath, session.id), { recursive: true })
    writeFileSync(data.storedPath,'note')
    const call=(clientInputId = 'same-submission')=>manager.submitInput(session.id,{text:'',storedAttachments:[data],options:{clientInputId,optimisticMessageId:'same-ui-attempt',skillSlugs:['audit-skill']}},{kind:'direct_user',channel:'rpc'}).accepted
    const one=await call(),two=await call()
    assert.equal(one.messageId,two.messageId)
    assert.equal(session.runtime.messageQueue.length,1)
    await assert.rejects(manager.submitInput(session.id,{text:'other payload',options:{clientInputId:'same-submission'}},{kind:'direct_user',channel:'rpc'}).accepted,/different input/)
    const three = await call('new-submission')
    assert.notEqual(one.messageId, three.messageId)
    assert.equal(session.runtime.messageQueue.length, 2)
    findings.rpcDuplicate={one,two,three,queued:session.runtime.messageQueue.length}
    const originals=session.messages.map((m:any)=>({...m}))
    const activeId = 'active-direct-input'
    session.messages.unshift({ id: activeId, role: 'user', content: 'Active request', timestamp: 1,
      inputSource: { kind: 'direct_user', channel: 'rpc' } })
    session.lastSentMessageIds = [activeId]
    await manager.cancelProcessing(session.id)
    const ev=events.findLast(e=>e.type==='interrupted'&&e.sessionId===session.id)
    assert.equal(ev.queuedMessages,undefined)
    assert.equal(ev.message?.retryInputId, activeId)
    const kept = session.messages.find((m:any)=>m.id === one.messageId)
    assert(kept)
    assert.equal(kept.inputReception?.reason,'stopped_before_delivery')
    assert.deepEqual(kept.attachments,originals[0].attachments)
    assert.deepEqual(kept.skillSlugs,['audit-skill'])
    findings.stop={originalMessages:originals.map((m:any)=>({id:m.id,attachments:m.attachments?.length,skills:m.skillSlugs})),savedMessagesAfterStop:session.messages.filter((m:any)=>m.role==='user').length,queuedMessages:ev.queuedMessages,reception:kept.inputReception}
    await manager.execution.finish(manager.execution.current(session.id), 'interrupted')
    let resumed: { text: string; attachment?: string; skill?: string } | undefined
    manager.runSessionTurn = async (_managed: typeof session, text: string, attachments: Array<{ name: string }>, _stored: unknown, options: { skillSlugs?: string[] }) => {
      resumed = { text, attachment: attachments[0]?.name, skill: options?.skillSlugs?.[0] }
    }
    await manager.retrySavedInput(session.id, one.messageId)
    await Promise.resolve()
    assert.deepEqual(resumed, { text: '', attachment: 'only.txt', skill: 'audit-skill' })
    findings.retry = resumed
    const r=new Renderer()
    const out:any[]=[]
    const adapter:any={capabilities:{maxMessageLength:4096},sendText:async(...args:any[])=>{out.push(args);return 'msg'},sendButtons:async(...args:any[])=>{out.push(args);return 'msg'}}
    for(const mode of ['streaming','progress','final_only'])await r.handle({type:'ask_user_request',sessionId:session.id,request:{requestId:'q',questions:[{question:'Which file?',detail:'From the weekly folder',options:[{label:'Report',description:'Weekly report'}]}]}} as any,{id:'b',config:{responseMode:mode}} as any,adapter)
    assert.equal(out.length,3)
    assert(out.every((args) => args[1].includes('/answer q') && args[1].includes('From the weekly folder') && args[1].includes('#1 Report (Weekly report)')))
    findings.messagingQuestion={modes:3,outputs:out.length}
    const question = { type: 'ask_user_request', sessionId: session.id, request: {
      requestId: 'answer-me', sessionId: session.id, toolName: 'ask_user',
      questions: [{ id: 'file', question: 'Which file?', options: [{ label: 'Report' }, { label: 'Notes' }], multiSelect: true }],
    } }
    manager.sendEvent(question, workspace.id)
    assert.deepEqual(manager.getPendingInputRequests(session.id), [question])
    assert.deepEqual(manager.getPendingInputRequests(parent.id), [])
    let answer: unknown
    const responder = {
      getPendingInputRequests: manager.getPendingInputRequests.bind(manager),
      respondToAskUser: (sessionId: string, requestId: string, response: unknown) => {
        answer = { sessionId, requestId, response }
        manager.resolveInputRequest(sessionId, requestId)
        return true
      },
    }
    const binding = { id: 'binding', sessionId: session.id, config: { accessMode: 'allow-list', allowedSenderIds: ['member'] } }
    const router = new Router(responder as never, { findByChannel: () => binding } as never, {} as never)
    const reply = { platform: 'telegram' as const, channelId: 'channel', messageId: 'message',
      senderId: 'stranger', text: '/answer answer-me #1,2', timestamp: Date.now(), raw: {} }
    await router.route(adapter, reply)
    assert.equal(answer, undefined)
    await router.route(adapter, { ...reply, senderId: 'member', text: '/answer answer-me #3' })
    assert.equal(answer, undefined)
    await router.route(adapter, { ...reply, senderId: 'member' })
    assert.deepEqual(answer, { sessionId: session.id, requestId: 'answer-me',
      response: { cancelled: false, answers: [{ id: 'file', selected: ['Report', 'Notes'] }] },
    })
    assert.equal(manager.getPendingInputRequests(session.id).length, 0)
    findings.messagingAnswer = answer
    for (const mode of ['streaming', 'progress', 'final_only']) {
      const activeBinding = { id: `active-${mode}`, config: { responseMode: mode } }
      const text = `Current reply in ${mode}`
      await r.handle({ type: mode === 'streaming' ? 'text_delta' : 'text_complete', sessionId: session.id,
        text, delta: text, turnId: 'turn' } as any, activeBinding as any, adapter)
      await r.handle({ type: 'typed_error', sessionId: session.id, deliveryOnly: true,
        error: { code: 'unknown_error', message: 'Later delivery failed' } } as any, activeBinding as any, adapter)
      await r.handle({ type: 'turn_settled', sessionId: session.id,
        turnResult: { reason: 'complete', final: { messageId: 'reply', text } } } as any, activeBinding as any, adapter)
      await r.handle({ type: 'complete', sessionId: session.id } as any, activeBinding as any, adapter)
      assert.equal(out.filter(args => args[1] === text).length, 1)
    }
    const gw:any=Object.create(MessagingGateway.prototype)
    gw.permissionMessages=new Map([['open-request',{sessionId:session.id,platform:'telegram',channelId:'audit',messageId:'buttons'}]])
    const cleared:any[]=[]
    gw.adapters=new Map([['telegram',{clearButtons:async(...args:any[])=>{cleared.push(args)},isConnected:()=>true}]])
    gw.log={info(){}}
    gw.sweepStalePermissions({type:'name_changed',sessionId:session.id,name:'renamed'})
    assert.equal(gw.permissionMessages.size,1)
    gw.sweepStalePermissions({type:'input_request_resolved',sessionId:session.id,requestId:'open-request'})
    assert.equal(gw.permissionMessages.size,0)
    findings.messagingPermission={event:'name_changed',remaining:gw.permissionMessages.size,cleared}
    const ws={id:'resident',rootPath:join(evidence,'resident')}
    mkdirSync(join(ws.rootPath,'assistant','foreground'),{recursive:true})
    writeFileSync(join(ws.rootPath,'config.json'),JSON.stringify({...ws,name:'Resident'}))
    const db=openSqliteDatabase(join(ws.rootPath,'assistant', 'foreground', 'tasks.db'))
    db.exec("CREATE TABLE owner(singleton INTEGER PRIMARY KEY, workspace_id TEXT); INSERT INTO owner VALUES (1,'other')");db.close()
    const s=new ResidentAssistantService(ws)
    try{
      const ctx=s.modelContext({id:'resident',messages:()=>[],input:()=>({id:'human',role:'user',content:'hello',inputSource:{kind:'direct_user',channel:'rpc'}}),canonical:()=>({cursor:0,items:[]}),capabilities:()=>({})} as any)
      const results=[]
      for(const id of ['one','two']){try{ctx.select(id);results.push(ctx.select(id+'-again')?.resident?.contextText ?? '')}catch(e){results.push(String(e))}}
      assert(results.every(e=>e.includes('Task overview is unavailable')))
      findings.taskOwner=results
    }finally{await s.close()}
    run.json('observations.json',findings)
    run.complete(['CC01','CC02','CC04','CC06','CC07','CC08','CC09','CC11'])
  }finally{await manager.cleanup()}

})
