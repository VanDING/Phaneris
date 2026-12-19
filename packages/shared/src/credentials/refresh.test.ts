import { expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { SecureStorageBackend } from './backends/secure-storage'

test('a late token refresh cannot resurrect a deleted or replaced account', async () => {
  const root = mkdtempSync(join(tmpdir(), 'refresh-test-'))
  try {
    const file = join(root, 'credentials.enc')
    const store = new SecureStorageBackend(file)
    const id = { type: 'llm_oauth' as const, connectionSlug: 'fixture' }
    const late = { value: 'expired', refreshToken: 'late' }
    await store.set(id, { value: 'initial', refreshToken: 'old' })
    await store.set(id, { value: 'current', refreshToken: 'new' }, 'old')
    await expect(store.set(id, late, 'old')).rejects.toThrow(/changed/)
    expect((await store.get(id))?.value).toBe('current')
    await store.delete(id)
    const before = readFileSync(file)
    await expect(store.set(id, late, 'new')).rejects.toThrow(/changed/)
    expect(await new SecureStorageBackend(file).get(id)).toBeNull()
    expect(readFileSync(file)).toEqual(before)
  } finally { rmSync(root, { recursive: true, force: true }) }
})
