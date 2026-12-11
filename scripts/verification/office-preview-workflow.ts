import assert from 'node:assert/strict'
import { copyFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { resolveScriptRuntime } from '../../packages/session-tools-core/src/runtime/resolve-script-runtime'
import { verificationWorkflow } from './verification-artifacts'
import { buildFixturePage } from './fixture-bundle'
import { gotoWithRetry, launchWorkflowBrowser } from './workflow-browser'

await verificationWorkflow('office-preview', async run => {
  const root = resolve(import.meta.dir, '../..')
  const runtime = resolveScriptRuntime('python3', { resourcesBasePath: join(root, 'apps/electron'), isPackaged: false })
  assert.equal(runtime.argsPrefix[0], 'run', 'Office preview samples must use the document tool runtime')
  const samples = {
    'report.docx': { script: 'docx_tool', marker: 'Offline Office report', args: ['create', '--text', '# Offline Office report', '-o'] },
    'scores.xlsx': { script: 'xlsx_tool', marker: 'Offline Office scores', args: ['write'] },
    'slides.pptx': { script: 'pptx_tool', marker: 'PPTX_MARKER', args: ['create', '--title', 'Offline Office slides', '--text', '# Slide one\nPPTX_MARKER\n---\n# Slide two\nSecond slide', '-o'] },
  }
  const binaryFiles: Record<string, number[]> = {}
  const sampleDirectory = process.env.PHANERIS_OFFICE_FIXTURES
  for (const [name, sample] of Object.entries(samples)) {
    const file = join(run.directory, name)
    if (sampleDirectory) {
      copyFileSync(join(sampleDirectory, name), file)
      binaryFiles[name] = [...readFileSync(file)]
      continue
    }
    const args = [runtime.command, ...runtime.argsPrefix, join(root, 'apps/electron/resources/scripts', sample.script + '.py'), ...sample.args, file]
    if (sample.script === 'xlsx_tool') args.push('--cell', 'A1', '--value', sample.marker)
    const child = Bun.spawn(args, { cwd: root, stdout: 'ignore', stderr: 'pipe' })
    const timer = setTimeout(() => child.kill(), 120_000)
    try {
      const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()])
      assert.equal(code, 0, stderr.slice(-2000))
    } finally { clearTimeout(timer) }
    binaryFiles[name] = [...readFileSync(file)]
  }
  binaryFiles['unreadable.docx'] = [0x64, 0x6f, 0x63]

  const launched = await launchWorkflowBrowser()
  const context = await launched.browser.newContext({ viewport: { width: 1200, height: 850 } })
  const page = await context.newPage()
  const errors: string[] = [], deniedOrigins = new Set<string>(), checks: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.addInitScript(files => { window.officeFixtureFiles = files }, binaryFiles)
  let fixture: Awaited<ReturnType<typeof buildFixturePage>> | undefined
  try {
    fixture = await buildFixturePage({ runDirectory: run.directory, entry: 'scripts/verification/fixtures/office-preview.tsx' })
    const origin = new URL(fixture.url).origin
    await context.route('**/*', route => {
      const url = new URL(route.request().url())
      if (url.origin === origin || ['data:', 'blob:', 'about:'].includes(url.protocol)) return route.continue()
      deniedOrigins.add(url.origin)
      return route.abort()
    })
    await gotoWithRetry(page, fixture.url)
    const office = page.frameLocator('main iframe').locator('#viewer')
    const observations: Record<string, { markerFound: boolean; canvasPainted: boolean }> = {}
    await page.getByRole('button', { name: 'unreadable.docx' }).click()
    await page.getByRole('alert').waitFor({ state: 'visible' })
    checks.push('rejects-unreadable-office-input')
    for (const [name, sample] of Object.entries(samples)) {
      await page.getByRole('button', { name, exact: true }).click()
      await page.getByRole('alert').waitFor({ state: 'hidden' })
      await office.waitFor({ state: 'visible' })
      const observation = await page.waitForFunction(({ marker, name }) => {
        const viewer = document.querySelector('main iframe') as HTMLIFrameElement | null
        const content = viewer?.contentDocument?.getElementById('viewer')
        if (!content) return false
        const markerFound = content.textContent?.includes(marker) ?? false
        const canvasPainted = name.endsWith('.xlsx') && [...content.querySelectorAll('canvas')].some(canvas => {
          if (!canvas.width || !canvas.height) return false
          const empty = canvas.ownerDocument.createElement('canvas')
          empty.width = canvas.width
          empty.height = canvas.height
          return canvas.toDataURL() !== empty.toDataURL()
        })
        return (markerFound || canvasPainted) && { markerFound, canvasPainted }
      }, { marker: sample.marker, name }, { timeout: 30_000 })
      observations[name] = await observation.jsonValue() as { markerFound: boolean; canvasPainted: boolean }
      assert.equal(await page.locator('main [data-slot="reading-sheet"]').getAttribute('data-layout'), 'viewer')
      if (name === 'scores.xlsx') {
        const tabs = office.getByRole('tab')
        if (await tabs.count() > 1) await tabs.last().click()
        const selected = await office.getByRole('tab', { selected: true }).textContent()
        const viewport = await office.locator('.ofv-viewport').elementHandle()
        await page.evaluate(() => document.documentElement.classList.add('dark'))
        await page.frameLocator('main iframe').locator('#viewer.ofv-theme-dark').waitFor()
        assert(await viewport?.evaluate(node => node.isConnected), 'Changing theme remounted the spreadsheet')
        assert.equal(await office.getByRole('tab', { selected: true }).textContent(), selected)
        await page.evaluate(() => document.documentElement.classList.remove('dark'))
        await page.frameLocator('main iframe').locator('#viewer.ofv-theme-light').waitFor()
      }
      await page.screenshot({ path: join(run.directory, name + '.png') })
      checks.push('offline-render-' + name)
    }
    assert.deepEqual(errors, [])
    run.json('office-preview.json', { observations, deniedOrigins: [...deniedOrigins], errors })
    run.complete(checks, ['Native clipboard, Office editing and CAD viewing'])
  } finally {
    const rendered = await page.evaluate(() => {
      const frame = document.querySelector('main iframe') as HTMLIFrameElement | null
      const container = frame?.contentDocument?.getElementById('viewer')
      if (!container) return null
      return { text: container.innerText, html: container.innerHTML.slice(0, 12000),
        shapes: [...container.querySelectorAll('svg, canvas, iframe, [data-slide-index]')].slice(0, 20).map(node =>
          ({ tag: node.tagName, width: node.getBoundingClientRect().width, height: node.getBoundingClientRect().height })) }
    }).catch(() => null)
    run.json('last-state.json', { checks, errors, deniedOrigins: [...deniedOrigins], rendered })
    if (checks.length < 4) await page.screenshot({ path: join(run.directory, 'stopped.png') }).catch(() => {})
    await context.close()
    await launched.close()
    await fixture?.close()
  }
})
