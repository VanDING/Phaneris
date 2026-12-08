import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CONSOLE_LOGGER } from '../runtime'
import { SessionSourceRuntime } from './session-source-runtime'

test('serializes hot reload and explicit selection, including a later empty selection', async () => {
  const root = mkdtempSync(join(tmpdir(), 'session-sources-test-'))
  const running = Promise.withResolvers<void>()
  const settle = Promise.withResolvers<void>()
  let selected = ['a']
  const applied: string[][] = []
  const backend = {
    setAllSources() {},
    getSummarizeCallback: () => async () => null,
    setSourceServers: async (_mcp: unknown, _api: unknown, slugs: string[] = []) => {
      if (!applied.length) {
        running.resolve()
        await settle.promise
      }
      applied.push(slugs)
    },
  }
  try {
    for (const slug of ['a', 'b']) {
      const path = join(root, 'sources', slug)
      mkdirSync(path, { recursive: true })
      writeFileSync(join(path, 'config.json'), JSON.stringify({ id: slug, slug, name: slug, type: 'local', enabled: true, local: { path } }))
    }
    const runtime = new SessionSourceRuntime({
      workspaceRootPath: root, sessionPath: () => root, enabled: () => selected, select: value => { selected = value },
      backend: () => backend, alive: () => true, changed() {}, tokenRefreshManager: () => undefined, log: CONSOLE_LOGGER,
    })
    const reload = runtime.reload()
    await running.promise
    const selection = runtime.replaceSelection(['a', 'b'], async () => {})
    settle.resolve()
    await Promise.all([reload, selection])
    expect(applied).toEqual([['a'], ['a', 'b']])
    expect((await runtime.prepare()).intendedSlugs).toEqual(['a', 'b'])

    await runtime.replaceSelection([], async () => {})
    expect(applied.at(-1)).toEqual([])
    expect((await runtime.prepare()).intendedSlugs).toEqual([])
  } finally {
    settle.resolve()
    rmSync(root, { recursive: true, force: true })
  }
})
