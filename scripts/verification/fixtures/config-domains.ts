import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import * as storage from '../../../packages/shared/src/config/storage.ts'

const dir = process.env.PHANERIS_CONFIG_DIR!
const checks: string[] = []
const path = join(dir, 'config.json')
const notes = join(dir, 'notes.txt')
writeFileSync(notes, 'independent file')
storage.ensureConfigDir()
assert.equal(readFileSync(notes, 'utf8'), 'independent file')
assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { workspaces: [], activeWorkspaceId: null, activeSessionId: null })
checks.push('first-setup-preserves-neighboring-files')

const project = join(dir, 'project')
for (const folder of ['labels', 'statuses']) {
  mkdirSync(join(project, folder), { recursive: true })
  writeFileSync(join(project, folder, 'config.json'), JSON.stringify({ name: folder }))
}
const workspace = await storage.addWorkspace({ rootPath: project, name: 'Project' })
assert.equal(storage.getActiveWorkspace()?.id, workspace.id)
for (const folder of ['labels', 'statuses']) {
  assert.equal(readFileSync(join(project, folder, 'config.json'), 'utf8'), JSON.stringify({ name: folder }))
}
const projectConfig = join(project, 'config.json')
const original = readFileSync(projectConfig, 'utf8')
writeFileSync(projectConfig, JSON.stringify({ id: 'other', name: 'Other' }))
assert.deepEqual(storage.getWorkspaces(), [])
await assert.rejects(storage.addWorkspace({ rootPath: project, name: 'Project' }))
assert.equal(JSON.parse(readFileSync(projectConfig, 'utf8')).id, 'other')
writeFileSync(projectConfig, original)
assert.equal(storage.getActiveWorkspace()?.id, workspace.id)
checks.push('project-registration-preserves-settings-and-identity')

const seed = { workspaces: [], activeWorkspaceId: null, activeSessionId: null,
  llmConnections: [{ slug: 'old', name: 'Old', providerType: 'pi', piAuthProvider: 'openai', authType: 'oauth', defaultModel: 'gpt-5' }],
  defaultLlmConnection: 'old' }
writeFileSync(path, '{broken')
assert.throws(() => storage.loadStoredConfig())
assert.equal(readFileSync(path, 'utf8'), '{broken')
checks.push('corrupt-preserved')
writeFileSync(path, JSON.stringify(seed))
assert.equal(storage.loadStoredConfig()?.llmConnections?.[0]?.slug, 'old')
assert.equal(readFileSync(path, 'utf8'), JSON.stringify(seed))
checks.push('read-without-rewrite')
await Promise.all([
  Promise.resolve().then(() => storage.setNotificationsEnabled(false)),
  Promise.resolve().then(() => storage.setSpellCheck(true)),
  Promise.resolve().then(() => storage.setSendMessageKey('cmd-enter')),
])
assert.equal(storage.getNotificationsEnabled(), false)
assert.equal(storage.getSpellCheck(), true)
assert.equal(storage.getSendMessageKey(), 'cmd-enter')
checks.push('concurrent-in-process-settings')
assert.equal(storage.loadConfigDefaults().defaults.sendMessageKey, 'enter')
checks.push('without-bundled-assets')
const preferences = await import('../../../packages/shared/src/config/appearance.ts')
const connections = await import('../../../packages/shared/src/config/connections.ts')
const repository = await import('../../../packages/shared/src/config/repository.ts')
assert.equal(preferences.setNotificationsEnabled, storage.setNotificationsEnabled)
assert.equal(repository.saveConfig, storage.saveConfig)
assert.equal(connections.getLlmConnection, storage.getLlmConnection)
preferences.setNotificationsEnabled(true)
assert.equal(storage.getNotificationsEnabled(), true)
checks.push('compatibility-owner-identity')
const before = connections.getLlmConnection('old')!
const beforeName = before.name
assert(connections.updateLlmConnection('old', { name: 'Refreshed' }))
assert.equal(storage.getLlmConnection('old')?.name, 'Refreshed')
assert.equal(before.name, beforeName)
assert.equal(storage.loadStoredConfig()?.defaultLlmConnection, 'old')
checks.push('connection-refresh')
const { getCredentialManager, CredentialManager } = await import('../../../packages/shared/src/credentials/index.ts')
const credentials = getCredentialManager()
await storage.setRemoteServerToken('remote', 'fixture-secret')
// Inject the actual persistence failure below CredentialManager's boolean compatibility API.
const backend = (credentials as unknown as { backend: { saveStoreSync: (...args: unknown[]) => void } }).backend
const saveStore = backend.saveStoreSync
backend.saveStoreSync = () => { throw new Error('fixture credential unavailable') }
try {
  await assert.rejects(storage.deleteRemoteServerToken('remote'), /credential unavailable/)
  assert.equal(storage.getRemoteServerTokenSync('remote'), 'fixture-secret')
  assert.equal((await credentials.get({ type: 'remote_server_token', workspaceId: 'remote' }))?.value, 'fixture-secret')
  assert.equal((await new CredentialManager().get({ type: 'remote_server_token', workspaceId: 'remote' }))?.value, 'fixture-secret')
} finally { backend.saveStoreSync = saveStore }
await storage.deleteRemoteServerToken('remote')
await storage.deleteRemoteServerToken('remote')
assert.equal(storage.getRemoteServerTokenSync('remote'), undefined)
checks.push('credential-failure-preserves-cache-and-vault')
const storedWorkspace = { id: 'remote-remove', slug: 'remote-remove', name: 'Remote', rootPath: join(dir, 'remote-workspace'), createdAt: 1,
  remoteServer: { url: 'ws://127.0.0.1:1', remoteWorkspaceId: 'remote' } }
