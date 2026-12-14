import { describe, expect, it } from 'bun:test'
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
    approve: async () => true,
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

describe('single-window authorization', () => {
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
    expect(await turn.approve(ACT, 'c', args, false)).toBeTrue()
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
    expect(await turn.approve(ACT, 'c', args, false)).toBeFalse()
    turn.close()
    turn.close()
    expect(await turn.approve(ACT, 'new', args, false)).toBeFalse()
    expect(calls).toEqual(['sent', 'closed'])
  })
  it('fails closed on revocation or an uncertain write', async () => {
    let available = true
    const a = scope({
      available: () => available,
      approve: async () => {
        available = false
        return true
      },
    })
    expect(await a.turn.approve(ACT, 'c', args, false)).toBeFalse()
    expect(a.calls).toEqual([])
    const b = scope({
      run: async () => {
        throw Error('transport lost')
      },
    })
    await b.turn.approve(ACT, 'c', args, false)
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
