import { describe, expect, it } from 'bun:test'
import { computeProfileActivity } from './profile-activity'

const sample = (sessions: number[]) => computeProfileActivity({
  today: '2026-12-14', timeZone: 'Asia/Shanghai',
  sessions: [...Array(182 - sessions.length).fill(0), ...sessions], hours: [1, 0, 1, 0, 0, 2, 1, 9],
})

describe('personal activity', () => {
  it('separates active days from consecutive days and bins by conversations', () => {
    const result = sample([1, 2, 3, 4, 0, 6, 7, 11])
    expect(result.active).toBe(7)
    expect(result.best).toBe(4)
    expect(result.streak).toBe(3)
    expect(result.days.slice(-8).map(day => day.level)).toEqual([1, 2, 2, 3, 0, 3, 4, 4])
    expect(result.usual).toBeNull()
  })

  it('aligns Monday through Sunday and includes the last calendar day', () => {
    const result = sample(Array(14).fill(1))
    expect(result.days).toHaveLength(182)
    expect(result.days.at(-1)?.date.toISOString().slice(0, 10)).toBe('2026-12-14')
    expect((result.offset + 181) % 7).toBe(0)
    expect(result.usual).toBe('21:00–24:00')
  })

  it('requires activity today for a current streak', () => {
    expect(sample([1, 1, 0]).streak).toBe(0)
    expect(sample([]).active).toBe(0)
    expect(sample(Array(13).fill(1)).usual).toBeNull()
  })
})
