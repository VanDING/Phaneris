import { expect, test } from 'bun:test'
import { Curve } from '@whiskeysockets/baileys'

test('verifies a generated signature and rejects invalid authentication material', () => {
  const key = Curve.generateKeyPair()
  const message = Buffer.from('Phaneris offline test fixture')
  expect(Curve.verify(key.public, message, Curve.sign(key.private, message))).toBe(true)
  expect(Curve.verify(key.public, message, Buffer.alloc(64))).toBe(false)
})
