/** Real renderer reducer and message bubble in a browser; complements the SDK JSONL workflow. */
import { strict as assert } from 'node:assert'
import { writeFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { createServer } from 'vite'
import { launchWorkflowBrowser } from './workflow-browser'
const root = resolve('.'), output = resolve(root, '.cache/capability-integration')
mkdirSync(output, { recursive: true })
// Drive Playwright with Node on Windows, where Bun's native browser transport can hang.
if (process.platform === 'win32' && process.versions.bun) {
  const bundle = await Bun.build({ entrypoints: [import.meta.path], outdir: output,
    naming: '[name].mjs', target: 'node', packages: 'external' })
  if (!bundle.success) throw new Error(bundle.logs.map(log => log.message).join('\n'))
  const child = Bun.spawn(['node', resolve(output, 'input-reception-workflow.mjs')], { stdout: 'inherit', stderr: 'inherit' })
  process.exit(await child.exited)
}
writeFileSync(resolve(output, 'reception.html'), '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div><script type="module" src="/scripts/verification/fixtures/input-reception.tsx"></script></body></html>')
const server = await createServer({
  configFile: resolve(root, 'apps/electron/vite.config.ts'), root,
  optimizeDeps: { entries: ['scripts/verification/fixtures/input-reception.tsx'] },
  server: { host: '127.0.0.1', port: 0, strictPort: true, open: false, watch: { ignored: ['**/.cache/**', '**/dist/**'] } },
})
await server.listen()
const launched = await launchWorkflowBrowser()
const { browser } = launched
const page = await browser.newPage(), records: any[] = [], errors: string[] = []
page.on('pageerror', error => errors.push(error.message))
async function check(id: string, action: () => Promise<void>) { try { await action(); records.push({ id, pass: true }) } catch (error) { records.push({ id, pass: false, error: String(error) }) } }
const message = (id: string, disposition: string) => ({ id, role: 'user', content: 'same text', timestamp: 100, inputReception: { disposition } })
const send = async (event: any) => { await page.evaluate(event => (window as any).receiptEvent(event), event); await page.waitForTimeout(30) }
try {
  // A cold Vite dependency build is setup, separate from production UI budgets.
  const address = server.httpServer?.address()
  assert(address && typeof address === 'object')
  await page.goto(`http://127.0.0.1:${address.port}/.cache/capability-integration/reception.html`, { waitUntil: 'domcontentloaded', timeout: 90000 })
  await page.waitForFunction(() => typeof (window as any).receiptEvent === 'function', undefined, { timeout: 90000 })
  await check('Identical messages bind canonical receipts to their own optimistic identity', async () => {
    await page.evaluate(() => (window as any).receiptSeed({ session: { id: 'receipt', isProcessing: false, lastMessageAt: 0,
      messages: ['optimistic-a', 'optimistic-b'].map(id => ({ id, role: 'user', content: 'same text', timestamp: 100, isPending: true })) }, streaming: null }))
    await send({ type: 'user_message', sessionId: 'receipt', message: message('a', 'saved'), optimisticMessageId: 'optimistic-a', status: 'accepted' })
    await send({ type: 'user_message', sessionId: 'receipt', message: message('b', 'saved'), optimisticMessageId: 'optimistic-b', status: 'accepted' })
    await send({ type: 'user_message', sessionId: 'receipt', message: message('b', 'handled'), status: 'accepted', receptionOnly: true })
    const state = await page.evaluate(() => (window as any).receiptState())
    assert.equal(state.session.messages.length, 2)
    assert.equal(state.session.messages[0].inputReception.disposition, 'saved')
    assert.equal(state.session.messages[1].inputReception.disposition, 'handled')
    await page.locator('[data-message-id="optimistic-b"] [data-input-reception="handled"]').waitFor()
  })
  await check('Late SDK receipts update status without restarting an idle session or changing order', async () => {
    await page.evaluate(() => { const state = (window as any).receiptState(); (window as any).receiptSeed({ ...state, session: { ...state.session, isProcessing: false, lastMessageAt: 7 } }) })
    await send({ type: 'user_message', sessionId: 'receipt', message: message('b', 'unknown'), status: 'queued', receptionOnly: true })
    const state = await page.evaluate(() => (window as any).receiptState())
    assert.equal(state.session.isProcessing, false); assert.equal(state.session.lastMessageAt, 7)
    assert.equal(state.session.messages[1].isQueued, false)
    assert.equal(state.session.messages[1].inputReception.disposition, 'unknown')
  })
  await check('All reception states are localized and remain distinct from host queue status', async () => {
    for (const disposition of ['saved', 'started', 'queued', 'handled', 'rejected', 'unknown']) {
      await send({ type: 'user_message', sessionId: 'receipt', message: message('b', disposition), status: 'accepted', receptionOnly: true })
      const badge = page.locator(`[data-message-id="optimistic-b"] [data-input-reception="${disposition}"]`)
      await badge.waitFor(); assert(!(await badge.innerText()).includes('chat.'))
    }
  })
  await check('Stopping a queued input updates only that input and keeps its attachments', async () => {
    await page.evaluate(() => (window as any).receiptSeed({ session: { id: 'receipt', isProcessing: true, lastMessageAt: 7,
      messages: [{ id: 'running', role: 'user', content: 'Current task', timestamp: 1 },
        { id: 'queued', role: 'user', content: '', timestamp: 2, isQueued: true, attachments: [
          { id: 'attachment', name: 'receipt.txt', type: 'text', storedPath: '/receipt.txt', size: 10, mimeType: 'text/plain' },
        ] }] }, streaming: null }))
    await send({ type: 'user_message', sessionId: 'receipt', message: { ...message('queued', 'rejected'), isQueued: false },
      status: 'accepted', receptionOnly: true })
    const state = await page.evaluate(() => (window as any).receiptState())
    assert.equal(state.session.isProcessing, true)
    assert.equal(state.session.messages[1].isQueued, false)
    assert.equal(state.session.messages[1].attachments[0].name, 'receipt.txt')
  })
  await check('A later delivery failure leaves the active turn running', async () => {
    await send({ type: 'typed_error', sessionId: 'receipt', deliveryOnly: true, retryInputId: 'queued',
      error: { code: 'unknown_error', title: 'Delivery failed', message: 'Try again', canRetry: true } })
    const state = await page.evaluate(() => (window as any).receiptState())
    assert.equal(state.session.isProcessing, true)
    assert.equal(state.session.messages.at(-1).retryInputId, 'queued')
  })
  await page.screenshot({ path: resolve(output, 'input-reception.png') })
} catch (error) {
  records.push({ id: 'Browser fixture bootstrap and screenshot', pass: false, error: String(error) })
} finally { await launched.close(); await server.close(); writeFileSync(resolve(output, 'input-reception.json'), JSON.stringify({ records, errors }, null, 2)) }
console.log(JSON.stringify({ records, errors })); process.exit(records.every(record => record.pass) && !errors.length ? 0 : 1)
