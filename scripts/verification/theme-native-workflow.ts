/** Native main/preload/standalone views, in an isolated configuration root. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'
await verificationWorkflow('theme-native', async run => {
  const root = resolve(import.meta.dir, '../..'), config = join(run.directory, 'config'), workspace = join(run.directory, 'workspace')
  mkdirSync(join(config, 'themes'), { recursive: true }); mkdirSync(workspace)
  writeFileSync(join(config, 'themes/local-test.json'), JSON.stringify({ name: 'Local test', accent: '#6076B5' }))
  process.env.PHANERIS_CONFIG_DIR = config
  const { createSession, saveSession } = await import('../../packages/shared/src/sessions/storage')
  const session = await createSession(workspace, { name: '春季展览 · 展签校对', sessionStatus: 'todo' })
  await saveSession({ ...session, tokenUsage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, contextTokens: 0, costUsd: 0 }, messages: [
    { id: 'brief', type: 'user', timestamp: session.createdAt, content: '把这组三件展品的展签排成一份校样，保留材料与工艺。' },
    { id: 'proof', type: 'assistant', timestamp: session.createdAt + 1, content: '## 纸上的春天\n\n三件作品按制作顺序陈列，从铅笔底稿、分色版到最后一张套印成品。\n\n| 展品 | 材料 | 工艺 |\n| --- | --- | --- |\n| 01 · 林间习作 | 棉浆纸 | 石墨素描 |\n| 02 · 枝叶分色 | 山毛榉木版 | 手工刻版 |\n| 03 · 春日版次 | 米白棉纸 | 三色套印 |\n\n展签左侧对齐，作品编号与版次沿用原稿。' },
  ] })
  writeFileSync(join(workspace, 'config.json'), JSON.stringify({ id: 'fixture', name: 'Theme workspace' }))
  writeFileSync(join(config, 'config.json'), JSON.stringify({ workspaces: [{ id: 'fixture', name: 'Theme workspace', rootPath: workspace, createdAt: 1 }],
    activeWorkspaceId: 'fixture', activeSessionId: null, setupDeferred: true, llmConnections: [],
    themeMode: 'light', colorTheme: 'default', themeFont: 'inter' }))
  const input = join(run.directory, 'native-fixture.json'); writeFileSync(input, JSON.stringify({
    root, config, output: run.directory, sessionName: session.name,
  }))
  const hashes: Record<string, string> = {}
  for (const file of ['apps/electron/dist/main.cjs', 'apps/electron/dist/browser-toolbar-preload.cjs']) hashes[file] = createHash('sha256').update(readFileSync(join(root, file))).digest('hex')
  run.json('build-hashes.json', hashes)
  const child = Bun.spawn(['node', join(import.meta.dir, 'fixtures/theme-native.cjs'), input], { cwd: root, stdout: 'pipe', stderr: 'pipe' })
  const timer = setTimeout(() => child.kill(), 300_000)
  try {
    const [out, err, code] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    writeFileSync(join(run.directory, 'native-process.log'), out + err); assert.equal(code, 0, (out + err).slice(-5000))
    const report = JSON.parse(readFileSync(join(run.directory, 'theme-native.json'), 'utf8')) as { checks: string[] }
    for (const theme of ['default', 'local-test']) for (const mode of ['light', 'dark']) {
      assert(report.checks.includes(`native theme delivery ${theme}/${mode} resolves to ${theme}/${mode}`))
    }
    run.complete(report.checks, ['Signed installer/release', 'Other OS runs are separate artifacts', 'Physical mobile keyboard'])
  } finally { clearTimeout(timer) }
})
