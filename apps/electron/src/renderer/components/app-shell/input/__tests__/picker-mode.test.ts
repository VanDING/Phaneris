/**
 * Truth table for `derivePickerMode`. The helper is small but its behavior
 * has been wrong before (issue #727 was a precedence ordering bug) — pinning
 * each row of the matrix here so future renames / reshufflings can't
 * silently regress to the trapped state.
 */

import { describe, test, expect } from 'bun:test'
import { derivePickerMode } from '../picker-mode'

describe('connection picker', () => {
  test.each([
    [true, null, 0, 'unavailable'],
    [true, 'one', 0, 'unavailable'],
    [true, 'one', 1, 'switcher'],
    [true, null, 2, 'switcher'],
    [false, null, 0, 'flat'],
    [false, null, 1, 'flat'],
    [false, 'one', 1, 'locked-single'],
    [false, 'one', 2, 'switcher'],
    [false, null, 2, 'switcher'],
    [false, 'one', 5, 'switcher'],
  ] as const)('unavailable=%s default=%s count=%i gives %s',
    (connectionUnavailable, connectionDefaultModel, connectionCount, expected) => {
      expect(derivePickerMode({ connectionUnavailable, connectionDefaultModel, connectionCount })).toBe(expected)
    })
})
