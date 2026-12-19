import { expect, test } from 'bun:test'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { DurableRuntimeStore } from './store'
import { AssistantTaskStore } from '../assistant-tasks/store'
import { ContextMetadataStore } from '../context/metadata-store'
import { AutomationOccurrences } from '../automations/occurrences'

const stores: [string, (rootPath: string, id: string) => { close(): void }][] = [
  ['runtime.db', root => new DurableRuntimeStore(root, { databasePath: join(root, 'runtime.db') })],
  ['assistant/foreground/tasks.db', (rootPath, id) => new AssistantTaskStore({ rootPath, id })],
  ['context.db', (rootPath, id) => new ContextMetadataStore({ rootPath, id }, 'sample', undefined as never)],
  ['automation-occurrences.db', (root, id) => new AutomationOccurrences(root, id)],
]

for (const [file, open] of stores) {
  test(file + ' can reopen and respects workspace ownership', () => {
    const root = mkdtempSync(join(tmpdir(), 'store-reopen-'))
    try {
      open(root, 'a').close()
      open(root, 'a').close()
      if (file !== 'runtime.db') expect(() => open(root, 'b')).toThrow()
    } finally { rmSync(root, { recursive: true, force: true }) }
  })

  test(file + ' reports damaged data instead of resetting it', () => {
    const root = mkdtempSync(join(tmpdir(), 'store-damaged-'))
    const path = join(root, file)
    try {
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, 'broken database contents')
      expect(() => open(root, 'a')).toThrow()
      expect(readFileSync(path, 'utf8')).toBe('broken database contents')
    } finally { rmSync(root, { recursive: true, force: true }) }
  })
}
