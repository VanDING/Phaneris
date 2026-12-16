// Compare the working tree with a trusted local commit, without checking it out.
// Run with Node. Both implementations share one Electron V8 isolate per group.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { summarizePairs } from './paired-summary.mjs'
const require = createRequire(import.meta.url)
const base = process.argv[2],
  out = process.argv[3]
if (!/^[0-9a-f]{7,40}$/.test(base) || !out)
  throw Error('Supply a trusted base commit and an output directory')
mkdirSync(out, { recursive: true })
const load = (path) => execFileSync('git', ['show', base + ':' + path], { encoding: 'utf8' })
const dir = 'packages/ui/src/components/trajectory/'
const files = [
  dir + 'trajectory-context.ts',
  dir + 'trajectory-context-accounting.ts',
  dir + 'trajectory-layout.ts',
  'packages/server-core/src/runtime-adapters/input-lineage.ts',
]
const originals = Object.fromEntries(files.map((path) => [path, load(path)]))
const { build } = await import('esbuild')
async function bundle(previous) {
  const result = await build({
    stdin: {
      contents: `
   import * as L from './packages/server-core/src/runtime-adapters/input-lineage'
   import {deriveRequestContexts,deriveRequestContextEvents} from './${dir}trajectory-context'
   import {buildTrajectorySnapshot} from './${dir}trajectory-snapshot'
   import {collapseTurnRecords,deriveTrajectoryLayout,flattenTurnRecords} from './${dir}trajectory-layout'
   globalThis.${previous ? 'base' : 'next'}={...L,deriveRequestContexts,deriveRequestContextEvents,buildTrajectorySnapshot,collapseTurnRecords,deriveTrajectoryLayout,flattenTurnRecords}
 `,
      resolveDir: process.cwd(),
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'iife',
    write: false,
    plugins: previous
      ? [
          {
            name: 'baseline',
            setup(b) {
              b.onLoad({ filter: /\.ts$/ }, ({ path }) => {
                const source = files.find((file) => path.replaceAll('\\', '/').endsWith('/' + file))
                if (source) return { contents: originals[source], loader: 'ts' }
              })
            },
          },
        ]
      : [],
  })
  return result.outputFiles[0].text
}
function test() {
  const assert = require('node:assert/strict'),
    { base: a, next: b } = globalThis
  const results = {}
  const usage = {
    input: 200,
    output: 40,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 240,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  }
  function compare(name, make, before, after, check = (x) => x) {
    const samples = [[], []]
    const fixture = make()
    const expected = check(before(fixture))
    assert.deepEqual(expected, check(after(fixture)), name)
    for (let r = 0; r < 12; r++) {
      const data = make()
      for (const i of r % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now(),
          value = (i ? after : before)(data)
        const ms = performance.now() - start
        if (r >= 2) samples[i].push(ms)
        assert.deepEqual(check(value), expected, name)
      }
    }
    results[name] = samples
  }
  function make(n, kind) {
    const messages = Array.from({ length: n }, (_, i) => ({
      id: 'm' + i,
      role: i % 2 ? 'assistant' : 'user',
      content: 'x' + i,
    }))
    const m = messages.at(-1),
      a = messages.at(-3)
    m.role = 'user'
    m.inputSource = { kind: 'direct_user' }
    let lastSentMessageIds = [m.id]
    if (kind === 'first') {
      messages[0].delegationInput = { originGrant: { messageId: 'src-0' } }
      lastSentMessageIds = [messages[0].id]
    }
    if (kind === 'last') m.delegationInput = { originGrant: { messageId: 'src-end' } }
    if (kind === 'empty') lastSentMessageIds = []
    if (kind === 'missing') lastSentMessageIds = ['notfound']
    if (kind === 'continuation' || kind === 'cycle' || kind === 'multi') {
      a.delegationInput = { originGrant: { messageId: 'src-pre' } }
      m.inputSource = { kind: 'runtime_continuation', inputMessageIds: [a.id] }
      if (kind === 'cycle') a.inputSource = { kind: 'runtime_continuation', inputMessageIds: [m.id] }
      if (kind === 'multi') {
        m.delegationInput = { originGrant: { messageId: 'src-end' } }
        lastSentMessageIds = [m.id, a.id]
      }
    }
    return { messages, lastSentMessageIds }
  }

  const current = (m) =>
    m.messages.find(
      (entry) =>
        a.attributedRuntimeInputIds(m.messages, m.lastSentMessageIds).includes(entry.id) &&
        entry.delegationInput,
    )
  const once = (m) => b.originalDelegationInput(m.messages, m.lastSentMessageIds)
  for (const kind of ['first', 'last', 'direct', 'empty', 'missing', 'continuation', 'cycle', 'multi']) {
    const data = make(100, kind)
    assert.equal(current(data), once(data))
  }
  for (const kind of ['first', 'direct', 'continuation']) compare(kind, () => make(2400, kind), current, once)
  function batch(m, fast) {
    let count = 0
    for (let i = 0; i < 200; i++) {
      const input = fast
        ? b.activeTurnInputs(m.messages, m.lastSentMessageIds)[0]
        : m.messages.find((message) => m.lastSentMessageIds.includes(message.id))
      if (input?.inputSource?.kind === 'direct_user') count++
    }
    return count
  }
  compare(
    'stream',
    () => make(20000, 'direct'),
    (m) => batch(m, false),
    (m) => batch(m, true),
  )
  const turns = (n) =>
    Array.from({ length: 2 * n }, (_, i) => ({
      id: 'm' + i,
      timestamp: i + 1,
      turnId: 't' + Math.floor(i / 2),
      ...(i % 2
        ? { role: 'assistant', requestSeq: (i + 1) / 2, content: 'answer ' + i, usage }
        : { role: 'user', content: 'question ' + i }),
    }))
  for (let i = 0; i < 12; i++) {
    const messages = turns(20)
    for (let j = 1; j < messages.length; j += 2) {
      const m = messages[j]
      if (i % 3 === 1) m.requestSeq += j
      if (i % 4 === 1) m.id = 'duplicate'
      if (i % 3 === 0) delete m.usage
      if (i % 4 !== 0)
        m.contextSnapshot = {
          provider: 'pi',
          model: 'test',
          system: { hash: 's', textChars: 20 },
          tools: [],
          messages: [
            {
              role: 'toolResult',
              toolCallId: 'c',
              content: { textChars: j * 100, imageCount: j % 3, hash: 'h' + (j % 5) },
            },
          ],
        }
    }
    messages.splice(3, 0, {
      role: 'tool',
      id: 'tool',
      toolName: 'Read',
      toolUseId: 'c',
      toolStatus: 'completed',
      content: 'ok',
      toolResult: 'value',
      timestamp: 3,
    })
    const s = b.buildTrajectorySnapshot({ messages })
    const oldContexts = a.deriveRequestContexts(s),
      newContexts = b.deriveRequestContexts(s)
    assert.deepEqual(newContexts, oldContexts)
    assert.deepEqual(
      b.deriveRequestContextEvents(s, newContexts),
      a.deriveRequestContextEvents(s, oldContexts),
    )
  }
  const snapshot = () => b.buildTrajectorySnapshot({ messages: turns(1200) })
  const data = snapshot(),
    ca = a.deriveRequestContexts(data),
    cb = b.deriveRequestContexts(data)
  assert.equal(ca.length, 1200)
  for (let i = 0; i < ca.length; i++) assert.deepEqual(ca[i], cb[i])
  compare('context', snapshot, a.deriveRequestContexts, b.deriveRequestContexts, (x) => x.length)
  const n = 4000
  const messages = [
    { id: 'u', role: 'user', timestamp: 1, turnId: 't', content: 'inspect' },
    ...Array.from({ length: n }, (_, i) => ({
      id: 'm' + i,
      role: 'tool',
      timestamp: i + 2,
      turnId: 't',
      toolUseId: 'id' + i,
      toolStatus: 'completed',
      toolName: 'Read',
      content: 'ok',
    })),
    { id: 'a', role: 'assistant', timestamp: n + 2, turnId: 't', content: 'done', requestSeq: 1, usage },
  ]
  const records = b.flattenTurnRecords(b.deriveTrajectoryLayout(b.buildTrajectorySnapshot({ messages })))
  const folded = new Set(records.map((x) => x.turn).filter((x) => x !== null))
  compare(
    'collapse',
    () => records,
    (rs) => a.collapseTurnRecords(rs, folded),
    (rs) => b.collapseTurnRecords(rs, folded),
  )
  const details = []
  for (let r = 0; r < 10; r++) {
    const groups = b.deriveRequestContexts(snapshot()).at(-1).groups
    const begin = performance.now()
    assert.ok(groups.reduce((s, g) => s + g.items.length, 0) >= 2399)
    details.push(performance.now() - begin)
  }
  console.log(JSON.stringify({ results, details, versions: process.versions }))
}
const input = (await bundle(true)) + '\n' + (await bundle(false)) + '\n;(' + test.toString() + ')()'
const sha256 = createHash('sha256').update(input).digest('hex')
const groups = []
for (let i = 0; i < 10; i++) {
  const file = join(out, 'paired-' + i + '.json')
  if (process.argv.includes('--resume') && existsSync(file)) {
    const previous = JSON.parse(readFileSync(file, 'utf8'))
    const complete = ['first', 'direct', 'continuation', 'stream', 'context', 'collapse'].every(label => {
      const samples = previous.results[label]
      return samples?.length === 2 && samples.every(set => set.length === 10 && set.every(Number.isFinite))
    })
    if (!complete || previous.base !== base || previous.sha256 !== sha256
      || previous.versions.electron !== require('electron/package.json').version) {
      throw Error('Incompatible measurement group ' + file)
    }
    groups.push(previous.results)
    continue
  }
  const result = spawnSync(require('electron'), ['-'], {
    input,
    encoding: 'utf8',
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    windowsHide: true,
    timeout: 120000,
    maxBuffer: 2097152,
  })
  if (result.status !== 0) throw Error(result.stderr?.slice(0, 1800) || result.error)
  const data = JSON.parse(result.stdout)
  groups.push(data.results)
  writeFileSync(file, JSON.stringify({ base, sha256, ...data }), { flag: 'wx' })
  console.log('verified pair group', i)
}

const summary = summarizePairs(groups)
writeFileSync(join(out, 'comparison.json'), JSON.stringify({ base, sha256, summary }, null, 2) + '\n', {
  flag: 'wx',
})
console.table(summary)
