import { describe, expect, it } from 'bun:test'
import { PermissionManager } from '../core/permission-manager'
import { runPreToolUseChecks, type PreToolUseInput } from '../core/pre-tool-use'
import { applyGuardedModeCheck } from '../core/guarded-mode'
import { cleanupModeState, setPermissionMode, setGuardedModeActiveResolver } from '../mode-manager'
import { randomUUID } from 'node:crypto'
import { ACT, OBSERVE, computerInput, type ComputerTurn } from '../computer-use'
import { ComputerRun } from '../computer-run'
import { canonicalToolArgsHash, durableToolOperationId } from '../../durable-runtime/identity'
import { computerToolDefs, getSessionToolProxyDefs } from '../backend/pi/session-tool-defs'
import { extractPiSourceBlocks } from '../backend/pi/source-blocks'
import { redactBrowserHistory } from '../../utils/browser-input-privacy'

const grant = { write: true, vision: true }
const args = { action: 'fill', observationId: randomUUID(), ref: 'e1', value: 'private form field' }
const request = { sessionId: 's', runOperationId: 'r', toolName: ACT, providerToolCallId: 'c', args }
const prepared = {
  operationId: durableToolOperationId('r', 'c'),
  idempotencyKey: 'key',
  canonicalArgsHash: canonicalToolArgsHash(ACT, args),
  status: 'definitely_not_dispatched' as const,
  created: true,
  recoveryMode: 'never_auto_retry' as const,
  committedSeq: 10,
}
const id = { ...prepared, runOperationId: 'r' }
const signal = new AbortController().signal
function scope(override: Partial<ComputerTurn> = {}) {
  const calls: string[] = []
  const turn = new ComputerRun('r', {
    grant,
    available: () => true,
    describe: async () => ({ target: 'w1', role: 'Edit', effect: 'fill' }),
    close: () => calls.push('closed'),
    run: async () => {
      calls.push('sent')
      return { content: 'verified', isError: false }
    },
    ...override,
  })
  turn.checkModel('r', 'fixture', 'fixture')
  return { turn, calls }
}

