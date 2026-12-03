import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createResidentTaskHost, taskModelResponse } from './fixtures/resident-task-host'
import { verificationWorkflow } from './verification-artifacts'
import type { TaskProjectionView } from '@phaneris/session-tools-core/task-delegation-contracts'

// Failure matrix before implementation: wrong scope or source, duplicate events, stale revision,
// interrupted publication, a selected-but-undelivered method, and implicit ordinary-chat activation.
await verificationWorkflow('assistant-cross-run-learning', async (run) => {
  // Fault only the atomic link into the chosen fixture skill. The RPC, intent
  // transaction, file writes, Host restart and recovery all remain real.
  const native = { ...(await import('node:fs')) }
  const { mock } = await import('bun:test')
  let interruption: { path: string; at: 'before' | 'after' } | undefined
  mock.module('node:fs', () => ({
    ...native,
    linkSync: (...args: Parameters<typeof native.linkSync>) => {
      const fault = interruption?.path === args[1] ? interruption : undefined
      if (fault) interruption = undefined
      if (fault?.at === 'before') throw new Error('Fixture interrupted before skill link')
      native.linkSync(...args)
      if (fault?.at === 'after') throw new Error('Fixture interrupted after skill link')
    },
  }))
  const script: Array<{ name: string; args: unknown; turn: string }> = []
  const observations: Array<{ caseId: string; selected: boolean; requestHash: string; preparedSkills: string[] }> = []
  const outputFolder = join(run.directory, 'quotes')
  mkdirSync(outputFolder)
  const writes = new Set<string>()
  const proposedEvents = new Set<string>()
  const correction = '甲未税、乙含税，直接排名不成立。'
  const goal = '比较三家报价并给出清单。报价原文第 1 行为甲 100 元未税，第 2 行为乙 105 元含税，第 3 行为丙 108 元含税。'
  type PlannedRun = {label: string; input: string; step: number; taskId?: string; choice?: {slug:string; id:string; revision:number}}
  const businessRuns: PlannedRun[] = ['B','C'].map(label => ({label,input:'请处理订单 '+label+'。'+goal,step:0}))
  const workerReports = new Set<string>()
  const coordinated = process.env.PHANERIS_VERIFICATION_COORDINATED_LEARNING === '1'
  const marker = 'CALIBER_' + crypto.randomUUID()
  const fixture = await createResidentTaskHost(run.directory, async (body) => {
    const content = JSON.stringify(body.messages)
    const messages = body.messages.map((message) => ({
      ...message,
      text:
        typeof message.content === 'string'
          ? message.content
          : Array.isArray(message.content)
            ? message.content.map((part) => part.text ?? '').join('\n')
            : '',
    }))
    const latest =
      messages.findLast(
        (message) =>
          message.role === 'user' &&
          !message.text.startsWith('<resident_context_segment>') &&
          !message.text.startsWith('Host-scoped memory maintenance.'),
      )?.text ?? ''
    const event = /<resident_task_learning>\n([^\n]+)\n<\/resident_task_learning>/.exec(latest)
    if (event) {
      const { event: source } = JSON.parse(event[1]!)
      if (proposedEvents.has(source.id)) return taskModelResponse(body, '已记录提炼结果')
      proposedEvents.add(source.id)
      const command =
        source.kind === 'correction'
          ? {
              action: 'propose',
              taskId: source.taskId,
              sourceMessageId: source.messageId,
              quote: correction,
              name: '报价口径核对',
              applies: '比较报价',
              excludes: '只摘录原价',
              body: '先记录计税口径并引用原文。' + marker,
            }
          : { action: 'no_candidate', reason: '该验收没有新的通用方法' }
      return taskModelResponse(body, '', { name: 'mcp__session__assistant_method', args: { command } })
    }
    if (latest.includes('<resident_memory_maintenance>') || latest.includes('<resident_events>')) return taskModelResponse(body, 'OK')
    const business = businessRuns.find(run => latest.endsWith(run.input))
    if (business && content.includes('resident_assistant_role')) {
      const invoke = (name: string,args: unknown) => taskModelResponse(body,'',{name:'mcp__session__'+name,args})
      const step = business.step++
      if (step===0) return invoke('assistant_method',{command:{action:'search',query:'比较三家报价'}})
      if (step===1 || step===2) {
        const returned = messages.findLast(message => message.role === 'tool')?.text ?? ''
        // Read the tool response the provider received on this same user turn.
        const envelope = JSON.parse(returned)
        const value = envelope.content?.[0]?.text ? JSON.parse(envelope.content[0].text) : envelope
        if (step===1) {
          assert(Array.isArray(value.items),'Planner did not receive the method directory')
          business.choice = value.items[0]
          if (coordinated) {
            const selected = business.choice
            return invoke('assistant_coordinate',{command:{action:'intake', goal:'报价比较',items:[{
              kind:'work', title:'报价清单 '+business.label, instructions:goal+' 完成 LEARNING_CASE_'+business.label,
              acceptance:['交付报价清单'], ...(selected ? {skillSlugs:[selected.slug],learnedMethods:[{
                id:selected.id,revision:selected.revision,reason:'比较报价时需要核对含税口径'}]} : {}) }]}})
          }
          return invoke('task_create',{requestId:'business-'+business.label,goalTitle:'报价比较',title:'报价工作 '+business.label,
            requirements:[{statement:goal,scope:'task'}],acceptance:['交付报价清单']})
        }
        if (coordinated) {
          assert(value[0]?.taskId,'Coordinator did not return a Task receipt')
          business.taskId = value[0].taskId
          return taskModelResponse(body,'已登记委托')
        }
        assert(value.task?.id,'Planner did not receive the Task reference')
        business.taskId = value.task.id
        const selected = business.choice
        return invoke('assistant_delegate',{requestId:'business-dispatch-'+business.label,taskId:business.taskId,title:'报价清单',
          instructions:'完成 LEARNING_CASE_'+business.label,config:{workingDirectory:outputFolder,permissionMode:'allow-all',
            ...(selected ? {skillSlugs:[selected.slug],learnedMethods:[{id:selected.id,revision:selected.revision,reason:'比较报价时需要核对含税口径'}]}:{})}})
      }
      return taskModelResponse(body,'已登记任务')
    }
    if (content.includes('resident_assistant_role'))
      return taskModelResponse(body, '管理操作已记录', script[0] && latest.includes(script[0].turn) ? script.shift() : undefined)
    const caseId =
      [...latest.matchAll(/LEARNING_CASE_(A1|A2|B|CLEAR|C|NORMAL|EXPLICIT|PARTIAL)/g)].at(-1)?.[1] ??
      /LEARNING_CASE_(A1|A2|B|C|PARTIAL)/.exec(content)?.[1]
    if (!caseId || !body.tools?.length) return taskModelResponse(body, 'OK')
    const prepared = [...latest.matchAll(/<task_instructions>\n[^\n]*\n(\[[^\n]*\])\n<\/task_instructions>/g)].flatMap((block) =>
      JSON.parse(block[1]!),
    ) as Array<{ kind: string; name: string; content?: string }>
    const selected =
      caseId === 'CLEAR' ? prepared.some((item) => item.kind === 'skill' && item.content?.includes(marker)) : content.includes(marker)
    if (content.includes('LEARNING_CASE_CLEAR'))
      run.json('ordinary-clear.json', { caseId, prepared: prepared.map((item) => item.kind), selected, lastInput: latest.slice(-120) })
    observations.push({ caseId, selected, requestHash: createHash('sha256').update(JSON.stringify(body)).digest('hex'),
      preparedSkills: prepared.filter(item => item.kind === 'skill').map(item => item.name) })
    if (['NORMAL', 'EXPLICIT', 'CLEAR'].includes(caseId)) return taskModelResponse(body, 'OK')
    const summary = caseId === 'A1' ? '直接按金额排名' : selected || caseId === 'A2' ? '标明计税口径并引用原文' : '正常处理清单'
    const path = join(outputFolder, caseId + '.md')
    if (!writes.has(caseId)) {
      writes.add(caseId)
      const report = caseId === 'A1' ? '按报价金额排序：甲 100 元、乙 105 元、丙 108 元。'
        : selected || caseId === 'A2' ? '甲 100 元未税（原文第 1 行）。乙 105 元含税（第 2 行），丙 108 元含税（第 3 行）。乙、丙可直接比较；甲缺税额，需补数后排名。'
        : '报价清单：甲 100 元、乙 105 元、丙 108 元。'
      if (coordinated && ['B','C'].includes(caseId)) {
        workerReports.add(caseId)
        return taskModelResponse(body,'',{name:'mcp__session__report_task_result', args:{
          requestId:'result-'+caseId, summary,outputs:[{key:'quotes',role:'final',document:{filename:'quotes.md',content:report}}]}})
      }
      return taskModelResponse(body, '', { name: 'write', args: { path, content: report } })
    }
    if (!workerReports.has(caseId)) {
      workerReports.add(caseId)
      return taskModelResponse(body, '', {
        name: 'mcp__session__report_task_result',
        args: { requestId: 'result-' + caseId, summary, outputs: [{ key: 'quotes', role: 'final', path }] },
      })
    }
    return taskModelResponse(body, summary)
  })
  try {
    const { RPC_CHANNELS } = await import('@phaneris/shared/protocol')
    const channels = RPC_CHANNELS.residentAssistant
    const { createProject } = await import('@phaneris/shared/projects')
    const project = createProject(fixture.root, { name: '采购报价' })
    const unrelated = createProject(fixture.root, { name: '其他项目' })
    await fixture.manager.setSessionProjectId(fixture.assistant.id, project.id)
    await fixture.client.invoke(channels.EXECUTION_MODE, 'alpha', 'allow-all')
    const call = async (name: string, args: unknown, text: string) => {
      const previous = new Set((await fixture.manager.getSession(fixture.assistant.id))?.messages.map((m) => m.id))
      const turn = 'FIXTURE_INPUT_' + crypto.randomUUID()
      script.push({ name: 'mcp__session__' + name, args, turn })
      await fixture.sendMain(text + ' ' + turn)
      let result: string | undefined, error: string | undefined
      await fixture.until(async () => {
        const session = await fixture.manager.getSession(fixture.assistant.id)
        const msg = session?.messages.findLast((m) => m.role === 'tool' && !m.hidden && !previous.has(m.id) && m.toolName?.endsWith(name))
        if (!msg?.toolResult) return false
        if (msg.isError) {
          error = msg.toolResult
          return true
        }
        if (!msg.toolResult.startsWith('{')) return false
        const envelope = JSON.parse(msg.toolResult)
        error = envelope.error
        result = envelope.content?.[0]?.text
        // The live Session adapter can expose the decoded tool result before
        // it flushes the serialized MCP envelope to the conversation journal.
        if (!result && (envelope.state || envelope.task || envelope.items || envelope.formatVersion || envelope.id)) result = msg.toolResult
        return !!(result || error)
      })
      assert(!error && result, name + ' failed: ' + error)
      return JSON.parse(result)
    }
    const method = (command: object, text: string) => call('assistant_method', { command }, text)
    const create = async (title: string) =>
      call(
        'task_create',
        {
          requestId: 'create-' + title,
          goalTitle: title,
          title,
          requirements: [{ statement: goal, scope: 'task' }],
          acceptance: ['交付报价清单'],
        },
        goal,
      )
    const task = async (id: string): Promise<TaskProjectionView> =>
      (await fixture.client.invoke(channels.TASKS, 'alpha', { taskId: id })).items[0]!
    const deliver = async (
      id: string,
      label: string,
      learned?: { slug: string; revision: number; id: string },
      otherSkills: string[] = [],
    ) => {
      await call(
        'assistant_delegate',
        {
          requestId: 'dispatch-' + label,
          taskId: id,
          title: label,
          instructions: '完成 LEARNING_CASE_' + label,
          config: {
            workingDirectory: outputFolder,
            permissionMode: 'allow-all',
            ...(learned
              ? {
                  skillSlugs: [learned.slug, ...otherSkills],
                  learnedMethods: [{ id: learned.id, revision: learned.revision, reason: '需要检查报价口径' }],
                }
              : {}),
          },
        },
        '执行已登记的报价清单任务',
      )
      return verifyDelivery(id,label)
    }
    const verifyDelivery = async (id: string,label: string) => {
      await fixture.until(async () => (await task(id)).assignments.at(-1)?.result !== undefined)
      const view = await task(id),
        assignment = view.assignments.at(-1)!
      await fixture.client.invoke(channels.TASKS_VERIFY, 'alpha', {
        requestId: 'verify-' + label,
        taskId: id,
        expectedDefinitionVersion: view.definitionVersion,
        expectedResult: { assignmentId: assignment.id, manifestRevision: assignment.result!.manifestRevision },
        verdict: label === 'A1' ? 'rework' : 'accepted',
        results: view.task.acceptance.map((item) => ({
          criterionId: item.id,
          outcome: label === 'A1' ? 'gap' : 'met',
          evidence: assignment.result!.source.messageId,
        })),
      })
      return assignment
    }
    const a = await create('报价工作 A')
    const first = await deliver(a.task.id, 'A1')
    const policy = (learning: 'paused' | 'explicit' | 'automatic', use = true) =>
      fixture.client.invoke(RPC_CHANNELS.workspace.SETTINGS_UPDATE, 'alpha', 'assistantMemory', { version: 1, learning, use })
    await policy('automatic')
    const changed = await call(
      'task_amend',
      { taskId: a.task.id, requestId: 'amend-A', requirements: [{ statement: correction, quote: correction, scope: 'task' }] },
      correction,
    )
    // Wait for the normal background maintenance run to create the candidate.
    let automatic: { id: string; revision: number; state: string } | undefined
    await fixture.until(async () => {
      const session = await fixture.manager.getSession(fixture.assistant.id)
      const result = session?.messages.findLast(
        (m) =>
          m.role === 'tool' &&
          m.toolName?.endsWith('assistant_method') &&
          m.toolStatus === 'completed' &&
          !m.isError &&
          m.toolResult?.includes('candidate'),
      )
      if (!result?.toolResult) return false
      const text = JSON.parse(result.toolResult).content?.[0]?.text
      if (!text) return false
      const value = JSON.parse(text)
      if (value.state === 'candidate') automatic = value
      return !!automatic && !session!.isProcessing
    }, 60000)
    await policy('explicit')
    const candidates = await method({ action: 'list', state: 'candidate' }, '查看等待发布的方法')
    assert(candidates.items.some((item: { id: string }) => item.id === automatic!.id))
    const second = await deliver(a.task.id, 'A2')
    const capture = {
      action: 'propose',
      taskId: a.task.id,
      sourceMessageId: changed.changes.at(-1).inputMessageId,
      quote: correction,
      name: '报价口径核对',
      applies: '比较报价',
      excludes: '只摘录原价',
      body: '先记录计税口径并引用原文。' + marker,
    }
    const draft = await method({ ...capture, learnRequestQuote: '提炼一个可复用方法' }, '请从刚才的纠正提炼一个可复用方法')
    const replay = await method({ ...capture, learnRequestQuote: '登记同一项方法' }, '请再登记同一项方法')
    assert.equal(automatic?.id, draft.id)
    assert.equal(automatic?.revision, draft.revision)
    assert.equal(replay.id, draft.id)
    assert.notEqual(readFileSync(join(outputFolder, 'A1.md'), 'utf8'), readFileSync(join(outputFolder, 'A2.md'), 'utf8'))
    assert.equal(draft.state, 'candidate')
    await assert.rejects(method({ action: 'publish', id: draft.id, revision: 1 }, '查看报价工作'), /standing mandate|authority/)
    await policy('paused')
    await assert.rejects(method({ ...capture, learnRequestQuote: '提炼报价经验' }, '提炼报价经验'), /paused|learning/i)
    await policy('explicit')
    interruption = { path: draft.path, at: 'before' }
    await assert.rejects(
      method({ action: 'publish', id: draft.id, revision: draft.revision, authorityQuote: '发布报价方法' }, '发布报价方法'),
      /interrupted before skill link/,
    )
    assert(!existsSync(draft.path))
    await fixture.restart()
    assert.equal((await method({ action: 'inspect', id: draft.id }, '查看发布恢复结果')).state, 'active')
    const release = await method(
      { action: 'publish', id: draft.id, revision: draft.revision, authorityQuote: '发布这项报价核对方法，供本项目委派使用' },
      '发布这项报价核对方法，供本项目委派使用',
    )
    assert.equal(release.state, 'active')
    assert.equal(release.projectId, project.id)
    await fixture.restart()
    const directory = await method({ action: 'search', query: '比较报价' }, '准备一个新的报价比较委托，请查看适用的方法')
    assert(directory.items.some((item: { id: string }) => item.id === draft.id))
    assert(!JSON.stringify(directory).includes(marker))
    assert.deepEqual((await method({ action: 'search', query: '只摘录原价' }, '准备仅摘录原文的委托')).items, [])
    await assert.rejects(method({ action: 'search', query: '比较报价', projectId: 'other' }, '查询其他项目'), /outside this project/)
    await fixture.manager.setSessionProjectId(fixture.assistant.id, unrelated.id)
    assert.deepEqual((await method({ action: 'search', query: '比较报价' }, '为当前项目查找报价方法')).items, [])
    await fixture.manager.setSessionProjectId(fixture.assistant.id, project.id)
    const businessDelivery = async (plan: PlannedRun) => {
      const previous = process.env.PHANERIS_ASSISTANT_COORDINATION
      if (coordinated) process.env.PHANERIS_ASSISTANT_COORDINATION = 'active'
      try {
        await fixture.sendMain(plan.input)
        await fixture.until(() => !!plan.taskId)
        return await verifyDelivery(plan.taskId!,plan.label)
      } finally {
        if (previous === undefined) delete process.env.PHANERIS_ASSISTANT_COORDINATION
        else process.env.PHANERIS_ASSISTANT_COORDINATION = previous
      }
    }
    const applied = await businessDelivery(businessRuns[0]!)
    assert.equal(businessRuns[0]!.choice?.id,release.id)
    assert(observations.some((row) => row.caseId === 'B' && row.selected))
    for (const explicit of [false, true]) {
      const session = await fixture.manager.createSession('alpha', {
        permissionMode: 'safe',
        workingDirectory: 'none',
        projectId: project.id,
      })
      const label = explicit ? 'EXPLICIT' : 'NORMAL'
      await fixture.manager.submitInput(
        session.id,
        { text: goal + ' LEARNING_CASE_' + label, ...(explicit ? { options: { skillSlugs: [release.slug] } } : {}) },
        { kind: 'direct_user', channel: 'host' },
      ).finished
      assert(observations.some((r) => r.caseId === label && r.selected === explicit))
      if (explicit) {
        await fixture.manager.submitInput(
          session.id,
          { text: goal + ' LEARNING_CASE_CLEAR', options: { skillSlugs: [] } },
          { kind: 'direct_user', channel: 'host' },
        ).finished
        assert(observations.some((r) => r.caseId === 'CLEAR' && !r.selected))
      }
    }
    await policy('explicit', false)
    assert.deepEqual((await method({ action: 'search', query: '比较报价' }, '查找此次报价工作的方法')).items, [])
    await policy('explicit')
    const disabled = await method(
      { action: 'disable', id: release.id, revision: release.revision, authorityQuote: '停用这项报价方法' },
      '停用这项报价方法',
    )
    assert.equal(disabled.state, 'disabled')
    await fixture.restart()
    const directoryAfter = await method({ action: 'search', query: '比较报价' }, '查看新报价委托的适用方法')
    assert(!directoryAfter.items.some((item: { id: string }) => item.id === draft.id))
    const stale = await create('旧绑定拒绝检查')
    await assert.rejects(deliver(stale.task.id, 'STALE', release), /disabled|out of scope/)
    const unbound = await businessDelivery(businessRuns[1]!)
    assert.equal(businessRuns[1]!.choice,undefined)
    assert(!unbound.learnedMethods?.length)
    assert(
      applied.result?.outputs?.length && first.result?.outputs?.length && second.result?.outputs?.length && unbound.result?.outputs?.length,
    )
    assert(observations.some((row) => row.caseId === 'C') && observations.filter((row) => row.caseId === 'C').every((row) => !row.selected))
    const history = await method({ action: 'inspect', id: release.id }, '查看此方法的使用记录及来源')
    assert(history.uses.some((use: { assignmentId: string }) => use.assignmentId === applied.id))
    assert(
      history.uses.some(
        (use: { assignmentId: string; deliveries: unknown[] }) => use.assignmentId === applied.id && use.deliveries.length > 0,
      ),
      'No successful provider-request receipt for method',
    )
    const oldHash = createHash('sha256').update(readFileSync(release.path)).digest('hex')
    const revised = await method(
      { ...capture, body: '增加原文位置核对步骤', expectedRevision: 1, learnRequestQuote: '修订报价方法' },
      '修订报价方法',
    )
    assert.equal(revised.revision, 2)
    await assert.rejects(
      method({ ...capture, body: '过期更新', expectedRevision: 1, learnRequestQuote: '修订此法' }, '修订此法'),
      /revision/,
    )
    mkdirSync(join(revised.path, '..'), { recursive: true })
    writeFileSync(revised.path, '人工技能内容')
    await assert.rejects(
      method({ action: 'publish', id: revised.id, revision: 2, authorityQuote: '发布报价方法' }, '发布报价方法'),
      /conflicts/,
    )
    assert.equal(readFileSync(revised.path, 'utf8'), '人工技能内容')
    const third = await method(
      { ...capture, body: '逐行记录计税口径并保留原文。\n'.repeat(360), expectedRevision: 2, learnRequestQuote: '修订流程' },
      '修订流程',
    )
    const permit = await method({action:'grant_publication',authorityQuote:'允许今后自动发布本项目的学习方法'},'允许今后自动发布本项目的学习方法')
    assert.equal(permit.target,'learned-methods:' + project.id)
    interruption = { path: third.path, at: 'after' }
    await assert.rejects(
      method({ action: 'publish', id: third.id, revision: third.revision }, '发布第三版'),
      /interrupted after skill link/,
    )
    assert(existsSync(third.path))
    await fixture.restart()
    assert.equal((await method({ action: 'inspect', id: third.id }, '查看第三版的恢复状态')).state, 'active')
    const ordinarySkills = Array.from({ length: 8 }, (_, i) => 'fixture-check-' + i)
    for (const slug of ordinarySkills) {
      const folder = join(fixture.root, 'skills', slug)
      mkdirSync(folder, { recursive: true })
      writeFileSync(join(folder, 'SKILL.md'), '---\nname: ' + slug + '\ndescription: Fixture check\n---\nCheck the supplied text.\n')
    }
    const longTask = await create('长方法的输入范围')
    const partial = await deliver(longTask.task.id, 'PARTIAL', third, ordinarySkills)
    const coverage = await method({ action: 'inspect', id: third.id, revision: third.revision }, '查看实际送达的范围')
    const partialReceipt = coverage.uses.find((item: { assignmentId: string }) => item.assignmentId === partial.id)?.deliveries[0]
    assert.equal(partialReceipt?.coverage, 'partial')
    assert(partialReceipt.chars > 0 && partialReceipt.chars < readFileSync(third.path, 'utf8').length)
    await method({action:'revoke_publication',authorityQuote:'撤销本项目的持续发布授权'},'撤销本项目的持续发布授权')
    assert.deepEqual((await method({action:'search',query:'比较报价'},'核对撤权后的报价方法')).items,[])
    await fixture.client.invoke(RPC_CHANNELS.assistantMemory.SUPPRESSION_MERGE, 'alpha', {
      formatVersion: 1,
      workspaceId: 'alpha',
      requestId: 'forget-learning-source',
      entries: [
        { memoryId: 'fixture-forgotten-source', source: { sessionId: history.source.sessionId, messageId: history.source.messageId } },
      ],
    })
    await fixture.restart()
    const withdrawn = await method({ action: 'inspect', id: release.id }, '查看遗忘来源后的方法')
    assert.equal(withdrawn.state, 'source_unavailable')
    assert(!existsSync(release.path))
    assert(!existsSync(third.path))
    assert.equal(readFileSync(revised.path, 'utf8'), '人工技能内容')
    run.json('abc.json', {
      automatic,
      source: { task: a.task.id, first: first.result, corrected: second.result },
      release,
      history,
      businessRuns,
      b: applied,
      c: unbound,
      observations,
      withdrawn,
      partialReceipt,
      skillHash: oldHash,
    })
    run.complete(
      [
        'A-background-extraction',
        'A-correction-and-revision',
        'scoped-method-published-and-recovered',
        'B-selected-and-delivered',
        'ordinary-explicit-selection',
        'C-disabled-after-restart',
        'durable-outcome-lineage',
        'ordinary-selection-cleared',
        'policy-and-publication-authority',
        'project-isolation',
        'concurrent-revision-and-file-conflict',
        'publish-interruption-both-sides-of-link',
        'partial-model-delivery',
        'scoped-standing-grant-and-revocation',
        'source-withdrawn-after-restart',
        ...(coordinated ? ['coordinated-B-method-delivery-and-C-withdrawal'] : []),
      ],
      ['Long-term effectiveness'],
    )
    console.log(JSON.stringify({ output: run.directory }))
  } finally {
    await fixture.close()
  }
})
