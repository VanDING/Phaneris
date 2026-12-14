import { useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, RefreshCw } from '@phaneris/ui/icons'
import { Button } from '@phaneris/ui'
import type { PersonalUsagePeriod, PersonalUsageTotals } from '@phaneris/shared/protocol'
import { SettingsSegmentedControl } from '@/components/settings'
import { SettingsHeading } from './SettingsHeading'
import { usePersonalUsage } from './usePersonalUsage'
import './usage.css'

type Period = 'recent' | 'all'
type Metric = 'tokens' | 'requests' | 'cost'
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const tokens = (value: PersonalUsageTotals) => value.input + value.output + value.cacheRead + value.cacheWrite
const DAY = 86_400_000
const dates = (start: string, end: string) => {
  const first = Date.parse(start),
    last = Date.parse(end)
  return Array.from({ length: Math.max(1, Math.round((last - first) / DAY) + 1) }, (_, i) =>
    new Date(first + i * DAY).toISOString().slice(0, 10)
  )
}

function Trend({
  report,
  start,
  end,
  period,
  locale,
  metric,
  setMetric,
}: {
  report: PersonalUsagePeriod
  start: string
  end: string
  period: Period
  locale: string
  metric: Metric
  setMetric: (next: Metric) => void
}) {
  const { t } = useTranslation()
  const [cursor, setCursor] = useState<number | null>(null)
  const fmt = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
  const currency = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' })
  const dateFormat = new Intl.DateTimeFormat(locale, { month: 'numeric', day: 'numeric', timeZone: 'UTC' })
  const days = useMemo(() => dates(start, end), [start, end])
  const step = period === 'recent' ? 1 : 7 * Math.max(1, Math.ceil(days.length / 420))
  const byDate = new Map(report.days.map((row) => [row.date, row]))
  const buckets = Array.from({ length: Math.ceil(days.length / step) }, (_, index) => {
    const keys = days.slice(index * step, (index + 1) * step)
    const rows = keys.flatMap((date) => {
      const data = byDate.get(date)
      return data ? [data] : []
    })
    const known = metric === 'cost' ? sum(rows.map((r) => r.priced)) : sum(rows.map((r) => r.metered))
    const value =
      metric === 'requests'
        ? sum(rows.map((r) => r.requests))
        : !rows.length
          ? 0
          : known
            ? sum(rows.map((r) => r[metric]))
            : null
    return { first: keys[0]!, last: keys.at(-1)!, value }
  })
  const peak = Math.max(metric === 'cost' ? 0.01 : 1, ...buckets.map((row) => row.value ?? 0))
  const scale = 10 ** Math.floor(Math.log10(peak))
  const max = Math.ceil(peak / scale) * scale
  const format = (v: number) => (metric === 'cost' ? currency.format(v) : fmt.format(v))
  const active = Math.min(cursor ?? buckets.length - 1, buckets.length - 1)
  const title = step === 1 ? t('settings.usage.trend') : t('settings.usage.interval', { days: step })
  const hasValues =
    metric === 'cost'
      ? report.totals.priced > 0
      : metric === 'tokens'
        ? report.totals.metered > 0
        : report.totals.requests > 0
  const date = (key: string) => dateFormat.format(Date.parse(key))
  const label = (item: (typeof buckets)[number]) =>
    item.first === item.last ? date(item.first) : date(item.first) + ' – ' + date(item.last)
  const value = (v: number | null) => (v !== null ? format(v) : metric === 'cost' ? t('settings.usage.unpriced') : '—')
  const current = buckets[active]!
  const intervals = metric === 'requests' && max < 4 ? max : 4
  return (
    <section className="usage-trend">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-title font-semibold">{title}</h2>
        <SettingsSegmentedControl<Metric>
          aria-label={title}
          value={metric}
          onValueChange={setMetric}
          options={[
            { value: 'tokens', label: 'Token' },
            { value: 'requests', label: t('settings.usage.requests') },
            { value: 'cost', label: t('run.metric.cost') },
          ]}
        />
      </div>
      {hasValues ? (
        <>
          <div aria-live="polite" className="usage-reading">
            {label(current)} <b>{value(current.value)}</b>
          </div>
          <div className="usage-plot" role="group" aria-label={t('settings.usage.trendKeyboard')}>
            {Array.from({ length: intervals + 1 }, (_, i) => (
              <div aria-hidden="true" className="usage-axis" key={i} style={{ bottom: (i / intervals) * 100 + '%' }}>
                <span>{format((max * i) / intervals)}</span>
              </div>
            ))}
            <div className="usage-columns">
              {buckets.map((item, i) => (
                <button
                  className="craft-control"
                  type="button"
                  key={item.first}
                  aria-pressed={active === i}
                  aria-label={label(item) + ' · ' + value(item.value)}
                  tabIndex={active === i ? 0 : -1}
                  onFocus={() => setCursor(i)}
                  onPointerEnter={() => setCursor(i)}
                  onClick={() => setCursor(i)}
                  onKeyDown={(e) => {
                    const next = { ArrowLeft: i - 1, ArrowRight: i + 1, Home: 0, End: buckets.length - 1 }[e.key]
                    if (next === undefined) return
                    e.preventDefault()
                    const sibling = e.currentTarget.parentElement?.children[next] as HTMLElement | undefined
                    sibling?.focus({ preventScroll: true })
                  }}
                >
                  <span style={{ height: ((item.value ?? 0) * 100) / max + '%', minHeight: item.value ? 2 : 0 }} />
                </button>
              ))}
            </div>
            <div className="usage-dates" aria-hidden="true">
              {Array.from(
                new Set([0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.round((buckets.length - 1) * ratio)))
              ).map((i) => (
                <span key={i}>{date(buckets[i]!.first)}</span>
              ))}
            </div>
          </div>
        </>
      ) : (
        <p className="py-6 text-text-secondary">
          {metric === 'cost' ? t('settings.usage.unpriced') : t('run.overview.notRecorded')}
        </p>
      )}
    </section>
  )
}

