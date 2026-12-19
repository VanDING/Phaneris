import { describe, it, expect } from 'bun:test'
import { parseLockContent, lockHolderMatchesLock, parseTasklistImageName } from './lock-identity.ts'

describe('parseTasklistImageName', () => {
  it('extracts the image name from a CSV data row', () => {
    expect(parseTasklistImageName('"Phaneris.exe","1234","Console","1","150,000 K"')).toBe('Phaneris.exe')
  })

  it('returns null for the no-tasks INFO message', () => {
    expect(parseTasklistImageName('INFO: No tasks are running which match the specified criteria.')).toBeNull()
  })

  it('returns null for empty or malformed output', () => {
    expect(parseTasklistImageName('')).toBeNull()
    expect(parseTasklistImageName('""')).toBeNull()
  })

  it('uses only the first row of multi-line output', () => {
    expect(parseTasklistImageName('"bun.exe","99","Console","1","10 K"\r\n"other.exe","100","Console","1","10 K"')).toBe('bun.exe')
  })
})

describe('lockHolderMatchesLock (#978)', () => {
  const lockWith = (execName: string) => ({ pid: 1234, startedAt: 1_000, execName })

  it('matches on identical execName', () => {
    expect(lockHolderMatchesLock(lockWith('Phaneris.exe'), 'Phaneris.exe')).toBe(true)
  })

  it('matches execName case-insensitively', () => {
    expect(lockHolderMatchesLock(lockWith('phaneris.exe'), 'Phaneris.EXE')).toBe(true)
  })

  it('matches a Bun process', () => {
    expect(lockHolderMatchesLock(lockWith('bun'), 'bun')).toBe(true)
  })

  it('rejects a different executable even when its name contains the product name', () => {
    // PID recycled onto e.g. a game process — must NOT keep the brick (#978)
    expect(lockHolderMatchesLock(lockWith('Phaneris.exe'), 'minecraft-launcher')).toBe(false)
  })

  it('keeps a live lock when the executable cannot be inspected', () => {
    expect(lockHolderMatchesLock(lockWith('Phaneris.exe'), null)).toBe(true)
  })

  it('accepts only complete current locks, without inferring identity', () => {
    const valid = lockWith('bun')
    expect(parseLockContent(JSON.stringify(valid))).toEqual(valid)
    for (const raw of ['1234', '1234x', '{}', '{"pid":1234,"startedAt":5}', '{',
      JSON.stringify({ ...valid, pid: -1 }), JSON.stringify({ ...valid, startedAt: 0 })]) {
      expect(parseLockContent(raw)).toBeNull()
    }
  })
})