mkdirSync(storedWorkspace.rootPath)
writeFileSync(join(storedWorkspace.rootPath, 'config.json'), JSON.stringify(storedWorkspace))
const beforeWorkspace = readFileSync(path, 'utf8')
const configuration = storage.loadStoredConfig()!
configuration.workspaces.push(storedWorkspace)
storage.saveConfig(configuration)
await storage.setRemoteServerToken(storedWorkspace.id, 'remove-secret')
const beforeRemoval = readFileSync(path, 'utf8')
backend.saveStoreSync = () => { throw new Error('fixture credential removal unavailable') }
try {
  await assert.rejects(storage.removeWorkspace(storedWorkspace.id), /credential removal unavailable/)
  assert.equal(readFileSync(path, 'utf8'), beforeRemoval)
  assert.equal(storage.getRemoteServerTokenSync(storedWorkspace.id), 'remove-secret')
} finally { backend.saveStoreSync = saveStore }
await storage.removeWorkspace(storedWorkspace.id)
checks.push('workspace-credential-failure-preserves-config-and-cache')
const sentinel = join(dir, 'workspaces', 'preserved', 'session.jsonl')
mkdirSync(join(sentinel, '..'), { recursive: true }); writeFileSync(sentinel, 'preserved conversation')
const { registerAuthHandlers } = await import('../../../packages/server-core/src/handlers/rpc/auth.ts')
const handlers = new Map<string, (...args: unknown[]) => Promise<unknown>>()
registerAuthHandlers({ handle: (channel: string, handler: (...args: unknown[]) => Promise<unknown>) => handlers.set(channel, handler) } as never,
  { platform: { logger: { info() {}, error() {} } } } as never)
const logout = handlers.get('auth:logout')!
await logout({}, { confirm: true })
assert.deepEqual(JSON.parse(readFileSync(path, 'utf8')), { workspaces: [], activeWorkspaceId: null, activeSessionId: null })
assert.equal(readFileSync(sentinel, 'utf8'), 'preserved conversation')
checks.push('logout-config-owner-preserves-workspace-data')
writeFileSync(path, beforeWorkspace)
const persisted = JSON.parse(readFileSync(path, 'utf8'))
assert(!JSON.stringify(persisted).includes('fixture-secret'))
console.log(JSON.stringify({ dir, checks, persisted }))
