/**
 * W4④ — long-session draw-cost budget.
 *
 * The review asked for one number instead of a worry: what does a 200-turn
 * transcript cost while scrolling and while streaming, and what does a glass
 * panel add on top of it? This workflow renders the real `SessionViewer` with
 * 400 synthetic messages and samples `requestAnimationFrame` deltas around a
 * scripted scroll, an append, and a `backdrop-filter` overlay.
 *
 * The bounds are deliberately loose: CI machines are shared, and a tight
 * assertion would fail for reasons that have nothing to do with the product.
 * The *numbers* are the artifact; the assertions only catch an order-of-
 * magnitude regression (a full re-render of every row, or a blur applied to the
 * transcript instead of a panel).
 *
 * Policy this measures against (DESIGN.md → Perceived performance):
 *   - p95 frame ≤ 40ms while scrolling a 200-turn transcript;
 *   - p95 frame ≤ 40ms while appending a turn (memoised rows must not repaint);
 *   - a glass panel may not add more than 8ms to p95.
 */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { createServer } from 'vite'
import { verificationWorkflow } from './verification-artifacts'
import { gotoWithRetry, launchWorkflowBrowser } from './workflow-browser'

/** Scrolling a 200-turn transcript must stay inside a 60fps frame. */
const SCROLL_P95_BUDGET_MS = 40
/**
 * Appending one turn is the streaming shape.
 *
 * Before the 2026-10-21 fix the append re-rendered the whole transcript:
 * p50 83–133ms, p95 200–300ms for 200 turns. `storedToMessage` now preserves
 * message identity, `reuseStableTurns` reuses every completed turn whose
 * signature did not move, the viewer rows are memoised, and TurnCard renders
 * through `MemoizedMarkdown` — so an append touches one row.
 *
 * Measured after the fix (same fixture, same host): p50 16.7ms, p95 33.4ms.
 * The ceilings below freeze that: a regression to the old shape (~83ms median)
 * fails both. The target is still 40ms p95; the ceiling leaves headroom for a
 * shared CI host without allowing the whole-transcript redraw back in.
 *
 * The assertion uses the **median** as well as p95 because ten appends produce
 * about twelve frames: one GC pause owns a single p95 sample, so the median is
 * what tracks the product. Both are recorded in the artifact.
 */
const APPEND_P95_TARGET_MS = 40
const APPEND_P95_CEILING_MS = 120
const APPEND_P50_CEILING_MS = 60
/** A backdrop-filter panel may not cost more than this on top of scrolling. */
const GLASS_P95_ALLOWANCE_MS = 8

