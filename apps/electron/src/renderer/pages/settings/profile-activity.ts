import type { ProfileActivity as Activity } from '@phaneris/shared/protocol'

export type { Activity }

const clock = (hour: number) => String(hour).padStart(2, '0') + ':00'

export function computeProfileActivity({ today, sessions, hours }: Activity) {
  let active = 0,
    streak = 0,
    best = 0
  const last = Date.parse(today)
  const days = sessions.map((count, i) => {
    const date = new Date(last - (sessions.length - 1 - i) * 86_400_000)
    if (count) {
      active++
      best = Math.max(best, ++streak)
    } else streak = 0
    return { count, date, level: count >= 7 ? 4 : count >= 4 ? 3 : count >= 2 ? 2 : count ? 1 : 0 }
  })
  const offset = (days[0].date.getUTCDay() + 6) % 7
  const columns = Math.ceil((offset + days.length) / 7)
  const peak = hours.indexOf(Math.max(...hours)) * 3
  return {
    days,
    active,
    streak,
    best,
    offset,
    columns,
    usual: active >= 14 ? `${clock(peak)}–${clock(peak + 3)}` : null,
  }
}
