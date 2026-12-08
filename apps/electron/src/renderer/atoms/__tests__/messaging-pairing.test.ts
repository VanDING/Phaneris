import { describe, expect, it } from 'bun:test'
import { createStore } from 'jotai/vanilla'
import { CodedError, isErrorCode } from '@phaneris/shared/protocol'
import { messagingDialogAtom, requestMessagingPairingAtom } from '../messaging'

describe('session pairing', () => {
  it('keeps the selected platform and recognizes typed errors from the transport', async () => {
    const store = createStore()
    expect(isErrorCode('MESSAGING_NOT_CONNECTED')).toBe(true)
    expect(isErrorCode('RATE_LIMIT')).toBe(true)

    await store.set(requestMessagingPairingAtom, 'chat', 'wechat', async () => {
      throw new CodedError('MESSAGING_NOT_CONNECTED', 'Offline')
    })
    expect(store.get(messagingDialogAtom)).toMatchObject({
      platform: 'wechat', sessionId: 'chat', error: { kind: 'not_connected' },
    })

    await store.set(requestMessagingPairingAtom, 'chat', 'wecom', async () => {
      throw new CodedError('RATE_LIMIT', 'Try later')
    })
    expect(store.get(messagingDialogAtom)).toMatchObject({
      platform: 'wecom', sessionId: 'chat', error: { kind: 'rate_limited' },
    })
  })

  it('keeps a newer request when an earlier one resolves', async () => {
    const store = createStore()
    let finish!: (result: { code: string; expiresAt: number }) => void
    const previous = store.set(requestMessagingPairingAtom, 'first', 'wechat', () =>
      new Promise(resolve => { finish = resolve }),
    )
    await store.set(requestMessagingPairingAtom, 'second', 'whatsapp', async () =>
      ({ code: '222222', expiresAt: 2 }),
    )
    finish({ code: '111111', expiresAt: 1 })
    await previous

    expect(store.get(messagingDialogAtom)).toMatchObject({
      platform: 'whatsapp', sessionId: 'second', code: '222222',
    })
  })

  it('keeps a closed dialog closed when its request fails late', async () => {
    const store = createStore()
    let fail!: (error: Error) => void
    const request = store.set(requestMessagingPairingAtom, 'chat', 'telegram', () =>
      new Promise((_resolve, reject) => { fail = reject }),
    )
    store.set(messagingDialogAtom, { kind: 'closed' })
    fail(new Error('Telegram is not connected'))
    await request

    expect(store.get(messagingDialogAtom)).toEqual({ kind: 'closed' })
  })
})