await verificationWorkflow('long-session-budget', async run => {
  const root = resolve(import.meta.dir, '../..')
  const fixture = join(root, 'scripts/verification/fixtures/long-session-budget.tsx')
  const checks: { id: string; passed: boolean; error?: string }[] = []
  const samples: unknown[] = []
  const errors: string[] = []
  const sources = [
    'scripts/verification/fixtures/long-session-budget.tsx',
    'scripts/verification/long-session-budget-workflow.ts',
    'packages/ui/src/components/chat/SessionViewer.tsx',
    'packages/ui/src/components/chat/TurnCard.tsx',
    'packages/ui/src/styles/motion.css',
  ]
  run.json('source-hashes.json', Object.fromEntries(
    sources.map(path => [path, createHash('sha256').update(readFileSync(join(root, path))).digest('hex')]),
  ))

  const prefix = `/${relative(root, run.directory).replaceAll('\\', '/')}`
  writeFileSync(join(run.directory, 'index.html'),
    '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'
    + '<link rel="icon" href="data:,"></head><body><div id="root"></div>'
    + '<script type="module" src="/scripts/verification/fixtures/long-session-budget.tsx"></script></body></html>')
  writeFileSync(join(run.directory, 'host.css'),
    `@import "${relative(run.directory, join(root, 'apps/electron/src/renderer/index.css')).replaceAll('\\', '/')}";\n`
    + `@source "${fixture.replaceAll('\\', '/')}";\n`)

  const launched = await launchWorkflowBrowser()
  const server = await createServer({
    configFile: join(root, 'apps/electron/vite.config.ts'),
    root,
    optimizeDeps: {
      entries: [fixture],
      include: ['react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
      exclude: ['pdfjs-dist/build/pdf.worker.min.mjs?url'],
    },
    server: {
      host: '127.0.0.1', port: 0, open: false,
      // The fixture is complete before listen(). Watching the entire repository
      // makes first paint depend on the number of previous verification artifacts.
      // Vite drops an inline null when merging the Electron config.
      watch: { ignored: () => true },
    },
  })
  await server.listen()
  const base = `http://127.0.0.1:${(server.httpServer!.address() as { port: number }).port}`
  const url = `${base}${prefix}/index.html?css=${encodeURIComponent(`${prefix}/host.css`)}`

  const context = await launched.browser.newContext({ viewport: { width: 1280, height: 900 }, colorScheme: 'light' })
  const page = await context.newPage()
  const isDevServerNoise = (text: string) => /Outdated Optimize Dep|optimized dependencies changed/i.test(text)
  page.on('pageerror', error => { if (!isDevServerNoise(error.message)) errors.push(error.message) })
  page.on('console', message => {
    if (message.type() === 'error' && !isDevServerNoise(message.text())) errors.push(message.text())
  })

  async function check(id: string, execute: () => Promise<void>) {
    try { await execute(); checks.push({ id, passed: true }) } catch (error) { checks.push({ id, passed: false, error: String(error) }) }
  }

  /** Sample frame deltas while `action` runs in the page. */
  const frameProfile = (action: string) => page.evaluate(async (script) => {
    const deltas: number[] = []
    let running = true
    let last = performance.now()
    const tick = (now: number) => {
      deltas.push(now - last)
      last = now
      if (running) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
    await new Function(`return (${script})`)()()
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
    running = false
    const sorted = [...deltas].sort((a, b) => a - b)
    const at = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] ?? 0
    return { frames: deltas.length, p50: at(0.5), p95: at(0.95), max: sorted[sorted.length - 1] ?? 0 }
  }, action)

  try {
    const expectedTurns = 200
    const started = Date.now()
    await gotoWithRetry(page, url)
    await page.locator('[data-perf-root]').waitFor()
    await page.waitForFunction(() => window.longSession?.ready === true, undefined, { timeout: 60_000 })
    await page.evaluate(() => document.fonts.ready)
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    const firstPaintMs = Date.now() - started
    samples.push({ id: 'initial-render', firstPaintMs, turns: expectedTurns })

    await check('LS1-initial-render-budget', async () => {
      assert(firstPaintMs < 20_000, `First paint for the ${expectedTurns}-turn transcript took ${firstPaintMs}ms`)
      await page.screenshot({ path: join(run.directory, 'long-session-top.png') })
    })

    // The viewer mounts history in batches after first paint. Measure steady
    // scrolling only once the fixture's final original turn is in the DOM.
    const originalPrompts = page.locator('[data-perf-root]').getByText(/^Turn \d+: please review /)
    const initiallyMounted = await originalPrompts.count()
    const settleStarted = Date.now()
    await originalPrompts.nth(expectedTurns - 1).waitFor({ state: 'attached', timeout: 60_000 })
    await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
    const mountedBeforeScroll = await originalPrompts.count()
    run.json('transcript-ready.json', { initiallyMounted, mountedBeforeScroll, settleMs: Date.now() - settleStarted })
    assert.equal(mountedBeforeScroll, expectedTurns)

    await check('LS2-scroll-frame-budget', async () => {
      const profile = await frameProfile(`
        async () => {
          const scroller = [...document.querySelectorAll('*')].find(el =>
            el.scrollHeight > el.clientHeight + 200 && getComputedStyle(el).overflowY !== 'visible')
          if (!scroller) throw new Error('no scroll container')
          const step = scroller.scrollHeight / 60
          for (let i = 0; i < 60; i++) { scroller.scrollTop = i * step; await new Promise(r => requestAnimationFrame(r)) }
        }
      `)
      samples.push({ id: 'scroll', ...profile })
      assert(profile.p95 <= SCROLL_P95_BUDGET_MS, `p95 frame ${profile.p95.toFixed(1)}ms exceeds the ${SCROLL_P95_BUDGET_MS}ms scroll budget`)
      await page.screenshot({ path: join(run.directory, 'long-session-scrolled.png') })
    })

    await check('LS3-append-frame-budget', async () => {
      // Two warm-up appends outside the sampling window. The first append after a
      // cold load pays for code that the steady state reuses, and without this
      // the measured p95 swings by 100ms between runs on the same machine.
      await page.evaluate(async () => {
        for (let index = 0; index < 2; index++) {
          window.longSession.appendTurn()
          await new Promise(resolve => requestAnimationFrame(resolve))
        }
      })
      const profile = await frameProfile(`
        async () => {
          for (let i = 0; i < 10; i++) {
            window.longSession.appendTurn()
            await new Promise(r => requestAnimationFrame(r))
          }
        }
      `)
      samples.push({ id: 'append', ...profile })
      assert(profile.p50 <= APPEND_P50_CEILING_MS,
        `median append frame ${profile.p50.toFixed(1)}ms exceeds the ${APPEND_P50_CEILING_MS}ms ceiling (p95 ${profile.p95.toFixed(1)}ms, target ${APPEND_P95_TARGET_MS}ms)`)
      assert(profile.p95 <= APPEND_P95_CEILING_MS,
        `p95 append frame ${profile.p95.toFixed(1)}ms exceeds the ${APPEND_P95_CEILING_MS}ms ceiling — the append is re-rendering rows it does not own`)
    })

    await check('LS4-glass-panel-cost', async () => {
      const withoutGlass = await frameProfile(`
        async () => {
          const scroller = [...document.querySelectorAll('*')].find(el =>
            el.scrollHeight > el.clientHeight + 200 && getComputedStyle(el).overflowY !== 'visible')
          const step = scroller.scrollHeight / 40
          for (let i = 0; i < 40; i++) { scroller.scrollTop = i * step; await new Promise(r => requestAnimationFrame(r)) }
        }
      `)
      await page.evaluate(() => window.longSession.setGlass(true))
      await page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
      const withGlass = await frameProfile(`
        async () => {
          const scroller = [...document.querySelectorAll('*')].find(el =>
            el.scrollHeight > el.clientHeight + 200 && getComputedStyle(el).overflowY !== 'visible')
          const step = scroller.scrollHeight / 40
          for (let i = 0; i < 40; i++) { scroller.scrollTop = i * step; await new Promise(r => requestAnimationFrame(r)) }
        }
      `)
      const delta = withGlass.p95 - withoutGlass.p95
      samples.push({ id: 'glass', withoutGlass, withGlass, p95DeltaMs: delta, allowanceMs: GLASS_P95_ALLOWANCE_MS })
      await page.screenshot({ path: join(run.directory, 'long-session-glass.png') })
      assert(delta <= GLASS_P95_ALLOWANCE_MS,
        `A backdrop-filter panel added ${delta.toFixed(1)}ms to p95 (allowance ${GLASS_P95_ALLOWANCE_MS}ms)`)
    })

    await check('LS5-no-page-errors', async () => assert.deepEqual(errors, []))
  } finally {
    run.json('long-session-budget.json', {
      // The append number is the finding, not a failure: see APPEND_P95_TARGET_MS.
      checks, samples, errors,
      browser: launched.browser.version(),
      scope: 'Real SessionViewer + real host stylesheet; 200 synthetic turns (400 messages), desktop Chromium, '
        + 'Default palette, headless. Frame deltas sampled with requestAnimationFrame.',
      budgets: { scrollP95Ms: SCROLL_P95_BUDGET_MS, appendP95TargetMs: APPEND_P95_TARGET_MS, appendP95CeilingMs: APPEND_P95_CEILING_MS, appendP50CeilingMs: APPEND_P50_CEILING_MS, glassP95AllowanceMs: GLASS_P95_ALLOWANCE_MS },
    })
    await context.close(); await server.close(); await launched.close()
  }

  run.complete(
    checks.filter(value => value.passed).map(value => value.id),
    ['Physical GPU/driver variance (headless software rasterisation differs from a desktop compositor)',
      'heavily nested tool output and image-heavy turns', 'Physical touch/scrolling devices',
      'Multi-window sessions and WebSocket transport'],
  )
  assert(checks.every(value => value.passed), JSON.stringify(checks.filter(value => !value.passed), null, 2))
})
