import type { ProfileActivity } from '@phaneris/shared/protocol'

const DAY = 86_400_000
const DAYS = 26 * 7

interface SessionDate {
  hidden?: boolean
  workspace: { remoteServer?: unknown }
  lastMessageAt?: number
  lastUsedAt?: number
  createdAt?: number
}

function localClock(timeZone?: string) {
  const options: Intl.DateTimeFormatOptions = {
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
  }
  try {
    return new Intl.DateTimeFormat('en-CA', { ...options, timeZone: timeZone || undefined })
  } catch {
    return new Intl.DateTimeFormat('en-CA', options)
  }
}

/** Use the same last-activity date as the session list, including archived chats.
 * SessionManager already has one entry per session. No transcript or usage read. */
export function summarizeSessionDates(
  metadata: Iterable<SessionDate>,
  zone?: string,
  now = new Date()
): ProfileActivity {
  const clock = localClock(zone)
  // Do arithmetic on calendar dates so DST transitions do not shift day boundaries.
  const partsAt = (time: number) => {
    const parts = Object.fromEntries(clock.formatToParts(time).map((p) => [p.type, p.value]))
    return { day: Date.UTC(+parts.year!, +parts.month! - 1, +parts.day!), hour: +parts.hour! }
  }
  const end = now.getTime()
  const today = partsAt(end).day
  const start = today - (DAYS - 1) * DAY
  const sessions = Array<number>(DAYS).fill(0)
  const hours = Array<number>(8).fill(0)

  for (const session of metadata) {
    if (session.hidden || session.workspace.remoteServer) continue
    const time = session.lastMessageAt || session.lastUsedAt || session.createdAt
    if (!time || !Number.isFinite(time) || time < start - DAY || time > end) continue
    const { day, hour } = partsAt(time)
    if (day < start || day > today) continue
    sessions[(day - start) / DAY]!++
    hours[Math.floor(hour / 3)]!++
  }
  return {
    today: new Date(today).toISOString().slice(0, 10),
    timeZone: clock.resolvedOptions().timeZone,
    sessions,
    hours,
  }
}
