import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '@phaneris/ui'
import { computeProfileActivity, type Activity } from './profile-activity'
import { useAtomValue } from 'jotai'
import { sessionMetaMapAtom } from '@/atoms/sessions'

export function ProfileActivityHeatmap({ zone }: { zone: string }) {
  const { t } = useTranslation()
  const sessions = useAtomValue(sessionMetaMapAtom)
  const [data, setData] = useState<Activity | null>()
  const [failed, setFailed] = useState(false)
  const [attempt, retry] = useState(0)
  useEffect(() => {
    const read = window.electronAPI.getProfileActivity
    if (!read) return
    let current = 0
    const refresh = async () => {
      const request = ++current
      try {
        const result = await read(zone)
        if (request !== current) return
        setData(result)
        setFailed(false)
      } catch {
        if (request === current) setFailed(true)
      }
    }
    void refresh()
    // Also cover midnight and activity in a different workspace window.
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh()
    }, 60_000)
    window.addEventListener('focus', refresh)
    return () => {
      current++
      window.clearInterval(timer)
      window.removeEventListener('focus', refresh)
    }
  }, [zone, sessions, attempt])

  if (!window.electronAPI.getProfileActivity || data === null) return <div className="h-6" />
  return (
    <div data-setting="settings.preferences.activity">
      {data && <ActivityCalendar key={data.today} data={data} />}
      {failed && (
        <p className="py-4" role="alert">
          {t('settings.profile.activityError')}{' '}
          <Button variant="outline" onClick={() => retry((n) => n + 1)}>
            {t('common.retry')}
          </Button>
        </p>
      )}
    </div>
  )
}

export function ActivityCalendar({ data }: { data: Activity }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? i18n.language
  const { days, active, streak, best, offset, columns, usual } = useMemo(
    () => computeProfileActivity(data),
    [data]
  )
  const [selected, setSelected] = useState(days.length - 1)
  const month = new Intl.DateTimeFormat(locale, { month: 'short', timeZone: 'UTC' })
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' })
  const stamp = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })
  const dates = Array.from(
    { length: columns },
    (_, i) => days[Math.min(days.length - 1, Math.max(0, i * 7 - offset + 3))].date
  )
  const caption = (i: number) =>
    !days[i].count
      ? t('settings.profile.noPosts', { date: stamp.format(days[i].date) })
      : t('settings.preferences.activityDay', {
          date: stamp.format(days[i].date),
          count: days[i].count,
        })
  const stat = (n: number) => (
    <>
      <b>{n}</b> {n === 1 ? t('settings.profile.oneDay') : t('settings.profile.days')}
    </>
  )
  return (
    <section className="personal-activity" aria-label={t('settings.preferences.activityAriaLabel')}>
      <div className="activity-stat">
        <h2 title={t('settings.preferences.activityDesc')}>{t('settings.preferences.activity')}</h2>
        <div className="activity-count">{stat(active)}</div>
        <dl>
          <div>
            <dt>{t('settings.profile.streak')}</dt>
            <dd>{stat(streak)}</dd>
          </div>
          <div>
            <dt>{t('settings.profile.best')}</dt>
            <dd>{stat(best)}</dd>
          </div>
        </dl>
        {usual && (
          <div className="usual">
            <span>{t('settings.profile.usual')}</span> {usual}
          </div>
        )}
      </div>
      <div className="calendar-block" style={{ '--cols': columns } as React.CSSProperties}>
        <div className="months" aria-hidden="true">
          {dates.map((date, i) => {
            if (
              i === columns - 1 ||
              (i === 0
                ? dates[2]?.getUTCMonth() !== date.getUTCMonth()
                : dates[i - 1].getUTCMonth() === date.getUTCMonth())
            )
              return null
            return (
              <span key={i} style={{ gridColumn: `${i + 1} / span 2` }}>
                {month.format(date)}
              </span>
            )
          })}
        </div>
        <div className="cal-days" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}>{i % 2 === 0 && weekday.format(Date.UTC(2024, 0, 1 + i))}</span>
          ))}
        </div>
        <div className="calendar" role="group" aria-label={t('settings.preferences.activityAriaLabel')}>
          {days.map(({ level, date }, i) => (
            <button
              className="craft-control"
              key={i}
              type="button"
              data-activity-day={date.toISOString().slice(0, 10)}
              style={{ gridColumn: Math.floor((offset + i) / 7) + 1, gridRow: ((offset + i) % 7) + 1 }}
              data-level={level}
              aria-pressed={selected === i}
              aria-label={caption(i)}
              tabIndex={selected === i ? 0 : -1}
              onFocus={() => setSelected(i)}
              onPointerEnter={() => setSelected(i)}
              onClick={() => setSelected(i)}
              onKeyDown={(event) => {
                const next = {
                  ArrowLeft: i - 7,
                  ArrowRight: i + 7,
                  ArrowUp: i - 1,
                  ArrowDown: i + 1,
                  Home: 0,
                  End: days.length - 1,
                }[event.key]
                if (next === undefined) return
                event.preventDefault()
                const cell = event.currentTarget.parentElement?.children[next] as HTMLElement | undefined
                cell?.focus({ preventScroll: true })
              }}
            />
          ))}
        </div>
        <div className="calendar-info">
          <span aria-live="polite">{caption(selected)}</span>
          <div className="key" aria-hidden="true">
            {t('settings.profile.less')}
            {[0, 1, 2, 3, 4].map((n) => (
              <i key={n} data-level={n} />
            ))}
            {t('settings.profile.more')}
          </div>
        </div>
      </div>
    </section>
  )
}
