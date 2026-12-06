import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { copyFileSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { TaskProjectionView } from '@phaneris/session-tools-core/task-delegation-contracts'
import { nextFixtureTool, createResidentTaskHost, restorePreCoordinationTask, taskModelResponse } from './fixtures/resident-task-host'
import { verificationWorkflow } from './verification-artifacts'

const parts = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'] as const
const figures = ['月费 6000 元', '日费 235 元', '住宿包含餐饮', '照护单独计费',
  '活动每周五场', '列出入住条件', '注明价格日期', '拆分一次性费用']
const gap = '月费与日费的服务范围不同，成本口径不可直接横向比较。'

await verificationWorkflow('assistant-task-goal-execution', async run => {
  const script: Array<{ name: string; args: unknown }> = []
  const requests = new Map<string, number>()
  const releaseA = Promise.withResolvers<void>()
  let sources: Array<{ part: string; artifactId: string; revision: string; text: string }> = []
  const fixture = await createResidentTaskHost(run.directory, async body => {
    const context = JSON.stringify(body.messages)
    if (context.includes('resident_assistant_role')) {
      const direct = body.messages.some(message => typeof message.content === 'string' && /"currentInputId":"msg-/.test(message.content))
      return taskModelResponse(body, 'CARE_PLAN_RECORDED', direct ? nextFixtureTool(body,script) : undefined)
    }
    const part = context.match(/\bCARE_OUTPUT_(SUMMARY|[A-H])\b/)?.[1]
    if (!part) return taskModelResponse(body, 'CARE_INBOX_RECORDED')
    const count = (requests.get(part) ?? 0) + 1
    requests.set(part, count)
    const file = part === 'SUMMARY' ? 'care-summary.html' : `care-${part}.html`
    const heading = part === 'SUMMARY' ? '养老调研汇总' : `养老调研分篇 ${part}`
    if (count === 1) {
      const write = body.tools?.find(tool => /(^|__)write$/i.test(tool.function.name))?.function.name
      assert(write, 'Worker must have the actual file writer')
      if (part === 'A') await releaseA.promise
      if (part === 'SUMMARY') assert(sources.length === 8 && sources.every(source => context.includes(source.revision) && context.includes(source.text)))
      const content = part === 'SUMMARY' ? `<p id="cost-gap">${gap}</p><ol>${sources.map(source =>
        `<li data-part="${source.part}" data-revision="${source.revision}">${source.part} · ${source.text}</li>`).join('')}</ol>`
        : `<p id="part-result">${figures[parts.indexOf(part as typeof parts[number])]}</p>`
      return taskModelResponse(body, '', { name: write, args: { path: file,
        content: `<!doctype html><html lang="zh-Hans"><meta charset="utf-8"><title>${heading}</title><body><h1>${heading}</h1>${content}</body></html>` } })
    }
    if (count === 2) return taskModelResponse(body, '', { name: 'mcp__session__report_task_result', args: {
      requestId: `care-output-${part}`, summary: heading, outputs: [{ key: 'html', role: 'final', path: file }],
    } })
    return taskModelResponse(body, heading)
  }, { initialGoal: '在隔离工作区用虚构资料做养老分篇和汇总，只写本地文件。' })
  const { RPC_CHANNELS } = await import('@phaneris/shared/protocol')
  const { getArtifact } = await import('@phaneris/shared/artifacts')
  const { chromium } = await import('playwright')
  const channels = RPC_CHANNELS.residentAssistant
  const workspaceId = fixture.workspace.id
  const tasks = async () => (await fixture.client.invoke(channels.TASKS, workspaceId, { limit: 32 })).items
  const byTitle = async (title: string) => {
    const task = (await tasks()).find(item => item.task.title === title)
    assert(task, `Expected Task ${title}`)
    return task
  }
  const titleOf = (part: string) => `养老分篇 ${part}`
  const lastDirect = async () => (await fixture.manager.getSession(fixture.assistant.id))!.messages.findLast(m=>m.role==='user' && !m.hidden)!.id
  const createPart = async (part: string, goalId?: string) => restorePreCoordinationTask(fixture.workspace,await lastDirect(),{
    requestId: `care-create-${part}`, title: titleOf(part), ...(goalId ? { goalId } : { goalTitle: '养老调研交付', successCriteria: ['八篇可读，汇总引用逐篇已验收成果'] }),
    requirements: [{ statement: '只用虚构资料并保存自包含 HTML', scope: 'task' }], acceptance: ['分篇 HTML 可打开'],
  })
  const dispatch = (task: TaskProjectionView, part: string, extra = '') => script.push({ name: 'mcp__session__assistant_delegate', args: {
    requestId: `care-dispatch-${part}${extra ? '-complete' : ''}`, taskId: task.task.id, title: task.task.title,
    instructions: `CARE_OUTPUT_${part}\n${extra}`, config: { workingDirectory: 'none' },
  } })
  const accept = async (task: TaskProjectionView) => {
    const assignment = task.assignments.at(-1)!, manifest = assignment.result!
    const accepted = await fixture.client.invoke(channels.TASKS_VERIFY, workspaceId, { requestId: `care-verify-${task.task.id}`, taskId: task.task.id,
      expectedDefinitionVersion: task.definitionVersion, expectedResult: { assignmentId: assignment.id, manifestRevision: manifest.manifestRevision },
      verdict: 'accepted', results: task.task.acceptance.map(criterion => ({ criterionId: criterion.id, outcome: 'met' as const, evidence: 'Opened exact final HTML in Edge' })),
    })
    assert.equal(accepted.stage, 'accepted')
    return accepted
  }
  const resolveFinal = (task: TaskProjectionView) => {
    const result = task.assignments.at(-1)?.result
    assert(result && result.definitionVersion === task.definitionVersion)
    const output = result.outputs.find(item => item.role === 'final')!
    const file = getArtifact({ workspaceRootPath: fixture.root }, output.artifactId, output.revision).activePath!
    assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'), output.revision)
    return { file, artifactId: output.artifactId, revision: output.revision }
  }
  try {
    await fixture.client.invoke(channels.EXECUTION_MODE, workspaceId, 'allow-all')
    await createPart('A')
    await fixture.sendMain('登记养老调研 Goal，第一篇是 A。')
    const a = await byTitle(titleOf('A')), goalId = a.goal.id
    dispatch(a, 'A')
    await fixture.sendMain('按已登记要求先派工分篇 A。')
    await fixture.until(() => requests.has('A'))
    const original = (await byTitle(titleOf('A'))).assignments[0]!
    for (const part of parts.slice(1, 4)) await createPart(part, goalId)
    await fixture.sendMain('把 B、C、D 登记在同一 Goal 下。')
    const initialParts = (await tasks()).map(item => item.task.id)
    await restorePreCoordinationTask(fixture.workspace,await lastDirect(),{ requestId: 'care-create-summary', goalId, title: '养老汇总', dependsOn: initialParts,
      requirements: [{ statement: '引用已验收分篇，标记成本口径缺口', scope: 'task' }], acceptance: ['精确引用全部分篇并说明成本口径'] })
    await fixture.sendMain('登记汇总，等 A 到 D 全部验收后再做。')
    const previousSummary = await byTitle('养老汇总')
    for (const part of parts.slice(4)) await createPart(part, goalId)
    await fixture.sendMain('A 继续，给同一个 Goal 补发 E、F、G、H 四篇。')
    const reportTasks = (await tasks()).filter(item => item.task.id !== previousSummary.task.id)
    script.push({ name: 'mcp__session__task_amend', args: { requestId: 'care-extend-summary', taskId: previousSummary.task.id,
      dependsOn: reportTasks.map(item => item.task.id) } })
    await fixture.sendMain('原汇总也纳入新增四篇，总共依赖八篇。')
    const summary = await byTitle('养老汇总')
    assert.equal(summary.definitionVersion, 2)
    assert.equal(summary.task.dependsOn.length, 8)
    assert.equal((await byTitle(titleOf('A'))).assignments[0]?.id, original.id)
    const readiness = (await fixture.client.invoke(channels.TASKS, workspaceId, { taskId: summary.task.id, checkReady: true })).items[0]!
    assert.equal(readiness.ready?.ready, false)
    assert.equal(readiness.ready?.missing.length, 8)
    for (const part of parts.slice(1)) dispatch(reportTasks.find(item => item.task.title === titleOf(part))!, part)
    await fixture.sendMain('派工 B 到 H，A 按原分派继续。')
    releaseA.resolve()
    await fixture.until(async () => (await tasks()).filter(item => item.stage === 'candidate_result').length === 8, 90_000)
    const browser = await chromium.launch({ headless: true, channel: process.env.PHANERIS_TEST_BROWSER_CHANNEL ?? (process.platform === 'win32' ? 'msedge' : undefined) })
    try {
      const page = await browser.newPage()
      for (const part of parts) {
        const task = await byTitle(titleOf(part)), output = resolveFinal(task)
        await page.goto(pathToFileURL(output.file).href)
        assert.equal(await page.locator('h1').textContent(), `养老调研分篇 ${part}`)
        const text = await page.locator('#part-result').textContent()
        assert.equal(text, figures[parts.indexOf(part)])
        const accepted = await accept(task)
        assert.equal(accepted.verification?.result?.outputs[0]?.revision, output.revision)
        sources.push({ part, artifactId: output.artifactId, revision: output.revision, text: text! })
      }
      assert.equal((await fixture.client.invoke(channels.TASKS, workspaceId, { taskId: summary.task.id, checkReady: true })).items[0]?.ready?.ready, true)
      dispatch(summary, 'SUMMARY', JSON.stringify(sources))
      await fixture.sendMain('八篇已验收，按锁定的分篇版本生成汇总文件。')
      await fixture.until(async () => (await byTitle('养老汇总')).stage === 'candidate_result')
      const final = await byTitle('养老汇总'), output = resolveFinal(final)
      await page.goto(pathToFileURL(output.file).href)
      assert.equal(await page.locator('#cost-gap').textContent(), gap)
      assert.deepEqual(await page.locator('li[data-revision]').evaluateAll(items => items.map(item => item.getAttribute('data-revision'))), sources.map(source => source.revision))
      const accepted = await accept(final)
      assert.equal(accepted.verification?.result?.outputs[0]?.revision, output.revision)
      assert.deepEqual(accepted.task.dependsOn, summary.task.dependsOn)
      assert.equal((await byTitle(titleOf('A'))).assignments.length, 1)
      const all = await tasks()
      assert.equal(all.length, 9)
      assert(all.every(item => item.stage === 'accepted' && item.task.goalId === goalId))
      await page.screenshot({ path: join(run.directory, 'care-summary.png') })
      copyFileSync(output.file, join(run.directory, 'care-summary.html'))
      run.json('goal-delivery.json', { goalId, originalA: original.id, sources, summary: { ...output, gap, task: accepted },
        workers: all.map(item => ({ taskId: item.task.id, assignment: item.assignments[0], verification: item.verification })) })
    } finally { await browser.close() }
    run.complete(['G01-supplements-extend-the-summary-while-A-keeps-its-worker',
      'G02-eight-real-worker-artifacts-open-and-pass-exact-review', 'G03-the-summary-opens-with-eight-verified-revisions-and-the-cost-gap'],
    ['Live model research quality', 'External source research', 'Automatic injection of prerequisite artifact contents'])
    console.log(JSON.stringify({ passed: 3, output: run.directory }))
  } catch (error) {
    const assistant = await fixture.manager.getSession(fixture.assistant.id)
    run.json('goal-failure-evidence.json', { workerRequests: [...requests], tasks: await tasks(),
      tools: assistant?.messages.filter(message => message.role === 'tool' && message.isError).slice(-12).map(message => message.toolResult) })
    throw error
  } finally { releaseA.resolve(); await fixture.close() }
})
