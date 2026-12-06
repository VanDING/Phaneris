import { expect, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import AiBot, { WsCmd } from '@wecom/aibot-node-sdk'
import { AutomationSystem, type AutomationDelivery, type AutomationMatcher } from '@phaneris/shared/automations'
import type { CredentialManager } from '@phaneris/shared/credentials'
import type { ISessionManager } from '@phaneris/server-core/handlers'
import { AutomationOccurrences } from '../../../server-core/src/automations/occurrences'
import { WeComAdapter } from '../adapters/wecom'
import { MessagingGatewayRegistry } from '../registry'
import type { MessagingGateway } from '../gateway'

test('managed text and pinned file use the approved WeCom wire target and stable request IDs across receipt loss',async () => {
  const root = mkdtempSync(join(tmpdir(),'phaneris-wire-'))
  const frames: {cmd:string; headers:{req_id:string}; body:{chatid?:string;msgtype?:string;markdown?:{content:string};file?:{media_id:string}}}[] = []
  const receiver = Bun.serve({
    hostname:'127.0.0.1',port:0,
    fetch(req,server) { if (server.upgrade(req)) return; return new Response('WebSocket only',{status:400}) },
    websocket:{message(ws, data) {
      const frame = JSON.parse(data.toString()); frames.push(frame)
      const body = frame.cmd === WsCmd.UPLOAD_MEDIA_INIT ? {upload_id:'upload-1'} : frame.cmd === WsCmd.UPLOAD_MEDIA_FINISH ? {media_id:'media-1'} : {}
      ws.send(JSON.stringify({headers:frame.headers,errcode:0,body}))
    }},
  })
  const sdk = new AiBot.WSClient({botId:'isolated-bot',secret:'fixture',wsUrl:'ws://127.0.0.1:'+receiver.port,
    logger:{debug(){},info(){},warn(){},error(){}}})
  let delivery!: AutomationDelivery
  const registry = new MessagingGatewayRegistry({getMessagingDir:() => join(root,'messaging'),
    sessionManager:{setAutomationDelivery(fn:AutomationDelivery){delivery=fn}} as ISessionManager, credentialManager:{} as CredentialManager})
  const adapter = new WeComAdapter()
  let system: AutomationSystem | undefined
  try {
    const authenticated = new Promise<void>((resolve,reject) => {sdk.once('authenticated',resolve); sdk.once('error',reject)})
    sdk.connect()
    await authenticated
    Object.assign(adapter,{client:sdk,connected:true})
    registry.getConfig('workspace')
    const state = (registry as unknown as {workspaces:Map<string,{gateway:MessagingGateway;runtime:{wecom:{identity:string}}}>}).workspaces.get('workspace')!
    state.gateway.registerAdapter(adapter)
    state.runtime.wecom.identity = 'isolated-bot'
    const binding = state.gateway.getBindingStore().bind('workspace','recipient-session','wecom','isolated-group')
    const target = {type:'message' as const,platform:'wecom' as const,accountId:'isolated-bot',bindingId:binding.id,channelId:'isolated-group'}
    const rule: AutomationMatcher = {id:'abc123',cron:'* * * * *',timezone:'UTC',actions:[
      {...target,text:'Specimen received'}, {...target,file:{artifactId:'sample',revision:'a'.repeat(64),filename:'sample.txt'}},
      {...target,bindingId:'replaced-binding',text:'stale target'}, {...target,accountId:'different-account',text:'stale sender'},
    ]}
    writeFileSync(join(root,'automations.json'),JSON.stringify({automations:{SchedulerTick:[rule]}}))
    let loseReceipt = true
    const boot = () => new AutomationSystem({workspaceId:'workspace',workspaceRootPath:root,enableScheduler:false,
      occurrences:new AutomationOccurrences(root,'workspace'),deliverMessage:async(action,id,reconcile) => {
        const receipt = await delivery('workspace',action,id,reconcile,action.file ? Buffer.from('sample') : undefined)
        if (action.text && receipt.success && loseReceipt) { loseReceipt=false; throw new Error('Lost before host commit') }
        return receipt
      }})
    system=boot()
    const saved=system.getConfig()!.automations.SchedulerTick![0]!
    const due=Math.floor(Date.now()/60000)*60000
    await system.runOccurrence(saved,due)
    await system.dispose()
    system=boot()
    const receipts=await system.runOccurrence(saved,due)
    const sent=frames.filter(frame => frame.cmd===WsCmd.SEND_MSG)
    expect(sent.map(frame => frame.body.chatid)).toEqual(['isolated-group','isolated-group'])
    expect(sent[0]!.body.markdown?.content).toBe('Specimen received')
    expect(sent[1]!.body.file?.media_id).toBe('media-1')
    expect(sent.map(frame => frame.headers.req_id)).toEqual(receipts.slice(0,2).map(r => r.deliveryId!))
    expect(receipts[0]!.outcome).toBe('unknown')
    expect(receipts[1]!.outcome).toBe('platform_accepted')
    expect(receipts[1]!.platformReceipt).toBe(sent[1]!.headers.req_id)
    expect(receipts[2]!.skipped).toBeTruthy()
    expect(receipts[3]!.skipped).toBeTruthy()
  } finally {
    await system?.dispose(); sdk.disconnect(); receiver.stop(true)
    await registry.removeWorkspace('workspace'); rmSync(root,{recursive:true,force:true})
  }
},20000)
