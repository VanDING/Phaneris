import { expect, mock, test } from 'bun:test'

const pending: Array<(output: string) => void> = []
const calls: string[] = []
mock.module('node:child_process', () => ({
  execFile(command: string, args: string[], _options: unknown, done: (error: null, output: string) => void) {
    calls.push(args[0]!)
    pending.push(output => done(null, output))
  },
  execFileSync() { throw new Error('Status RPC must not wait synchronously') },
}))

const { getRtkStatus, getRtkStatusAsync, resetRtkPathCache } = await import('../rtk-detector')

test('two startup readers share one async detection and the sync consumer sees the same version', async () => {
  const first = getRtkStatusAsync()
  const second = getRtkStatusAsync()
  expect(calls).toEqual(['rtk'])
  pending.shift()!('/bin/rtk\r\n/other/rtk\r\n')
  await Promise.resolve()
  expect(calls).toEqual(['rtk', '--version'])
  pending.shift()!('rtk 0.50.0')
  const value = await first
  expect(value).toMatchObject({ installed: true, outdated: false, path: '/bin/rtk', version: '0.50.0' })
  expect(await second).toEqual(value)
  expect(getRtkStatus()).toEqual(value)
})

test('a force recheck fences an older pending result and keeps unsafe versions disabled', async () => {
  resetRtkPathCache()
  const old = getRtkStatusAsync()
  const fresh = getRtkStatusAsync({ forceRecheck: true })
  const finishOld = pending.shift()!
  pending.shift()!('/bin/rtk')
  await Promise.resolve()
  pending.shift()!('rtk 0.43.0')
  const value = await fresh
  expect(value).toMatchObject({ installed: true, outdated: true, path: null, foundPath: '/bin/rtk' })
  finishOld('')
  await old
  expect(getRtkStatus()).toEqual(value)
  expect(pending).toHaveLength(0)
})
