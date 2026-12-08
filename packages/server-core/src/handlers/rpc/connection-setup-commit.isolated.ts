import { afterAll, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { LlmConnectionSetup } from '@phaneris/shared/protocol'
import type { RpcServer } from '@phaneris/server-core/transport'
import type { HandlerDeps } from '../handler-deps'

const root = mkdtempSync(join(tmpdir(), 'connection-setup-commit-'))
process.env.PHANERIS_CONFIG_DIR = root
const configPath = join(root, 'config.json')
writeFileSync(configPath, JSON.stringify({ workspaces: [], llmConnections: [], setupDeferred: true }))

afterAll(() => rmSync(root, { recursive: true, force: true }))

test('publishes a connection and its default only after setup succeeds', async () => {
  const { registerLlmConnectionsHandlers } = await import('./llm-connections')
  const { RPC_CHANNELS } = await import('@phaneris/shared/protocol')
  const { getCredentialManager } = await import('@phaneris/shared/credentials')
  const { createHeadlessPlatform } = await import('../../runtime/platform-headless')
  type SetupHandler = (context: unknown, setup: LlmConnectionSetup) => Promise<{ success: boolean }>
  const handlers = new Map<string, SetupHandler>()
  registerLlmConnectionsHandlers({
    handle: (name: string, handler: SetupHandler) => handlers.set(name, handler),
  } as unknown as RpcServer, {
    platform: createHeadlessPlatform(),
    sessionManager: { reinitializeAuth: async () => {}, refreshConnectionRuntime: async () => {} },
  } as unknown as HandlerDeps)
  const install = (setup: LlmConnectionSetup) => handlers.get(RPC_CHANNELS.settings.SETUP_LLM_CONNECTION)!({}, setup)
  const stored = () => readFileSync(configPath, 'utf8')
  const original = stored()
  const setup: LlmConnectionSetup = {
    slug: 'openai-cli', create: { name: 'CLI fixture' }, makeDefault: true,
    baseUrl: 'http://127.0.0.1:1/v1', credential: 'fixture-token',
    customEndpoint: { api: 'openai-completions' },
    models: ['fixture-model'], defaultModel: 'not-in-list',
  }
  expect((await install(setup)).success).toBe(false)
  expect(stored()).toBe(original)
  expect(await getCredentialManager().getLlmApiKey(setup.slug)).toBeNull()

  expect((await install({ ...setup, defaultModel: 'fixture-model' })).success).toBe(true)
  const result = JSON.parse(stored())
  expect(result.defaultLlmConnection).toBe(setup.slug)
  expect(result.llmConnections).toHaveLength(1)
  expect(result.llmConnections[0].defaultModel).toBe('fixture-model')
  expect(await getCredentialManager().getLlmApiKey(setup.slug)).toBe('fixture-token')

  const first = stored()
  expect((await install({ ...setup, credential: 'replacement-fixture-token' })).success).toBe(false)
  expect(stored()).toBe(first)
  expect(await getCredentialManager().getLlmApiKey(setup.slug)).toBe('fixture-token')
})
