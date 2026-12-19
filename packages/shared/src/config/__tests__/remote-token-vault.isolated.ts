/**
 * End-to-end regression coverage for the remote-server token vault.
 *
 * Runs as an isolated Bun process because `CONFIG_DIR` is captured at module
 * load time from PHANERIS_CONFIG_DIR. Setting it here before the dynamic import
 * keeps the test away from the developer's real ~/.phaneris profile.
 */
import { afterAll, describe, expect, it } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const configDir = mkdtempSync(join(tmpdir(), 'craft-remote-token-vault-'))
process.env.PHANERIS_CONFIG_DIR = configDir

const storage = await import('../storage.ts')
const { getCredentialManager } = await import('../../credentials/manager.ts')
const { SecureStorageBackend, setCredentialKeyProvider } = await import('../../credentials/backends/secure-storage.ts')

// The credential store normally lives in ~/.phaneris regardless of
// PHANERIS_CONFIG_DIR, so point the process-global manager at a temp file. The
// injected key provider keeps the test independent from the machine id.
setCredentialKeyProvider({ id: 'test:remote-token-vault', getKey: () => new Uint8Array(32).fill(7) })
const credentialManager = getCredentialManager()
;(credentialManager as unknown as { backend: InstanceType<typeof SecureStorageBackend> }).backend =
  new SecureStorageBackend(join(configDir, 'credentials.enc'))

const workspaceRoot = join(configDir, 'workspaces', 'remote-ws')
mkdirSync(workspaceRoot, { recursive: true })
writeFileSync(
  join(workspaceRoot, 'config.json'),
  JSON.stringify({ id: 'ws-remote', name: 'Remote', slug: 'remote-ws', createdAt: Date.now(), updatedAt: Date.now() }, null, 2),
  'utf-8',
)

const configPath = join(configDir, 'config.json')
const WORKSPACE_ID = 'ws-remote'

function writeRootConfig(remoteServer: Record<string, unknown>): void {
  writeFileSync(
    configPath,
    JSON.stringify(
      {
        workspaces: [
          {
            id: WORKSPACE_ID,
            name: 'Remote',
            rootPath: workspaceRoot,
            createdAt: Date.now(),
            remoteServer,
          },
        ],
        activeWorkspaceId: WORKSPACE_ID,
        activeSessionId: null,
      },
      null,
      2,
    ),
    'utf-8',
  )
}

describe('remote-server token vault', () => {
  it('rejects plaintext tokens without changing the file or importing them', () => {
    writeRootConfig({ url: 'ws://host:9100', token: 'plaintext-secret', remoteWorkspaceId: 'remote-1' })

    const before = readFileSync(configPath)
    expect(() => storage.loadStoredConfig()).toThrow()
    expect(readFileSync(configPath)).toEqual(before)
    expect(storage.getRemoteServerTokenSync(WORKSPACE_ID)).toBeUndefined()
  })

  it('keeps the stored token when reconnect metadata omits it, then replaces it when provided', async () => {
    writeRootConfig({ url: 'ws://host:9100', remoteWorkspaceId: 'remote-1' })
    await storage.setRemoteServerToken(WORKSPACE_ID, 'plaintext-secret')
    await storage.updateWorkspaceRemoteServer(WORKSPACE_ID, {
      url: 'ws://host:9200',
      remoteWorkspaceId: 'remote-1',
      allowInsecureTls: true,
    })

    expect(await storage.getRemoteServerToken(WORKSPACE_ID)).toBe('plaintext-secret')
    let persisted = JSON.parse(readFileSync(configPath, 'utf-8'))
    expect(persisted.workspaces[0].remoteServer).toEqual({
      url: 'ws://host:9200',
      remoteWorkspaceId: 'remote-1',
      allowInsecureTls: true,
    })

    await storage.updateWorkspaceRemoteServer(WORKSPACE_ID, {
      url: 'ws://host:9300',
      token: 'rotated-secret',
      remoteWorkspaceId: 'remote-1',
    })

    expect(await storage.getRemoteServerToken(WORKSPACE_ID)).toBe('rotated-secret')
    persisted = JSON.parse(readFileSync(configPath, 'utf-8'))
    expect(JSON.stringify(persisted)).not.toContain('rotated-secret')
  })

  it('does not publish a remote workspace or cache a token if secure storage fails', async () => {
    const backend = (credentialManager as unknown as { backend: { saveStoreSync: (...args: unknown[]) => void } }).backend
    const save = backend.saveStoreSync
    const before = readFileSync(configPath)
    const rootPath = join(configDir, 'unpublished')
    try {
      backend.saveStoreSync = () => { throw new Error('vault unavailable') }
      await expect(storage.addWorkspace({ name: 'Offline', rootPath },
        { url: 'ws://host:9100', remoteWorkspaceId: 'test', token: 'new-secret' })).rejects.toThrow(/vault unavailable/)
      expect(readFileSync(configPath)).toEqual(before)
      const id = JSON.parse(readFileSync(join(rootPath, 'config.json'), 'utf8')).id
      expect(storage.getRemoteServerTokenSync(id)).toBeUndefined()
      expect(await storage.getRemoteServerToken(id)).toBeNull()
    } finally { backend.saveStoreSync = save }
  })

  it('deletes the vault entry when the workspace is removed', async () => {
    expect(await storage.removeWorkspace(WORKSPACE_ID)).toBe(true)
    expect(await storage.getRemoteServerToken(WORKSPACE_ID)).toBeNull()
  })
})

afterAll(() => {
  rmSync(configDir, { recursive: true, force: true })
  delete process.env.PHANERIS_CONFIG_DIR
})
