#!/usr/bin/env bun
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { verifyServerDistribution } from './verification/server-distribution'
import { checkEnvironment, root, run } from './check-environment'
import { verificationWorkflow } from './verification/verification-artifacts'

await verificationWorkflow('build-smoke', async evidence => {
const completed: string[] = []
const archive = process.argv.includes('--server-archive')
checkEnvironment()
// Real production bundlers, without signing, publishing, OAuth or model requests.
for (const script of archive ? [] : [
  'electron:build:main', 'electron:build:preload', 'electron:build:renderer',
  'webui:build', 'viewer:build',
]) {
  await run(['run', script], root, { logFile: join(evidence.directory, `${script.replaceAll(':', '-')}.log`) })
  completed.push(script)
}

// Exercise the actual server distribution assembly, then resolve its imports
// outside the source tree. Native runtime downloads/installers are release checks.
const cache = tmpdir()
mkdirSync(cache, { recursive: true })
const outside = mkdtempSync(join(cache, 'phaneris-distribution-'))
const staging = join(outside, 'distribution')
const output = archive ? join(outside, 'unpacked') : staging
try {
  if (!archive) {
    const mermaid = join(outside, 'mermaid-validator.mjs')
    copyFileSync(join(root, 'apps/electron/dist/mermaid-validator.mjs'), mermaid)
    // Run the installed companion the way Electron loads it, outside the source
    // tree so development node_modules cannot mask missing runtime dependencies.
    const mermaidProbe = Bun.spawnSync(['node', '--input-type=module', '-e', [
      'import assert from "node:assert/strict"',
      'const { renderMermaidSVG } = await import(process.argv[1])',
      'assert.match(renderMermaidSVG("flowchart TD\\n  A --> B"), /<svg/)',
      'assert.throws(() => renderMermaidSVG("not a diagram"))',
    ].join('\n'), pathToFileURL(mermaid).href], { cwd: outside, stderr: 'pipe' })
    assert.equal(mermaidProbe.exitCode, 0, mermaidProbe.stderr.toString())
    completed.push('mermaid-companion-without-source-dependencies')
    const messagingFiles = ['messaging-lark.mjs', 'messaging-wecom.mjs', 'messaging-telegram.mjs']
    for (const file of messagingFiles) copyFileSync(join(root, 'apps/electron/dist', file), join(outside, file))
    const messagingProbe = Bun.spawnSync(['node', '--input-type=module', '-e', [
      'import assert from "node:assert/strict"',
      'try {',
      '  const [lark, wecom, telegram] = await Promise.all(process.argv.slice(1).map(url => import(url)))',
      '  assert.equal(typeof lark.WSClient, "function")',
      '  assert.equal(typeof wecom.default.WSClient, "function")',
      '  assert.equal(typeof wecom.WsCmd.SEND_MSG, "string")',
      '  assert.equal(typeof telegram.Bot, "function")',
      '} catch (error) { console.error(error.message); process.exitCode = 1 }',
    ].join('\n'), ...messagingFiles.map(file => pathToFileURL(join(outside, file)).href)], { cwd: outside, stderr: 'pipe' })
    assert.equal(messagingProbe.exitCode, 0, messagingProbe.stderr.toString())
    completed.push('messaging-companions-without-source-dependencies')
  }
  const mode = archive ? '--compress' : process.platform === 'win32' ? '--stage-only' : '--skip-download'
  await run(['run', 'scripts/build-server.ts', mode, '--output=' + staging], root, { logFile: join(evidence.directory, 'server-assembly.log') })
  if (archive) {
    const archiveName = readdirSync(outside).find(path => path.startsWith('phaneris-server-') && path.endsWith('.tar.gz'))
    assert(archiveName, 'Server archive was not created')
    const archivePath = join(outside, archiveName)
    mkdirSync(output)
    const unpack = Bun.spawnSync(['tar', '-xzf', archivePath, '-C', output])
    assert.equal(unpack.exitCode, 0, unpack.stderr.toString())
    evidence.json('server-archive.json', { archiveName, compressedBytes: statSync(archivePath).size })
    completed.push('unpack-production-server-archive')
  }
  const entry = join(output, 'packages/server/src/index.ts')
  if (!existsSync(entry)) throw new Error(`Missing assembled server entry: ${entry}`)
  const child = Bun.spawn([process.execPath, 'run', entry, '--generate-token'], {
    cwd: output, stdout: 'pipe', stderr: 'pipe',
    env: { PATH: process.env.PATH, PHANERIS_CONFIG_DIR: join(output, 'config') },
  })
  const [code, stdout, stderr] = await Promise.all([
    child.exited, new Response(child.stdout).text(), new Response(child.stderr).text(),
  ])
  if (code !== 0 || !/^[a-zA-Z0-9_-]{32,}\s*$/.test(stdout)) {
    throw new Error(`Server distribution import smoke failed (${code}): ${stderr.slice(-2000)}`)
  }
  evidence.json('server-import.json', { exitCode: code, generatedTokenFormatValid: true, stderr, assembly: output })
  completed.push('server-distribution-import')
  completed.push(...await verifyServerDistribution(output, outside, evidence))
  console.log('Server distribution entry point resolved successfully.')
} finally {
  rmSync(outside, { recursive: true, force: true })
}
evidence.json('build-smoke.json', { completed, verifiedArchive: archive })
evidence.complete(completed, ['signed installers', 'live providers'])
console.log(JSON.stringify({ passed: completed.length, output: join(evidence.directory, 'build-smoke.json') }))
})
