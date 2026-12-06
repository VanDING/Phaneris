import assert from 'node:assert/strict'
import { Database } from 'bun:sqlite'
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'

const requestedScenes = process.env.PHANERIS_VERIFICATION_SCENES?.split(',').filter(Boolean) ?? []
if (requestedScenes.length > 1 && requestedScenes.every(id => id.startsWith('commission-'))) {
  // A pending decision or failed conversation in one business scenario must
  // not supply the context, permissions or input dialog for the next scenario.
  const failures: string[] = []
  for (const id of requestedScenes) {
    const child = Bun.spawn([process.execPath, 'run', import.meta.path], {
      env:{...process.env, PHANERIS_VERIFICATION_SCENES:id},stdout:'inherit',stderr:'inherit',
    })
    if (await child.exited !== 0) failures.push(id)
  }
  assert.deepEqual(failures, [], 'Independent desktop scenarios')
} else await verificationWorkflow('assistant-product-native', async run => {
  const executable = process.env.PHANERIS_VERIFICATION_EXECUTABLE
  const sourceApp = process.env.PHANERIS_VERIFICATION_APP === 'source'
  assert(sourceApp || executable && existsSync(executable), 'Choose PHANERIS_VERIFICATION_APP=source or a packaged PHANERIS_VERIFICATION_EXECUTABLE')
  const appConfig = join(homedir(), '.phaneris')
  const settings = JSON.parse(readFileSync(join(appConfig, 'config.json'), 'utf8'))
  const connectionSlug = process.env.PHANERIS_VERIFICATION_CONNECTION ?? settings.defaultLlmConnection
  const connection = settings.llmConnections.find((item: { slug: string }) => item.slug === connectionSlug)
  assert(connection, 'A configured model connection is required')
  const model = process.env.PHANERIS_VERIFICATION_MODEL ?? connection.defaultModel ?? connection.models?.[0]?.id
  assert(model, 'A model is required')

  const tempParent = resolve(tmpdir())
  const config = mkdtempSync(join(tempParent, 'phaneris-product-verify-'))
  try {
    const rootPath = join(config, 'fixture-workspace')
    mkdirSync(rootPath)
    const workspace = { id: 'fixture-workspace', name: '系统功能验收工作区', rootPath, createdAt: 1 }
    writeFileSync(join(config, 'config.json'), JSON.stringify({
      workspaces: [workspace], activeWorkspaceId: workspace.id, setupDeferred: true,
      defaultLlmConnection: connectionSlug, llmConnections: [connection],
      appearance: { mode: 'light', colorTheme: 'default', font: 'inter' },
      notificationsEnabled: true, keepAwakeWhileRunning: false, sendMessageKey: 'enter', spellCheck: false,
    }))
    writeFileSync(join(rootPath, 'config.json'), JSON.stringify({ ...workspace,
      assistantMemory: { version: 1, learning: 'paused', use: false },
      defaults: { permissionMode: 'allow-all', defaultLlmConnection: connectionSlug, model, thinkingLevel: 'off', workingDirectory: 'none' },
    }))
    const largeHistory = process.env.PHANERIS_VERIFICATION_HISTORY === 'large'
    if (largeHistory) {
      const {saveSession} = await import('@phaneris/shared/sessions')
      for (let i=0;i<24;i++) await saveSession({ id:'unrelated-history-'+i, workspaceRootPath:rootPath, createdAt:1, lastUsedAt:100,
        tokenUsage:{inputTokens:0,outputTokens:0,totalTokens:0,contextTokens:0,costUsd:0},
        messages:Array.from({length:100},(_,n) => ({id:'record-'+n,type:'user',timestamp:n+1,content:'Unrelated history '+i+'/'+n+' '+ 'x'.repeat(800)})) })
    }
    const automation = { id: 'decaf0', name: '夜间例行校验', cron: '0 23 * * *', timezone: 'Asia/Shanghai',
      enabled: false, actions: [{ type: 'prompt', prompt: '输出验收测试。' }] }
    if (process.env.PHANERIS_VERIFICATION_SCENES?.split(',').includes('commission-mixed')) {
      Object.assign(automation, { name: '交接晨报', cron: '40 8 * * *', actions: [{ type: 'prompt', prompt: '交接晨报。今日北站到货 12 箱，南站到货 8 箱。汇总两地合计，说明分别到货多少。' }] })
    }
    writeFileSync(join(rootPath, 'automations.json'), JSON.stringify({ automations: { SchedulerTick: [automation] } }))
    mkdirSync(join(rootPath, 'labels'))
    writeFileSync(join(rootPath, 'labels', 'config.json'), JSON.stringify({
      version: 1, labels: [{ id: 'qa-watch', name: '验收观察', color: 'info', valueType: 'number' }],
    }))
    for (const name of ['credentials.enc', 'credentials.key', 'credentials.json']) {
      const file = join(appConfig, name)
      if (existsSync(file)) copyFileSync(file, join(config, name))
    }
    if (process.env.APPDATA) {
      const state = join(process.env.APPDATA, 'Phaneris', 'Local State')
      if (existsSync(state)) {
        mkdirSync(join(config, 'user-data'))
        copyFileSync(state, join(config, 'user-data', 'Local State'))
      }
    }
    const fixture = join(config, 'fixture.json')
    writeFileSync(fixture, JSON.stringify({ executable: sourceApp ? undefined : resolve(executable!), sourceApp, config, output: run.directory, workspaceId: workspace.id }))
    const main = sourceApp ? resolve('apps/electron/dist/main.cjs') : join(dirname(executable!), 'resources', 'app', 'dist', 'main.cjs')
    const pi = sourceApp ? resolve('packages/pi-agent-server/dist/bundle.js') : join(dirname(executable!), 'resources', 'pi-agent-server', 'bundle.js')
    const fingerprint = (paths:string[]) => paths.map(file => ({file, sha256:createHash('sha256').update(readFileSync(file)).digest('hex')}))
    const driverPaths = ['scripts/verification/assistant-product-native-workflow.ts','scripts/verification/fixtures/assistant-product-native.mjs',
      'scripts/verification/fixtures/assistant-commission-scenes.mjs','scripts/verification/fixtures/count-answer.mjs']
    const binaries = fingerprint([main,pi]), verificationFiles = fingerprint(driverPaths)
    run.json('build.json', { executable: sourceApp ? 'workspace Electron build' : executable, model, connectionSlug, seededOrdinaryMessages:largeHistory ? 2400 : 0,
      mode:sourceApp ? 'default' : 'installed release', files:binaries, verificationFiles })
    const child = Bun.spawn(['node', 'scripts/verification/fixtures/assistant-product-native.mjs', fixture], {
      stdout: 'ignore', stderr: 'pipe',
    })
    const [err, code] = await Promise.all([new Response(child.stderr).text(), child.exited])
    const ledger = join(rootPath, 'runtime', 'runtime.db')
    if (existsSync(ledger)) {
      const db = new Database(ledger, {readonly:true})
      try {
        const counts = db.query(`SELECT session_id AS sessionId,event_type AS event,count(*) AS count FROM runtime_events
          WHERE event_type IN ('model_dispatch_committed','model_outcome_committed','usage_committed','tool_dispatch_committed','tool_outcome_committed')
          GROUP BY session_id,event_type ORDER BY session_id,event_type`).all()
        const recent = db.query(`SELECT seq,session_id AS sessionId,turn_id AS turnId,operation_id AS operationId,event_type AS event,created_at AS at
          FROM runtime_events WHERE event_type!='sdk_observation' ORDER BY seq DESC LIMIT 30`).all()
        const modelOperations = db.query(`SELECT session_id AS sessionId, operation_id AS runOperationId,
          json_extract(payload_json,'$.operationId') AS modelOperationId,
          min(CASE WHEN event_type='model_dispatch_committed' THEN created_at END) AS dispatchedAt,
          max(CASE WHEN event_type='model_outcome_committed' THEN created_at END) AS outcomeAt
          FROM runtime_events WHERE event_type IN ('model_dispatch_committed','model_outcome_committed')
          GROUP BY session_id,operation_id,json_extract(payload_json,'$.operationId') ORDER BY min(created_at)`).all()
        run.json('runtime-accounting.json',{counts,recent,modelOperations})
      } finally { db.close() }
    }
    if (!existsSync(join(run.directory, 'scenes.json'))) throw new Error(err.slice(-3500) || 'Native verification did not reach the workspace')
    assert.deepEqual(fingerprint([main,pi]), binaries, 'The Desktop or Pi bundle changed during this scene')
    assert.deepEqual(fingerprint(driverPaths), verificationFiles, 'The verification driver changed during this scene')
    const results = JSON.parse(readFileSync(join(run.directory, 'scenes.json'), 'utf8')) as { id: string; passed: boolean }[]
    const passed = results.filter(item => item.passed).map(item => item.id)
    if (passed.length) run.complete(passed, [
      'Production OAuth provider accounts and hosted messaging networks',
      'Actions not listed in scenes.json',
    ])
    console.log(JSON.stringify({ passed: passed.length, failed: results.filter(item => !item.passed).map(item => item.id), output: run.directory }))
    assert.equal(code, 0, err.slice(-3500))
  } finally {
    // Electron can briefly retain cache handles after exit. Remove fixture credentials
    // independently so an unrelated locked cache cannot retain the copied vault.
    assert.equal(dirname(config), tempParent)
    const fixtureCredentials = ['credentials.enc', 'credentials.key', 'credentials.json', join('user-data', 'Local State')]
    try {
      await Promise.all(fixtureCredentials.map(name => rm(join(config, name), { force: true })))
    } finally {
      await rm(config, { recursive: true, force: true, maxRetries: 12, retryDelay: 250 })
    }
  }
})
