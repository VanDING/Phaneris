import { describe, expect, it } from 'bun:test'
import { createInitialRead } from '../initial-reads'

describe('mount-time read sharing', () => {
  it('joins sibling effects only for the same client and workspace', async () => {
    let calls = 0
    const load = createInitialRead(async (client: { id: string }, key) => {
      calls++
      return client.id + key
    })
    const client = { id: 'first' }
    const first = load(client, 'a')
    expect(load(client, 'a')).toBe(first)
    const second = load(client, 'b')
    const otherClient = load({ id: 'second' }, 'a')
    expect(await Promise.all([first, second, otherClient])).toEqual(['firsta', 'firstb', 'seconda'])
    expect(calls).toBe(3)
  })

  it('cannot serve an outstanding read to a subsequent refresh', async () => {
    let resolve!: (value: string) => void
    const pending = new Promise<string>(done => { resolve = done })
    const client = { read: () => pending }
    const load = createInitialRead((api: typeof client) => api.read())
    const initial = load(client, 'a')
    await Promise.resolve()
    client.read = async () => 'fresh'
    expect(await load(client, 'a')).toBe('fresh')
    resolve('old')
    expect(await initial).toBe('old')
  })

  it('forgets failed reads before a retry', async () => {
    let calls = 0
    const load = createInitialRead(async () => {
      if (++calls === 1) throw new Error('disconnected')
      return 'reconnected'
    })
    const api = {}
    const failed = load(api, '')
    expect(load(api, '')).toBe(failed)
    await expect(failed).rejects.toThrow('disconnected')
    expect(await load(api, '')).toBe('reconnected')
  })
})
