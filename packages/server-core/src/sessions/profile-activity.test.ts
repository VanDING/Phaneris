import { describe, expect, it } from 'bun:test'
import { summarizeSessionDates } from './profile-activity'

const time = Date.parse
const now = new Date('2026-12-14T10:00Z')
const midnight = time('2026-12-13T16:00Z')
const workspace = {}
const session = (lastMessageAt: number) => ({ workspace, lastMessageAt })

describe('profile session calendar', () => {
  it('uses a single list date per session, including archived and legacy metadata without messages', () => {
    const historical = {
      workspace,
      isArchived: true,
      createdAt: midnight - 1,
      lastUsedAt: midnight,
      lastMessageAt: midnight + 1,
      get messages(): never {
        throw new Error('The calendar must not read messages')
      },
    }
    const result = summarizeSessionDates(
      [
        historical,
        session(midnight),
        { workspace, lastUsedAt: midnight - 1 },
        { workspace, createdAt: midnight - 2 },
        { workspace },
        { ...session(midnight), hidden: true },
        { workspace: { remoteServer: {} }, lastMessageAt: midnight },
        session(now.getTime() + 1),
      ],
      'Asia/Shanghai',
      now
    )
    expect(result.today).toBe('2026-12-14')
    expect(result.sessions).toHaveLength(182)
    expect(result.sessions.slice(-2)).toEqual([2, 2])
    expect(result.sessions.reduce((a, b) => a + b)).toBe(4)
    expect(result.hours).toEqual([2, 0, 0, 0, 0, 0, 0, 2])
  })

  it('moves a later reply to the new day and removes deleted sessions without a usage refresh', () => {
    const rows = new Map([
      ['old', session(midnight - 1)],
      ['new', session(midnight)],
    ])
    const read = () => summarizeSessionDates(rows.values(), 'Asia/Shanghai', now).sessions.slice(-2)
    expect(read()).toEqual([1, 1])
    rows.set('old', session(midnight + 1))
    expect(read()).toEqual([0, 2])
    rows.delete('new')
    expect(read()).toEqual([0, 1])
  })

  it('keeps the 182-day window across daylight saving time and handles an invalid time zone', () => {
    const rows = [
      '2026-03-08T06:59Z',
      '2026-03-08T07:00Z',
      '2026-03-09T04:00Z',
      '2025-09-09T04:00Z',
      '2025-09-09T03:59Z',
    ].map((iso) => session(time(iso)))
    const result = summarizeSessionDates(rows, 'America/New_York', new Date('2026-03-09T13:00Z'))
    expect(result.sessions[0]).toBe(1)
    expect(result.sessions.slice(-2)).toEqual([2, 1])
    expect(result.hours).toEqual([3, 1, 0, 0, 0, 0, 0, 0])
    expect(summarizeSessionDates([], 'Not/A_Zone').timeZone).toBe(
      Intl.DateTimeFormat().resolvedOptions().timeZone
    )
  })
})
