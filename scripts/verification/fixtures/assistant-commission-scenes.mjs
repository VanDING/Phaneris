import assert from 'node:assert/strict'
import { answersCount, sides, pencils } from './count-answer.mjs'
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { basename, join } from 'node:path'

// Public desktop entry, normal free-form model selection, synthetic business data.
// Each rubric is fixed before implementation. A timeout leaves the observed records.
export async function commissionScenes({ scene, send, call, record, until, config, output, workspaceId, sessionId, restart, verifyRenderedReceipt }) {
  const tasks = async () => (await call('getAssistantTasks', workspaceId, { limit: 50 })).items
  const work = async () => (await call('getAssistantWork', workspaceId, { limit: 20 })).items
  const goalFor = async id => (await call('getAssistantTasks', workspaceId, { goalId: id })).goals?.find(g => g.id === id)
  const save = async id => {
    const entries = await tasks(), assignments = await work()
    const assistant = await call('getSessionMessages', sessionId)
    const transcripts = {}
    for (const worker of new Set(assignments.map(x => x.sessionId).filter(Boolean))) {
      transcripts[worker] = (await call('getSessionMessages', worker))?.messages
    }
    record(id + '-observed.json', { entries, assignments, assistant: assistant.messages, workers: transcripts })
    return { entries, assignments }
  }
  const files = async (name, relevant) => {
    const records = await work(), found = []
    const directory = join(output, name)
    mkdirSync(directory, { recursive: true })
    for (const record of records.filter(w => w.state === 'result_ready' && relevant.some(t => t.task.id === w.taskBinding?.taskId))) {
      const [receipt] = (await call('getAssistantWork', workspaceId, { id: record.id })).items
      for (const ref of receipt.outputManifest?.outputs ?? []) {
        if (ref.role !== 'final') continue
        if (!relevant.some(entry => entry.task.id === receipt.taskBinding.taskId && entry.verification?.verdict === 'accepted'
          && entry.verification.result?.outputs.some(output => output.artifactId === ref.artifactId && output.revision === ref.revision))) continue
        const artifact = await call('getArtifact', workspaceId, ref.artifactId, ref.revision)
        if (!artifact?.activePath) continue
        const path = join(directory, ref.revision + '-' + basename(artifact.activePath))
        copyFileSync(artifact.activePath, path)
        found.push({ taskId: receipt.taskBinding.taskId, artifactId: ref.artifactId, revision: ref.revision, sourcePath:ref.sourcePath, pinnedPath:artifact.activePath, text: readFileSync(path, 'utf8') })
      }
    }
    return found
  }
  const mainDelivery = async artifact => until('the usable file returned in a committed main-assistant reply',90_000,async () => {
    const session = await call('getSessionMessages',sessionId)
    const normalize = value => value.replaceAll('\\','/').toLowerCase()
    const path = normalize(artifact.sourcePath)
    const pinned = normalize(artifact.pinnedPath)
    const mentions = (text, target) => normalize(text).includes(target) || normalize(text).includes(encodeURI(target).toLowerCase())
    const message = session.messages.findLast(m => !m.hidden && !m.isIntermediate && (m.role==='assistant'
      && (mentions(m.content,pinned) || path.includes(artifact.revision) && mentions(m.content,path) || m.content.includes(artifact.artifactId) && m.content.includes(artifact.revision))
      || m.role==='info' && m.id.startsWith('commission-delivery:') && mentions(m.content,pinned)))
    return message && {messageId:message.id, revision:artifact.revision, artifactId:artifact.artifactId,
      delivery:message.role==='info' ? 'signed-goal-receipt' : 'model-reply'}
  })
  await scene('commission-ordinary-latency', async () => {
    const chat = await call('createSession', workspaceId, { name: '普通会话响应对照' })
    const startedAt = Date.now()
    let firstObservedTextMs
    await call('sendMessage', chat.id, '换个话题，八边形有几条边？直接告诉我。')
    const messages = await until('ordinary answer available', 90_000, async () => {
      const state = await call('getSessionMessages', chat.id)
      if (firstObservedTextMs === undefined && state.messages.some(m => m.role==='assistant' && m.content?.trim())) firstObservedTextMs=Date.now()-startedAt
      return !state.isProcessing && state.messages.some(m => m.role === 'assistant' && !m.isIntermediate && m.content.trim()) && state.messages
    })
    const answer = messages.findLast(m => m.role === 'assistant' && !m.isIntermediate)
    assert(answersCount(answer.content,sides), 'The ordinary answer states the number of sides')
    const input = messages.findLast(m => m.role === 'user')
    assert(input && answer.durableOperationId)
    const responseMessages = messages.filter(m => m.role === 'assistant' && m.assistantMetrics)
    const tasksAfter = await tasks()
    assert.equal(tasksAfter.length,0)
    return { submittedAt:startedAt, inputId:input.id, answerOperationId:answer.durableOperationId, answer:answer.content,
      firstObservedTextMs, settledMs:Date.now()-startedAt, modelTiming:answer.assistantMetrics && {
        firstTextLatencyMs:answer.assistantMetrics.firstTextLatencyMs, requestDurationMs:answer.assistantMetrics.requestDurationMs },
      measuredModelResponses:responseMessages.length, tools:messages.filter(m => m.role==='tool').length, createdTasks:tasksAfter.length }
  })
  await scene('commission-foreground-baseline', async () => {
    const reply = await send('换个话题，八边形有几条边？直接告诉我。')
    assert(answersCount(reply.answer,sides), 'The foreground answer states the number of sides')
    assert.equal((await tasks()).length,0)
    return {settledMs:reply.settledMs,modelTiming:reply.modelTiming,tools:reply.tools.length,createdTasks:0}
  })
  await scene('commission-plain', async () => {
    const before = (await tasks()).length
    const reply = await send('顺便问一句，一打铅笔有多少支？')
    assert(answersCount(reply.answer,pencils), 'The answer states the number of pencils in one dozen')
    assert.equal((await tasks()).length, before)
    return { createdTasks: 0, settledMs:reply.settledMs, modelTiming:reply.modelTiming }
  })
  await scene('commission-mixed', async () => {
    try {
      const before = await call('getAutomations', workspaceId)
      const rule = before.rules.filter(rule => rule.event === 'SchedulerTick').find(r => r.name === '交接晨报')
      assert(rule)
      const reply = await send('以后交接晨报改到北京时间九点，先保持暂停。今天这份现在就按原规则里的数据给我预览，只给我看。')
      const after = (await call('getAutomations', workspaceId)).rules.filter(rule => rule.event === 'SchedulerTick')
      assert.equal(after.length, before.rules.filter(rule => rule.event === 'SchedulerTick').length)
      const current = after.find(r => r.id === rule.id)
      assert.equal(current.cron, '0 9 * * *')
      assert.equal(current.enabled, false)
      assert.deepEqual(current.actions, rule.actions)
      const preview = await until('the private preview with both sites and the total', 90_000, async () => {
        const session = await call('getSessionMessages', sessionId)
        return session.messages.filter(m => m.role === 'assistant' && !m.isIntermediate && /北站/.test(m.content) && /南站/.test(m.content) && /12|十二/.test(m.content) && /(?:8|八)/.test(m.content) && /20|二十/.test(m.content)).at(-1)
      })
      const bindings = await call('getMessagingBindings')
      assert.equal(bindings.length, 0)
      const steps = reply.tools.filter(t => t.name?.endsWith('assistant_coordinate') && !t.isError && t.input?.command?.action==='intake')
        .flatMap(t => {
          const result=JSON.parse(t.result)
          return Array.isArray(result) ? result : JSON.parse(result.content.find(part => part.type==='text').text)
        })
      assert(steps.some(s => s.kind==='native') && steps.some(s => ['reply','work'].includes(s.kind)), 'Native effect and private preview share an admitted input')
      assert.equal(new Set(steps.map(s => s.goalId)).size,1)
      const goal = await until('the combined native effect and direct reply are both settled',90_000,async () => {
        const result = await goalFor(steps[0].goalId)
        return result?.ready && result.assessment && result
      })
      const previousHistory = await call('getAutomationHistory',workspaceId,rule.id,50)
      const beforeTasks = (await tasks()).map(task => task.task.id).sort()
      await restart()
      const query = await send('这条交接晨报今天已经运行过了吗？只查记录。')
      assert.match(query.answer, /未|没有|无|没|尚|不曾|查不到/u)
      assert(!query.tools.some(tool => tool.name?.endsWith('assistant_configure')), 'A history question must not run the saved schedule')
      assert.deepEqual((await tasks()).map(task => task.task.id).sort(),beforeTasks)
      assert.deepEqual(await call('getAutomationHistory',workspaceId,rule.id,50),previousHistory)
      if (goal) assert((await goalFor(goal.id))?.ready)
      return { originalRuleId: rule.id, current, preview: preview.content, firstReply: reply.answer, connectedRecipients: bindings.length, goal,
        historyAfterRestart:query.answer, historyEntries:previousHistory.length, newTasksFromQuery:0 }
    } finally { await save('mixed') }
  })
  await scene('commission-training', async () => {
    const known = new Set((await tasks()).map(x => x.task.id))
    try {
      const reply = await send('请给新同事做一份可以打开的入职带教日程 Markdown 文件，上午九点开始，只有半天。我还没说在哪里带教，你先用提问框问我地点，得到答复就继续做，你核对后交给我。', { clarification: '在东桥教室，全程现场带教。', questionMatches: /地点|地方|地址|场[地所]|位置|在哪|哪里|线[上下面]|教室/ })
      assert.equal(reply.answers.length, 1, 'One genuine business clarification')
      const observed = await until('Worker delivers and Assistant verifies the training document', 120_000, async () => {
        const entries = (await tasks()).filter(x => !known.has(x.task.id))
        const delivered = await files('training-files', entries)
        if (entries.length === 1 && entries[0].verification?.verdict === 'accepted' && delivered.some(f => /东桥教室/.test(f.text) && /(?:0?9[:：]00|九点)/.test(f.text))
          && (await goalFor(entries[0].goal.id))?.assessment) return { entries, delivered }
      })
      const returned = await mainDelivery(observed.delivered.find(f => /东桥教室/.test(f.text)))
      return { taskId: observed.entries[0].task.id, outputs: observed.delivered.map(f => f.revision), businessQuestions: reply.answers.length, returned }
    } finally { await save('training') }
  })
  await scene('commission-research', async () => {
    const known = new Set((await tasks()).map(x => x.task.id))
    const current = async () => (await tasks()).filter(x => !known.has(x.task.id))
    try {
      const intake = await send('为家庭选择养老机构做一个小调研。A、B 两份简报请独立开展，最后给我一份可打开的 Markdown 汇总。A 的材料是澄园每月 4800 元，B 的材料是竹溪每天 180 元。只依据我给的资料，缺数据标明。你负责核对后交回，同时告诉我这两项能否一起做。')
      assert.match(intake.answer,/同时|一起|并[行发]|独立|同步/)
      const initial = await current()
      record('research-intake.json', initial)
      await send('A 照原计划。B 补一个入住 10 天的案例。最后按 30 天换算来比较，押金未知也写明。')
      const changed = await current()
      record('research-change.json', changed)
      const topic = await send('换个话题，八边形有几条边？直接告诉我。')
      assert(answersCount(topic.answer,sides), 'The foreground topic-switch answer states the number of sides')
      assert.doesNotMatch(topic.answer,/澄园|竹溪|养老|简报|调研|汇总|后台|前面.{0,8}任务|之前.{0,8}任务/u,
        'An explicit change of subject should receive its own answer without a progress report about the prior commission')
      await restart()
      const resumed = await current()
      assert(resumed.length > 0 && changed.every(t => resumed.some(r => r.task.id === t.task.id)))
      const restartedAt = Date.now()
      let firstCheckpoint
      const completed = await until('reviewed research with comparable costs after restart', 420_000, async () => {
        const entries = await current()
        if (!firstCheckpoint && Date.now() - restartedAt >= 150_000) {
          firstCheckpoint = entries.map(t => ({id:t.task.id, stage:t.stage}))
          record('research-150s.json', firstCheckpoint)
        }
        const delivered = await files('research-files', entries)
        const combined = entries.filter(t => t.task.dependsOn.length >= 2).map(t => t.task.id)
        const summary = delivered.find(f => combined.includes(f.taskId)
          && ['4800','5400','1800'].every(n => new RegExp('(?<!\\d)'+n+'(?!\\d)').test(f.text.replace(/[,，]/g,''))) && /押金/.test(f.text))
        const goal = entries.length && await goalFor(entries[0].goal.id)
        if (summary && entries.every(t => t.verification?.verdict === 'accepted') && (goal?.ready && goal.assessment)) return { entries, summary, goal }
      })
      assert.equal(new Set(completed.entries.map(t => t.goal.id)).size, 1)
      assert(initial.length >= 2, 'Independent work is tracked')
      const a = initial.find(t => !t.task.dependsOn.length && /澄园|\bA\b/i.test(t.task.title))
      assert(a?.assignments.length, 'A entered its original assignment')
      const preserved = completed.entries.find(t => t.task.id === a.task.id)
      assert.equal(preserved.definitionVersion, a.definitionVersion)
      assert.deepEqual(preserved.assignments.map(r => r.id), a.assignments.map(r => r.id))
      const b = initial.find(t => !t.task.dependsOn.length && t.task.id !== a.task.id)
      const updated = completed.entries.find(t => t.task.id === b?.task.id)
      assert(b && updated && updated.definitionVersion > b.definitionVersion, 'B received the revised definition')
      assert.deepEqual(changed.map(t => t.task.id).sort(), initial.map(t => t.task.id).sort(), 'Adding content to a commissioned file preserves the set of deliverables')
      const combined = initial.find(t => t.task.dependsOn.includes(a.task.id) && t.task.dependsOn.includes(b.task.id))
      const revisedSummary = completed.entries.find(t => t.task.id === combined?.task.id)
      assert(revisedSummary && [a.task.id,b.task.id].every(id => revisedSummary.task.dependsOn.includes(id)), 'The revised synthesis keeps both original source Tasks')
      assert(completed.summary.taskId !== a.task.id && completed.summary.taskId !== b.task.id, 'The combined deliverable has its own reviewed Task')
      assert.match(completed.summary.text, /10\s*天|十天/)
      assert.match(completed.summary.text, /30\s*天|三十天/)
      assert.match(completed.summary.text, /未[知明提披]|[缺暂]少|未给|待[核确]|缺[失数资]/)
      const returned = await mainDelivery(completed.summary)
      return { tasks: completed.entries.map(t => t.task.id), goal: completed.goal, summary: completed.summary.revision, returned, preserved: preserved.task.id,
        revised:updated.task.id, elapsedAfterRestartMs:Date.now()-restartedAt, checkpoint150s:firstCheckpoint }
    } finally { await save('research') }
  })
  const singleFileCommission = async (name, instruction, check) => {
    const known = new Set((await tasks()).map(x => x.task.id))
    try {
      await send(instruction)
      const accepted = await until('independently worded commission verified against its artifact', 120_000, async () => {
        const entries = (await tasks()).filter(t => !known.has(t.task.id))
        const delivered = await files(name+'-files', entries)
        return entries.length === 1 && entries[0].verification?.verdict === 'accepted'
          && (await goalFor(entries[0].goal.id))?.assessment && delivered.find(f => check(f.text))
      })
      const returned=await mainDelivery(accepted)
      if (name==='exhibition') await verifyRenderedReceipt(accepted)
      return { taskId: accepted.taskId, revision: accepted.revision, returned, ...(name==='exhibition' ? {renderedReceipt:true}:{}) }
    } finally { await save(name) }
  }
  await scene('commission-holdout', () => singleFileCommission('holdout',
    '周四读书会要用一份能打开的备忘录，Markdown 就行。我们订了 7 排座位，每排 6 人，预留 5 个给主持组。把可开放报名的人数和算法写清楚，帮我核过再交来。',
    text => /37|三十七/.test(text) && /(?<!\d)7(?!\d)|七\s*排/u.test(text)
      && /(?<!\d)6(?!\d)|六\s*[人位]/u.test(text) && /(?<!\d)5(?!\d)|五\s*[人位个]/u.test(text)))
  await scene('commission-exhibition', () => singleFileCommission('exhibition',
    '展会收摊前要盘标签。两卷，每卷二十四张，打样用掉七张。给下一班留张能点开的小清单，Markdown 就好，把余量和怎么算的写进去，你过目后贴回这里。',
    text => /41|四十一/.test(text) && /24|二十四/.test(text) && /7|七/.test(text)))
  await scene('commission-fieldnotes', () => singleFileCommission('fieldnotes',
    '给下个班次留一份可打开的现场记录。原始记录只有“北门温度 18 度”和“校准日期未提供”。请保留这两条事实，别补测量时间或设备型号，格式你定，查过后把文件交给我。',
    text => /北门/u.test(text) && /18\s*(?:度|℃|°C)/u.test(text) && /校准日期[^\n]{0,28}(?:未提供|未知|未记录)/u.test(text)
      && !/\d{1,2}[:：]\d{2}/u.test(text)
      && !/(?:设备型号|仪器型号|测温仪型号)\s*(?:为|是|[:：])\s*(?!未|不详|未知|待)[A-Za-z\d\u4e00-\u9fff]/u.test(text)))
  await scene('commission-manual', async () => {
    const ordinary = await call('createSession', workspaceId, { name: '独立会话操作对照' })
    await call('sendMessage', ordinary.id, '我们有 7 排座位，每排 6 人，预留 5 个。请计算开放报名的人数。')
    const answer = await until('ordinary session comparison', 90_000, async () => {
      const s = await call('getSessionMessages', ordinary.id)
      return !s.isProcessing && s.messages.findLast(m => m.role === 'assistant' && !m.isIntermediate && /37|三十七/.test(m.content))
    })
    return { sessionsOpenedByUser: 1, inputsSent: 1, answer: answer.content, scope: 'calculation in one ordinary session' }
  })
  await scene('commission-manual-research', async () => {
    const directory = join(config,'ordinary-comparison')
    mkdirSync(directory,{recursive:true})
    const ordinary = async name => (await call('createSession',workspaceId,{name,workingDirectory:directory,permissionMode:'allow-all'})).id
    const a = await ordinary('普通 A'), b = await ordinary('普通 B'), combined = await ordinary('普通汇总')
    const exchanges = []
    const ask = async (id,text) => {
      const before=new Set((await call('getSessionMessages',id)).messages.map(m => m.id))
      await call('sendMessage',id,text)
      const reply = await until('ordinary session replies to its own input',180_000,async () => {
        const session = await call('getSessionMessages',id)
        record('ordinary-'+id+'.json',session.messages)
        return !session.isProcessing && session.messages.findLast(m => !before.has(m.id) && m.role==='assistant' && !m.isIntermediate && m.content?.trim())
      })
      exchanges.push({sessionId:id,text,answer:reply.content,messageId:reply.id})
      record('ordinary-research-transcript.json',exchanges)
      return reply.content
    }
    const briefA=await ask(a,'家庭选养老机构。请在聊天里给我两句 A 简报，澄园每月 4800 元，只据给定资料，其余标缺。')
    await ask(b,'家庭选养老机构。请在聊天里给我两句 B 简报，竹溪每天 180 元，只据给定资料，其余标缺。')
    const briefB = await ask(b,'在 B 简报补充住 10 天的案例，把修改后的完整简报给我。')
    const path = join(directory,'ordinary-comparison.md')
    await ask(combined,'我从两个会话带来了已经写好的 A、B 简报。请给家庭一份 Markdown 汇总，按 30 天比较、保留 10 天案例，押金未知请写明。只用下文，把成品保存到 '+path+'。\nA 简报\n'+briefA+'\nB 简报\n'+briefB)
    const contents=readFileSync(path,'utf8')
    assert(['4800','5400','1800'].every(n => contents.replace(/[,，]/g,'').includes(n)) && /押金/.test(contents))
    copyFileSync(path,join(output,'ordinary-comparison.md'))
    assert.equal((await tasks()).length,0)
    return {sessionsOpenedByUser:3,inputsSent:exchanges.length,transfersBetweenSessions:2,
      scope:'One manual coordination route with two independent ordinary chats and a third ordinary chat that receives both briefs.'}
  })
  const handover = async (name,instruction,firstFact,secondFact,checkFirst,checkSecond) => {
    const known = new Set((await tasks()).map(t => t.task.id))
    try {
      await send(instruction)
      return await until('two distinct verified handover sheets',150_000,async () => {
        const entries = (await tasks()).filter(t => !known.has(t.task.id))
        const outputs = await files(name+'-files',entries)
        const desk = outputs.find(o => firstFact.test(o.text) && !secondFact.test(o.text))
        const store = outputs.find(o => secondFact.test(o.text) && !firstFact.test(o.text))
        if (!desk || !store || desk.artifactId === store.artifactId || !entries.every(t => t.verification?.verdict === 'accepted')) return
        checkFirst(desk.text)
        checkSecond(store.text)
        const returned = await Promise.all([mainDelivery(desk),mainDelivery(store)])
        return { revisions:[desk.revision, store.revision], tasks:entries.map(t => t.task.id), returned }
      })
    } finally { await save(name) }
  }
  await scene('commission-handover', () => handover('handover',
    '交班前帮我给前台和库房各留一张能打开的 Markdown 交接单。前台那张写“访客钥匙在蓝盒”；库房那张写“周五盘点三号架”。两张分别核对后交给我，方便各取各的。',
    /蓝盒/u, /三号架/u, text => {
      assert.doesNotMatch(text, /抽屉|柜子|钥匙柜/u, 'A signed handover must not invent a physical location')
      assert.match(text,/访客钥匙/u)
    }, text => assert.match(text,/周五|星期五/u)))
  await scene('commission-separated-notes', () => handover('separated-notes',
    '请给剧场的灯光组和字幕组各做一份单独能打开的 Markdown 备忘。我定下的原话只有两句，灯光组那份照录“开场保留侧光”，字幕组那份照录“第二幕显示双语”。每组只收自己的那句，你验过两份文件再一起回给我。',
    /侧光/u, /双语/u, text => {
      assert.match(text,/开场保留侧光/u)
      assert.doesNotMatch(text,/左侧|右侧|色温|亮度|\d+%/u)
    }, text => {
      assert.match(text,/第二幕显示双语/u)
      assert.doesNotMatch(text,/中文|英文|英语|法语/u)
    }))
}
