import assert from 'node:assert/strict'
import { verificationWorkflow } from './verification-artifacts'
import { resolve } from 'node:path'
import { createResidentTaskHost, taskModelResponse } from './fixtures/resident-task-host'

await verificationWorkflow('assistant-file-first', async run => {
  const root = run.directory
  const query = 'mcp__session__task_query'
  const correction = '改用全年数据，禁止外发。'
  const lines = ['# 报价草稿', '文'.repeat(4000), '稿'.repeat(4001), '### 费用拆分', '外包费 7421', '保留拆分行', '目标结束', '未请求的下一行']
  const draft = lines.join('\n').padEnd(12841, '尾')
  const frames: Array<{ names: string[]; messages: string }> = []
  let step = 0, phase = 'start', fault: unknown
  const host = await createResidentTaskHost(root, body => {
    try {
      const names = (body.tools ?? []).map(t => t.function.name)
      const messages = JSON.stringify(body.messages)
      const last = String(body.messages.findLast(m => m.role === 'tool')?.content)
      frames.push({ names, messages })
      assert(frames.length < 32)
      if (phase === 'start') {
        assert.deepEqual([...names].sort(), ['find','grep','ls','mcp__session__ask_user','read','report_progress','tool_search'])
        assert(!/assistant_context|assistant_memory_|assistant_method|<resident_capabilities>/.test(messages))
        return taskModelResponse(body, draft)
      }
      if (phase === 'continue') {
        assert.equal(messages.split(correction).length, 2)
        assert.equal(messages.split('稿'.repeat(4001)).length, 2)
        assert.equal(messages.split('文'.repeat(4000)).length, 2)
      }
      if (phase === 'find') {
        assert(!messages.includes('文'.repeat(4000)) && !messages.includes('尾'.repeat(1000)))
        assert(!messages.includes('未请求的下一行'), 'The full draft entered the request during range lookup')
        if (step++ === 0) return taskModelResponse(body,'',{name:'grep',args:{path:'conversations://',pattern:'^### 费用拆分'}})
        if (step === 2) {
          const match = last.match(/(conversations:\/\/[^\s:]+):(\d+) /)
          assert(match,last)
          assert(!last.includes('7421'))
          return taskModelResponse(body,'',{name:'read',args:{path:match[1],offset:Number(match[2]),limit:4}})
        }
        assert(last.includes('外包费 7421') && last.includes('目标结束') && !last.includes('未请求的下一行'), last)
      }
      if (phase === 'setting') {
        const name = 'mcp__session__assistant_configure'
        if (step++ === 0) return taskModelResponse(body,'',{name:'tool_search',args:{query:name}})
        if (step <= 3) return taskModelResponse(body,'',{name,args:{id:'workspace.assistantMemory',value:{version:1,use:false}}})
        assert(!last.includes('[ERROR]') && last.includes('false'),last)
        return taskModelResponse(body,'项目约定已关闭。')
      }
      if (phase === 'query') {
        if (step++ === 0) {
          assert.equal(names.length,7)
          return taskModelResponse(body,'',{name:'tool_search',args:{query}})
        }
        assert.equal(names.length,8)
        assert(names.includes(query))
        if (step === 2) return taskModelResponse(body,'',{name:query,args:{limit:1}})
        assert(Array.isArray(JSON.parse(last).items), last)
      } else assert.equal(names.length, 7)
      if (phase === 'restart') assert(messages.includes(correction))
      if (phase === 'reset') assert(!messages.includes(correction) && !messages.includes('外包费 7421'))
      return taskModelResponse(body, '已了解。')
    } catch(error) {
      fault ??= error
      return taskModelResponse(body, 'fixture failed')
    }
  }, { initialGoal: correction })
  try {
    const send = async (next: string, message: string) => {
      phase = next
      step = 0
      const before = frames.length
      await host.sendMain(message)
      if (fault) throw fault
      assert(frames.length > before)
    }
    for(let i=0;i<9;i++) await send('continue','接着讨论第 '+i+' 段。')
    await send('query','看看任务状态。')
    assert.equal(step,3)
    await send('continue','继续聊排版。')
    await host.restart()
    await send('restart','沿用哪条限制？')
    await host.client.invoke('residentAssistant:context','alpha',{action:'reset'})
    await send('reset','新的讨论。')
    await send('find','回查旧稿的费用拆分。')
    assert.equal(step,3)
    await send('setting','关闭工作区的项目约定。')
    assert.equal(step,4)
    const { readFileSync } = await import('node:fs')
    assert.equal(JSON.parse(readFileSync(resolve(host.root,'config.json'),'utf8')).assistantMemory.use,false)
    console.log('PASS public history, reset, restart, exact range, deferred query', frames.map(r=>r.names.length))
  } finally { await host.close() }
  run.json('request-tools.json',frames.map(frame => frame.names))
  run.complete(['nine-turn-correction','4000-and-4001-character-drafts','temporary-tool-declarations','restart-keeps-history',
    'explicit-conversation-reset','versioned-grep-read-range','native-setting-idempotent-readback'], ['Paid inference and blind output comparison'])
})