const outcomes = ['changed', 'unchanged', 'fallback', 'discarded', 'unconfirmed'] as const
const decisionFills = ['bg-accent', 'bg-success', 'bg-info', 'bg-destructive', 'bg-text-secondary'] as const
const tokenFills = ['bg-foreground/35', 'bg-accent', 'bg-accent/45', 'bg-foreground/65'] as const

function Composition({ labels, values, fills }: { labels: string[]; values: number[]; fills: readonly string[] }) {
  const { i18n } = useTranslation()
  const fmt = new Intl.NumberFormat(i18n.resolvedLanguage, { style: 'percent', maximumFractionDigits: 1 })
  const total = sum(values)
  return (
    <>
      <div aria-hidden="true" className="flex h-2.5 gap-0.5 overflow-hidden rounded-shape-sm bg-muted">
        {values.map((value, i) => value > 0 && <span key={labels[i]} style={{ flex: value }} className={fills[i]} />)}
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-body">
        {labels.map((label, i) => (
          <div key={label} className="flex flex-wrap gap-x-2 gap-y-0.5">
            <dt className="flex items-center gap-1.5 text-text-secondary">
              <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${fills[i]}`} />
              {label}
            </dt>
            <dd className="ms-auto">{total ? fmt.format(values[i]! / total) : '—'}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

function Bars({ rows, scale }: { rows: Array<{ label: string; value: number; detail: string }>; scale: number }) {
  return (
    <dl className="space-y-1.5 text-body">
      {rows.map(({ label, value, detail }, i) => (
        <div key={i} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2">
          <dt className="truncate text-text-secondary" title={label}>
            {label}
          </dt>
          <dd aria-hidden="true" className="h-1.5 overflow-hidden rounded-shape-sm bg-muted">
            <div
              className="h-full rounded-shape-sm bg-accent"
              style={{ width: `${(scale ? value / scale : 0) * 100}%` }}
            />
          </dd>
          <dd className="min-w-[3ch] text-end">{detail}</dd>
        </div>
      ))}
    </dl>
  )
}

function UsageDetails({ data, locale }: { data: PersonalUsagePeriod; locale: string }) {
  const { t } = useTranslation()
  const number = new Intl.NumberFormat(locale)
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
  const currency = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' })
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })
  const duration = new Intl.NumberFormat(locale, { style: 'unit', unit: 'second', maximumFractionDigits: 2 })
  const rate = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const displayTime = (v: number | null) => (v === null ? '—' : duration.format(v / 1000))
  const share = (value: number, total: number) => (total ? percent.format(value / total) : '—')
  const title = (label: string) => <h3 className="mb-3 text-body font-semibold">{label}</h3>
  const note = (label: string) => <p className="mt-2 text-small text-text-secondary">{label}</p>
  const totals = data.totals
  const totalTokens = tokens(totals)
  const tabs = [
    t('settings.usage.model'),
    t('settings.usage.mix'),
    t('settings.usage.activity'),
    t('settings.nav.tools'),
    t('settings.usage.speed'),
  ]
  const [tab, setTab] = useState(0)
  const [sort, setSort] = useState<Metric>('tokens')
  const [descending, setDescending] = useState(true)
  const rows = data.models.map((model) => ({ ...model, tokens: tokens(model) }))
  const known = (model: (typeof rows)[number]) =>
    sort === 'cost' ? !!model.priced : sort === 'tokens' ? !!model.metered : true
  rows.sort((a, b) => Number(known(b)) - Number(known(a)) || (b[sort] - a[sort]) * (descending ? 1 : -1))
  function column(key: Metric, label: string) {
    return (
      <th scope="col" aria-sort={sort !== key ? 'none' : descending ? 'descending' : 'ascending'}>
        <button
          className="craft-control"
          type="button"
          onClick={() => {
            setDescending(key === sort ? !descending : true)
            setSort(key)
          }}
        >
          {label}
          {sort === key && <ChevronDown className={descending ? 'size-3' : 'size-3 rotate-180'} />}
        </button>
      </th>
    )
  }
  const input = totalTokens - totals.output
  const calls = sum(data.tools.map((tool) => tool.calls))
  const failures = sum(data.tools.map((tool) => tool.failures))
  const contextSamples = sum(data.context)
  const timingSamples = sum(data.timing.bins)
  const decisionCount = sum(Object.values(data.decisions))
  const dayName = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
  const days = Array.from({ length: 7 }, (_, i) => dayName.format(Date.UTC(2024, 0, i + 1)))
  const heatMax = Math.max(...data.hours)
  const peakHour = data.hours.indexOf(heatMax)
  const hour = (index: number) => `${String(index * 2).padStart(2, '0')}:00`
  const peakLabel = heatMax
    ? `${days[Math.floor(peakHour / 12)]} ${hour(peakHour % 12)}–${hour((peakHour % 12) + 1)}`
    : '—'
  const samples = data.sessionTokens
  const position = (value: number, min: number, max: number) => (max === min ? 50 : ((value - min) * 100) / (max - min))
  return (
    <div>
      <div className="usage-tabs">
        {tabs.map((name, i) => (
          <button className="craft-control" key={name} type="button" aria-pressed={tab === i} onClick={() => setTab(i)}>
            {name}
          </button>
        ))}
      </div>
      {tab === 0 && (
        <>
          <div className="overflow-x-auto">
            <table aria-label={t('settings.usage.models')} className="usage-models">
              <thead>
                <tr>
                  <th scope="col">{t('settings.usage.model')}</th>
                  {column('tokens', 'Token')}
                  <th scope="col">{t('settings.usage.tokenShare')}</th>
                  {column('requests', t('settings.usage.requests'))}
                  {column('cost', t('run.metric.cost'))}
                </tr>
              </thead>
              <tbody>
                {rows.map((model) => (
                  <tr key={JSON.stringify([model.provider, model.model])}>
                    <td>
                      {model.model ?? t('settings.usage.others')}
                      {model.provider && <small>{model.provider}</small>}
                    </td>
                    <td>{model.metered ? compact.format(model.tokens) : '—'}</td>
                    <td>
                      {model.metered ? (
                        <div className="usage-share">
                          <div aria-hidden="true">
                            <div style={{ width: totalTokens ? (model.tokens * 100) / totalTokens + '%' : '0' }} />
                          </div>
                          {share(model.tokens, totalTokens)}
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td>{number.format(model.requests)}</td>
                    <td>{model.priced ? currency.format(model.cost) : t('settings.usage.unpriced')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {note(t('settings.usage.costNote'))}
        </>
      )}
      {tab === 1 && (
        <div className="space-y-7">
          <div>
            {title(t('settings.usage.tokenMix'))}
            <Composition
              labels={[
                t('settings.usage.input'),
                t('settings.usage.read'),
                t('settings.usage.write'),
                t('settings.usage.output'),
              ]}
              fills={tokenFills}
              values={[totals.input, totals.cacheRead, totals.cacheWrite, totals.output]}
            />
            {note(t('run.context.cacheHitRate', { rate: share(totals.cacheRead, input) }))}
            {note(
              t('settings.usage.meterCoverage', {
                known: number.format(totals.metered),
                total: number.format(totals.attempts),
              })
            )}
          </div>
          <div>
            {title(t('settings.usage.sessionDistribution'))}
            {samples ? (
              <>
                <div
                  role="img"
                  aria-label={t('settings.usage.sessionQuartiles', {
                    low: number.format(samples.p25),
                    high: number.format(samples.p75),
                  })}
                  className="relative my-3 h-4 rounded-shape-sm bg-muted"
                >
                  <span
                    className="absolute inset-y-0 rounded-shape-sm bg-accent/30"
                    style={{
                      left: `${position(samples.p25, samples.min, samples.max)}%`,
                      right: `${100 - position(samples.p75, samples.min, samples.max)}%`,
                    }}
                  />
                  <span
                    className="absolute inset-y-0 w-0.5 bg-accent"
                    style={{ left: `${position(samples.p50, samples.min, samples.max)}%` }}
                  />
                </div>
                <p className="flex flex-wrap gap-x-4 text-label">
                  {[
                    [t('settings.preferences.averageTokens'), samples.mean],
                    [t('settings.usage.minimum'), samples.min],
                    [t('settings.usage.median'), samples.p50],
                    [t('settings.preferences.peakSessionTokens'), samples.max],
                  ].map(([label, value]) => (
                    <span key={label}>
                      {label} <b>{compact.format(Number(value))}</b>
                    </span>
                  ))}
                </p>
                {note(
                  t('settings.usage.sessionQuartiles', {
                    low: compact.format(samples.p25),
                    high: compact.format(samples.p75),
                  })
                )}
                {note(
                  t('settings.usage.samples', {
                    count: number.format(samples.samples),
                    total: number.format(data.sessions),
                  })
                )}
              </>
            ) : (
              note(t('run.overview.notRecorded'))
            )}
          </div>
        </div>
      )}
      {tab === 2 && (
        <div className="space-y-7">
          <div>
            {title(t('settings.usage.hours'))}
            <div
              role="img"
              aria-label={t('settings.usage.peakHour', { time: peakLabel, count: number.format(heatMax) })}
              className="grid grid-cols-[2.5em_repeat(12,minmax(0,1fr))] items-center gap-1 text-micro text-text-secondary"
            >
              <span />
              {Array.from({ length: 12 }, (_, i) => (
                <span key={i}>{i % 3 === 0 ? hour(i).slice(0, 2) : ''}</span>
              ))}
              {days.map((day, d) => (
                <div key={d} className="contents">
                  <span className="truncate">{day}</span>
                  {data.hours.slice(d * 12, d * 12 + 12).map((value, i) => (
                    <span
                      key={i}
                      className="h-5 rounded-shape-xs bg-muted"
                      title={`${day} ${hour(i)}–${hour(i + 1)} · ${number.format(value)}`}
                    >
                      <span
                        className="block h-full rounded-shape-xs bg-accent"
                        style={{ opacity: value ? 0.2 + (0.8 * value) / heatMax : 0 }}
                      />
                    </span>
                  ))}
                </div>
              ))}
            </div>
            {heatMax > 0 && note(t('settings.usage.peakHour', { time: peakLabel, count: number.format(heatMax) }))}
          </div>
          <div>
            {title(t('settings.usage.workspaceSessions'))}
            <Bars
              scale={data.workspaces[0]?.sessions ?? 0}
              rows={data.workspaces.map((workspace) => ({
                label: workspace.name,
                value: workspace.sessions,
                detail: number.format(workspace.sessions),
              }))}
            />
          </div>
        </div>
      )}
      {tab === 3 && (
        <>
          <div>
            {title(t('run.metric.toolCalls'))}
            {calls ? (
              <Bars
                scale={data.tools[0]!.calls}
                rows={data.tools.map((tool) => ({
                  label: tool.name,
                  value: tool.calls,
                  detail: t('settings.usage.toolsCount', {
                    total: number.format(tool.calls),
                    failed: number.format(tool.failures),
                  }),
                }))}
              />
            ) : (
              note(t('run.overview.toolsNone'))
            )}
            {note(t('settings.usage.toolsCount', { total: number.format(calls), failed: number.format(failures) }))}
          </div>
        </>
      )}
      {tab === 4 && (
        <div className="space-y-7">
          <div>
            {title(t('settings.usage.latency'))}
            <p className="flex flex-wrap gap-x-4 gap-y-1 text-label">
              <span>
                P50 <b>{displayTime(data.timing.p50)}</b>
              </span>
              <span>
                P95 <b>{displayTime(data.timing.p95)}</b>
              </span>
              <span>
                {t('run.overview.rateUnit')} <b>{data.timing.rate === null ? '—' : rate.format(data.timing.rate)}</b>
              </span>
            </p>
            {timingSamples > 0 && (
              <div className="mt-3 grid grid-cols-6 gap-1">
                {data.timing.bins.map((value, i) => (
                  <div key={i} title={number.format(value)} className="text-center text-micro text-text-secondary">
                    <div className="flex h-16 items-end justify-center border-b border-border">
                      <span
                        aria-hidden="true"
                        className="w-2/3 rounded-t-shape-xs bg-accent"
                        style={{ height: `${(100 * value) / Math.max(...data.timing.bins)}%` }}
                      />
                    </div>
                    <div>{['<0.5', '0.5–1', '1–2', '2–3', '3–5', '≥5'][i]} s</div>
                    <div>{number.format(value)}</div>
                  </div>
                ))}
              </div>
            )}
            {note(
              t('settings.usage.timingCoverage', {
                ttft: number.format(timingSamples),
                rate: number.format(data.timing.rated),
                total: number.format(totals.requests),
              })
            )}
          </div>
          <div>
            {title(t('settings.usage.context'))}
            <Bars
              scale={contextSamples}
              rows={data.context.map((value, i) => ({
                label: ['< 25%', '25–50%', '50–75%', '≥ 75%'][i]!,
                value,
                detail: share(value, contextSamples),
              }))}
            />
            {note(
              t('settings.usage.samples', {
                count: number.format(contextSamples),
                total: number.format(totals.requests),
              })
            )}
          </div>
          <div>
            {title(t('settings.usage.decisions'))}
            {decisionCount ? (
              <Composition
                labels={outcomes.map((key) => t(`run.decision.outcome.${key}`))}
                values={outcomes.map((key) => data.decisions[key])}
                fills={decisionFills}
              />
            ) : (
              note(t('run.overview.notRecorded'))
            )}
          </div>
        </div>
      )}
    </div>
  )
}

export default function PersonalUsageSection() {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'en'
  const [period, setPeriod] = useState<Period>('recent')
  const [metric, setMetric] = useState<Metric>('tokens')
  const { report, state, refresh } = usePersonalUsage()
  const data = report?.[period]
  const allStart = report?.all.firstDate ?? report?.today
  const start =
    report &&
    (period === 'recent' ? new Date(Date.parse(report.today) - 29 * DAY).toISOString().slice(0, 10) : allStart)
  const description =
    report && start ? `${t('settings.usage.scope')} · ${start} – ${report.today}` : t('settings.usage.scope')
  const fmt = new Intl.NumberFormat(locale)
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
  const currency = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' })
  const totals = data?.totals
  return (
    <>
      <SettingsHeading
        page="usage"
        subtitle={description}
        action={
          report && (
            <div className="flex items-center gap-2">
              <SettingsSegmentedControl<Period>
                aria-label={t('settings.usage.range')}
                value={period}
                onValueChange={setPeriod}
                options={[
                  { value: 'recent', label: t('settings.usage.recent') },
                  { value: 'all', label: t('settings.usage.all') },
                ]}
              />
              <button
                className="craft-control p-1.5 rounded-control hover:bg-foreground/5"
                aria-label={t('common.refresh')}
                type="button"
                disabled={state === 'loading'}
                onClick={refresh}
              >
                <RefreshCw className={state === 'loading' ? 'size-4 animate-spin' : 'size-4'} />
              </button>
            </div>
          )
        }
      />
      {(!report || state === 'error') && (
        <div className="flex items-center justify-between gap-3 py-4">
          <p role="status" className="text-body text-text-secondary">
            {state === 'unsupported'
              ? t('settings.usage.unsupported')
              : state === 'error'
                ? t('settings.usage.error')
                : t('settings.usage.loading')}
          </p>
          {state === 'error' && (
            <Button variant="outline" size="sm" onClick={refresh}>
              {t('common.retry')}
            </Button>
          )}
        </div>
      )}
      {data && totals && report && start && (
        <>
          {report.incomplete && (
            <p role="status" className="text-small text-text-secondary">
              {t('settings.usage.incomplete')}
            </p>
          )}
          {data.sessions > 0 ? (
            <>
              <dl className="usage-totals">
                {[
                  [t('settings.preferences.lifetimeTokens'), totals.metered ? compact.format(tokens(totals)) : '—'],
                  [t('settings.usage.requests'), fmt.format(totals.requests)],
                  [t('settings.usage.sessions'), fmt.format(data.sessions)],
                  [t('run.metric.cost'), totals.priced ? currency.format(totals.cost) : t('settings.usage.unpriced')],
                ].map(([name, value]) => (
                  <div key={name}>
                    <dt>{name}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
              {(totals.priced < totals.attempts || totals.metered < totals.attempts) && (
                <div className="flex gap-4 flex-wrap pt-2 text-small text-text-secondary">
                  {totals.priced < totals.attempts && (
                    <span>{t('run.metric.costUnknown', { count: totals.attempts - totals.priced })}</span>
                  )}
                  {totals.metered < totals.attempts && (
                    <span>
                      {t('settings.usage.meterCoverage', {
                        known: fmt.format(totals.metered),
                        total: fmt.format(totals.attempts),
                      })}
                    </span>
                  )}
                </div>
              )}
              <Trend
                key={period}
                report={data}
                start={start}
                end={report.today}
                period={period}
                locale={locale}
                metric={metric}
                setMetric={setMetric}
              />
              <UsageDetails data={data} locale={locale} />
            </>
          ) : (
            <p className="py-6 text-body text-text-secondary">{t('settings.usage.empty')}</p>
          )}
        </>
      )}
    </>
  )
}