describe('session-controlled computer use', () => {
  it('restricts comparisons to a small set of distinct aliases with no visual or file access', () => {
    const targets = ['w1', 'w2']
    expect(computerInput(OBSERVE, { targets, query: 'Title' }, { write: false, vision: false })).toBeDefined()
    expect(computerInput(OBSERVE, { target: 'w2', changesOnly: true }, grant)).toBeDefined()
    for (const invalid of [
      { targets, screenshot: true }, { targets, target: 'w1' }, { targets, list: true }, { targets, selectedFiles: true },
      { targets: ['w1', 'w1'] }, { targets: ['w1', 'w2', 'w3', 'w4', 'w5'] }, { targets: ['w1', 'cmd'] },
      { targets, changesOnly: true }, { changesOnly: true, query: 'Title' }, { changesOnly: true, screenshot: true },
    ]) expect(computerInput(OBSERVE, invalid, grant)).toBeUndefined()
  })
  it('validates editing intents, frontmost keys and desktop-only actions separately', () => {
    const { value, ...base } = args
    const text = '一行文本\r\n第二行。'.repeat(600)
    for (const op of [
      { action: 'clear' },
      { action: 'fill', value: text },
      { action: 'append', value },
      { action: 'type', text },
      { action: 'activate' },
      { action: 'hotkey', keys: ['Ctrl', 'a'] },
      { action: 'press', key: 'Enter' },
    ]) {
      const input = { ...base, ...op }
      expect<unknown>(computerInput(ACT, input, grant)).toEqual(input)
      expect(computerInput(ACT, input, { ...grant, write: false })).toBeUndefined()
      const item = redactBrowserHistory({ name: ACT, type: 'toolCall', arguments: input })
      expect<unknown>(item.arguments).toEqual({ action: op.action })
    }
    for (const op of [
      { action: 'clear', value },
      { action: 'press', key: 'ctrl+a' },
      { action: 'type', text: '\u0000' },
      { action: 'hotkey', keys: ['ctrl', 'alt', 'escape'] },
      { action: 'hotkey', keys: ['ctrl', 'ctrl', 's'] },
      { action: 'click', point: [0.5, 2] },
    ])
      expect(computerInput(ACT, { ...base, ...op }, { ...grant, desktop: true })).toBeUndefined()
    for (const op of [
      { action: 'drag', from: [0.1, 0.2], to: [0.5, 0.5] },
      { action: 'launch' },
      { action: 'click', point: [0.2, 0.7] },
    ]) {
      expect(computerInput(ACT, { ...base, ...op }, grant)).toBeUndefined()
      expect(computerInput(ACT, { ...base, ...op }, { ...grant, desktop: true })).toBeDefined()
    }
  })
  it('binds gestures to image refs and elevation to a window without accepting paths or commands', () => {
    const base = { observationId: randomUUID(), ref: 'e0' }
    const drag = {
      ...base,
      action: 'drag_to',
      destination: 'w2',
      destinationObservationId: randomUUID(),
      from: [0.25, 1],
      to: [0.5, 0],
    }
    const drop = { ...base, action: 'drop_files', intent: 'copy', files: ['f1', 'f22'], to: [0.2, 0.7] }
    const elevate = { ...base, action: 'elevate' }
    expect(computerInput(ACT, elevate, grant)).toBeUndefined()
    for (const input of [drag, drop, elevate]) {
      expect<unknown>(computerInput(ACT, input, { ...grant, elevated: true })).toEqual(input)
      expect(computerInput(ACT, input, { ...grant, write: false })).toBeUndefined()
      expect<unknown>(redactBrowserHistory({ name: ACT, type: 'toolCall', arguments: input }).arguments).toEqual({
        action: input.action,
      })
    }
    for (const invalid of [
      { ...drag, from: [-1, 0.5] },
      { ...drag, destination: '1' },
      { ...drag, destinationObservationId: undefined },
      { ...drop, files: ['C:\\private.txt'] },
      { ...drop, files: ['f1', 'f1'] },
      { ...drop, intent: 'unknown' },
      { ...elevate, command: 'cmd' },
      { ...elevate, ref: 'e5' },
    ])
      expect(computerInput(ACT, invalid, grant)).toBeUndefined()
    for (const input of [drag, drop]) expect(computerInput(ACT, input, { write: true, vision: false })).toBeUndefined()
    expect(
      computerInput(OBSERVE, { target: 'w1', selectedFiles: true }, { write: false, vision: true }),
    ).toBeUndefined()
    const textOnly = computerToolDefs({ write: true, vision: false })
    expect(textOnly.find((d) => d.name === ACT)?.inputSchema.properties).not.toHaveProperty('files')
    expect(textOnly.find((d) => d.name === OBSERVE)?.inputSchema.properties).not.toHaveProperty('selectedFiles')
    expect(computerToolDefs(grant).find((d) => d.name === ACT)?.inputSchema.properties).toHaveProperty(
      'destinationObservationId',
    )
  })
  it('uses live session modes and scopes remembered edits by run, mode, target and effect', async () => {
    const sessionId = randomUUID()
    const permissionManager = new PermissionManager({ sessionId })
    const { turn } = scope()
    const facts = await turn.describe(ACT, 'edit', args, 1)
    const ctx: PreToolUseInput = {
      sessionId,
      toolName: ACT,
      input: args,
      permissionMode: 'ask',
      workspaceRootPath: process.cwd(),
      workspaceId: sessionId,
      workingDirectory: process.cwd(),
      activeSourceSlugs: [],
      allSourceSlugs: [],
      hasSourceActivation: false,
      permissionManager,
      computer: facts!.policy,
    }
    const check = () => runPreToolUseChecks(ctx)
    const mode = (m: PreToolUseInput['permissionMode']) => setPermissionMode(sessionId, m, { changedBy: 'user' })
    try {
      setGuardedModeActiveResolver(() => true)
      mode('safe')
      expect(check().type).toBe('block')
      expect(
        runPreToolUseChecks({ ...ctx, toolName: OBSERVE, computer: undefined, input: { screenshot: true } }).type,
      ).toBe('allow')
      mode('ask')
      permissionManager.whitelistCommand(ACT)
      const decision = check()
      expect(decision.type).toBe('prompt')
      if (decision.type !== 'prompt' || !decision.remember) throw Error('missing scope')
      permissionManager.remember(decision.remember)
      expect(check().type).toBe('allow')
      for (const [target, effect, version, runId] of [
        ['w2', 'fill', 1, 'r'],
        ['w1', 'replace', 1, 'r'],
        ['w1', 'fill', 2, 'r'],
        ['w1', 'fill', 1, 'new'],
        ['w1', 'external', 1, 'r'],
      ] as const) {
        const other = new ComputerRun(runId, {
          grant,
          available: () => true,
          close: () => {},
          describe: async () => ({ target, effect, role: 'Edit' }),
          run: async () => ({ content: '', isError: false }),
        })
        other.checkModel(runId, 'fixture', 'fixture')
        const ref = await other.describe(ACT, 'another', args, version)
        expect(runPreToolUseChecks({ ...ctx, computer: ref!.policy }).type).toBe('prompt')
      }
      mode('guarded')
      const guard = { isActive: () => true, check: async () => ({ risks: [] }) }
      const guarded = await applyGuardedModeCheck(check(), ctx, {
        ...guard,
        check: async (call) => {
          expect(JSON.stringify(call)).not.toContain(args.value)
          expect(call.arguments?.effect).toBe('fill')
          return { risks: [] }
        },
      })
      expect(guarded.type).toBe('allow')
      for (const effect of [
        'unknown',
        'external',
        'destructive',
        'clipboard',
        'drag',
        'upload',
        'copy',
        'move',
        'import',
        'admin',
        'elevate',
      ] as const)
        expect(
          (await applyGuardedModeCheck(check(), { ...ctx, computer: { ...facts!.policy!, effect } }, guard)).type,
        ).toBe('prompt')
      expect((await applyGuardedModeCheck(check(), ctx, { ...guard, check: async () => null })).type).toBe('prompt')
      setGuardedModeActiveResolver(() => false)
      expect(runPreToolUseChecks({ ...ctx, computer: undefined }).type).toBe('prompt')
      mode('allow-all')
      expect(runPreToolUseChecks({ ...ctx, computer: undefined }).type).toBe('allow')
    } finally {
      turn.close()
      cleanupModeState(sessionId)
      setGuardedModeActiveResolver(null)
    }
  })
  it('exposes only the permitted direct definitions', () => {
    expect(getSessionToolProxyDefs().some((d) => [ACT, OBSERVE].includes(d.name))).toBeFalse()
    expect(computerToolDefs()).toEqual([])
    const defs = computerToolDefs({ write: false, vision: false })
    expect(defs.map((d) => d.name)).toEqual([OBSERVE])
    expect(defs[0]?.inputSchema.properties).not.toHaveProperty('screenshot')
    expect(computerToolDefs(grant)[0]?.inputSchema.properties).toHaveProperty('screenshot')
    expect(computerToolDefs(grant).every((d) => d.exposure === 'model-only')).toBeTrue()
  })
  it('rejects extra fields, mismatched actions, raw handles, clipboard, screenshots and writes without consent', () => {
    for (const invalid of [
      { ...args, pid: 1 },
      { ...args, x: 5 },
      { ...args, action: 'click' },
      { ...args, action: 'paste' },
      { ...args, observationId: 'bad' },
    ])
      expect(computerInput(ACT, invalid, grant)).toBeUndefined()
    expect(computerInput(ACT, args, { ...grant, write: false })).toBeUndefined()
    expect(computerInput(OBSERVE, { screenshot: true }, { ...grant, vision: false })).toBeUndefined()
    expect(computerInput(OBSERVE, { window_id: '12' }, grant)).toBeUndefined()
  })
  it('requires T1, exact args and a fresh approval, and fences the model until T2', async () => {
    const { turn, calls } = scope()
    expect((await turn.execute(ACT, args, id, signal)).isError).toBeTrue()
    expect((await turn.describe(ACT, 'c', args, 1))?.bind()).toBeTrue()
    expect(turn.preparedFor({ ...request, runOperationId: 'other' })).toBeFalse()
    expect(turn.preparedFor({ ...request, args: { ...args, value: 'changed' } })).toBeFalse()
    expect(() => turn.commit(request, { ...prepared, created: false })).toThrow()
    expect(() => turn.commit(request, { ...prepared, recoveryMode: 'safe_replay' })).toThrow()
    turn.commit(request, prepared)
    expect(() => turn.checkModel('r', 'fixture', 'fixture')).toThrow()
    expect((await turn.execute(ACT, args, { ...id, idempotencyKey: 'other' }, signal)).isError).toBeTrue()
    expect((await turn.execute(ACT, args, id, signal)).isError).toBeFalse()
    expect((await turn.execute(ACT, args, id, signal)).isError).toBeTrue()
    turn.settle(id.operationId)
    turn.checkModel('r', 'fixture', 'fixture')
    expect(() => turn.checkModel('r', 'fixture', 'other')).toThrow()
    expect(await turn.describe(ACT, 'c', args, 1)).toBeUndefined()
    turn.close()
    turn.close()
    expect(await turn.describe(ACT, 'new', args, 1)).toBeUndefined()
    expect(calls).toEqual(['sent', 'closed'])
  })
  it('fails closed on revocation or an uncertain write', async () => {
    let available = true
    const a = scope({
      available: () => available,
      describe: async () => {
        available = false
        return { target: 'w1', role: 'Edit', effect: 'fill' }
      },
    })
    expect(await a.turn.describe(ACT, 'c', args, 1)).toBeUndefined()
    expect(a.calls).toEqual([])
    const b = scope({
      run: async () => {
        throw Error('transport lost')
      },
    })
    ;(await b.turn.describe(ACT, 'c', args, 1))?.bind()
    b.turn.commit(request, prepared)
    expect((await b.turn.execute(ACT, args, id, signal)).computerUnknown).toBeTrue()
  })
  it('strips input from output blocks and Pi journal without changing executed values', () => {
    const message = { content: [{ type: 'toolCall', name: ACT, arguments: args }] }
    for (const copy of [extractPiSourceBlocks(message), redactBrowserHistory(message)]) {
      expect(JSON.stringify(copy)).not.toContain(args.value)
      expect(JSON.stringify(copy)).not.toContain(args.observationId)
    }
    expect(message.content[0]?.arguments.value).toEqual('private form field')
  })
})
