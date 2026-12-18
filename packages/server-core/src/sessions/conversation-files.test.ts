import { test, expect } from 'bun:test'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { listSessions, readAssistantSessionId, registerAssistantSessionLocation, saveSession } from '@phaneris/shared/sessions'
import type { StoredMessage } from '@phaneris/core/types'
import { AssistantMemoryStore } from '../resident-assistant/memory-store'
import { SessionContext } from '../context/session-context'
import { AssistantPrivatePaths } from '@phaneris/shared/agent/assistant-private-paths'
import { conversationFile, visibleSpeaker } from './conversation-files'

const usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, contextTokens: 0, costUsd: 0 }
const msg = (id:string, type:StoredMessage['type'], content:string):StoredMessage => ({id,type,content,timestamp:1234})

test('visible transcript, source withdrawal, stable line ranges and reset use the same records', async () => {
  const rootPath = mkdtempSync(join(tmpdir(),'foreground-'))
  const workspace = {id:'ws', rootPath}
  const memory = new AssistantMemoryStore(workspace)
  const context = new SessionContext(workspace,'main',memory)
  const original = msg('original','user','annual')
  const result = { ...msg('delivery','info','final quote'), commission: { inputId:'original',kind:'delivery' as const,
    outputs:[{artifactId:'report',revision:'r-17',sessionId:'worker',title:'client.md'}] } }
  const transcript: StoredMessage[] = [
    original, { ...msg('draft','assistant','INTERNAL_DRAFT'),isIntermediate:true },
    { ...msg('review','assistant','PRIVATE_REVIEW'),hidden:true },
    { ...msg('request','user','PENDING'),isQueued:true },
    { ...msg('blocked','user','REJECTED'),inputReception:{disposition:'rejected'} },
    msg('tool','tool','TOOL_PAYLOAD'), msg('noise','info','NOT_PUBLIC'), result,
    { ...msg('selected','user','verify'), references:{version:1,items:[
      {kind:'file',id:'s1',quote:'quote one',note:'remark A',source:{title:'quote',path:'q.md',line:4,revision:'old'}},
      {kind:'file',id:'s2',quote:'quote two',note:'remark B',source:{title:'quote',path:'q.md',line:9,revision:'new'}},
    ]} }, msg('latest','user','continue'),
  ]
  const persist = (id:string, messages:StoredMessage[]) => saveSession({id,workspaceRootPath:rootPath,createdAt:1,lastUsedAt:1,
    ...(id==='main'?{sessionKind:'resident_assistant' as const,hidden:true}:{}),messages,tokenUsage:usage})
  try {
    await persist('main',transcript)
    await persist('other',[msg('quote','assistant','draft\n外包费 7421\nkeep\nNOT_REQUESTED')])
    const sessions = [{id:'main',name:'报价'},{id:'other',name:'报价'}]
    const tracked:string[] = []
    const tool = (name:string, args:Record<string,unknown>)=>conversationFile({root:rootPath,sessions,memory,flush:async()=>{},
      track:refs=>tracked.push(...refs.map(r=>r.messageId))},name,{path:'conversations://',...args})
    expect(await tool('find',{pattern:'*报价*'})).toContain('other.md')
    expect(await tool('ls',{limit:1})).toContain('?page=1')
    expect(await tool('ls',{path:'conversations://?page=1'})).not.toContain('main.md')
    const whole = await tool('read',{path:'conversations://main.md'})
    expect(whole).not.toMatch(/PRIVATE|PENDING|REJECTED|INTERNAL|TOOL_PAYLOAD|NOT_PUBLIC/)
    expect(whole).toContain('r-17')
    expect(whole.indexOf('remark A')).toBeLessThan(whole.indexOf('remark B'))
    expect(whole).toContain('quote one')
    expect(whole).toContain('quote two')
    const hit = await tool('grep',{pattern:'外包费'})
    const match = hit.match(/(conversations:\/\/other\.md\?v=\S+):(\d+) /)!
    expect(hit).not.toContain('NOT_REQUESTED')
    expect(tracked).toContain('quote')
    await persist('other',[msg('quote','assistant','draft\n外包费 7421\nkeep\nNOT_REQUESTED'),msg('later','user','late arrival')])
    const selected = await tool('read',{path:match[1],offset:Number(match[2]),limit:2})
    expect(selected).toContain('外包费 7421\nkeep')
    expect(selected).not.toMatch(/NOT_REQUESTED|late arrival/)
    await persist('other',[msg('quote','assistant','replacement')])
    await expect(tool('read',{path:match[1]})).rejects.toThrow(/changed/)
    await expect(tool('read',{path:'conversations://secret.md'})).rejects.toThrow(/unavailable/)
    await expect(tool('read',{path:'conversations://../secret.md'})).rejects.toThrow()
    await expect(tool('write',{path:'conversations://main.md'})).rejects.toThrow()
    const messages = transcript.map(({type,...fields})=>({...fields,role:type,timestamp:fields.timestamp ?? 0}))
    const prepare = (run:string) => context.prepare({cursor:400,items:[]},messages,run,'latest')
    expect(prepare('first').items.map(m=>m.eventId)).toEqual(['mainline:original','mainline:delivery','mainline:selected'])
    memory.mergeSuppression({workspaceId:'ws',formatVersion:1,requestId:'withdraw',entries:[
      {memoryId:'original',source:{sessionId:'main',messageId:'original'}}]})
    expect(context.valid(context.segmentForRun('first')!)).toBe(false)
    expect(await tool('read',{path:'conversations://main.md'})).not.toMatch(/annual|final quote|r-17/)
    expect((await tool('find',{pattern:'*报价*'}))).not.toContain('main.md')
    expect(prepare('second').items.map(m=>m.eventId)).toEqual(['mainline:selected'])
    await persist('other', [
      msg('large','assistant','x'.repeat(11999)+'𠮷'+ 'y'.repeat(13000)+'目标行尾'),
      { ...msg('reply','user','check this'), references: {version:1,items:[
        {kind:'message',id:'r1',role:'assistant',messageId:'large',quote:'目标行尾',note:'keep my note'},
      ]} },
    ])
    const first = await tool('read',{path:'conversations://other.md',offset:2})
    expect(first).not.toContain('目标行尾')
    const second = await tool('read',{path:first.match(/Continue at (conversations:[^\]]+)/)![1]})
    expect(second).toContain('𠮷y')
    const third = await tool('read',{path:second.match(/Continue at (conversations:[^\]]+)/)![1]})
    expect(third).toContain('目标行尾')
    expect(await tool('grep',{pattern:'目标行尾'})).toContain('目标行尾')
    memory.mergeSuppression({workspaceId:'ws',formatVersion:1,requestId:'withdraw-quote',entries:[
      {memoryId:'large',source:{sessionId:'other',messageId:'large'}}]})
    const redacted = await tool('read',{path:'conversations://other.md'})
    expect(redacted).not.toContain('目标行尾')
    expect(redacted).toContain('keep my note')
    expect(await tool('grep',{pattern:'目标行尾'})).not.toContain('目标行尾')
    context.reset('selected')
    expect(prepare('third').items).toEqual([])
    expect(visibleSpeaker(result,'info')).toBe('delivery')
  } finally {
    context.close()
    memory.close()
    rmSync(rootPath,{recursive:true,force:true})
  }
})

test('clean identity ignores prior work, preserves assets and admits only owned notes',async()=>{
  const root = mkdtempSync(join(tmpdir(),'fresh-assistant-'))
  try {
    const prior = join(root,'assistant','sessions','old')
    mkdirSync(prior,{recursive:true})
    const files = ['session.jsonl','notes.md','result.txt']
    for(const file of files) writeFileSync(join(prior,file),'preserved')
    writeFileSync(join(root,'assistant','session-location.json'),JSON.stringify({version:1,sessionId:'old'}))
    writeFileSync(join(root,'assistant','delegations.db'),'unsettled')
    const create = (id:string,assistant=false)=>saveSession({id,createdAt:1,lastUsedAt:1,workspaceRootPath:root,
      ...(assistant ? {sessionKind:'resident_assistant' as const,hidden:true}:{}),messages:[],tokenUsage:usage})
    await create('ordinary')
    expect(readAssistantSessionId(root)).toBeUndefined()
    await create('fresh',true)
    expect(readAssistantSessionId(root)).toBe('fresh')
    expect(listSessions(root).map(s=>s.id).sort()).toEqual(['fresh','ordinary'])
    await create('fresh',true)
    expect(() => registerAssistantSessionLocation(root,'second')).toThrow()
    expect(readAssistantSessionId(root)).toBe('fresh')
    for(const file of files) expect(readFileSync(join(prior,file),'utf8')).toBe('preserved')
    expect(readFileSync(join(root,'assistant','delegations.db'),'utf8')).toBe('unsettled')
    const path = new AssistantPrivatePaths(root,{kind:'resident_assistant',sessionId:'fresh'})
    const home = join(root,'assistant','sessions','fresh')
    expect(path.isPrivate(join(home,'notes','a.md'))).toBe(false)
    expect(path.isPrivate(join(home,'attachments','draft.md'))).toBe(false)
    expect(path.isPrivate(join(home,'session.jsonl'))).toBe(true)
    expect(path.isPrivate(join(prior,'notes.md'))).toBe(true)
    expect(path.isPrivate(join(root,'sessions','ordinary','session.jsonl'))).toBe(true)
  } finally { rmSync(root,{recursive:true,force:true}) }
})
