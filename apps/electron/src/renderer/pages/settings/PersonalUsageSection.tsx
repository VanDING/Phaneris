import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronRight, RefreshCw } from '@phaneris/ui/icons'
import { PreviewHeaderIconButton } from '@phaneris/ui'
import type { PersonalUsagePeriod, PersonalUsageReport, PersonalUsageTotals } from '@phaneris/shared/protocol'
import { SettingsCard, SettingsSection } from '@/components/settings'

type Period = 'recent' | 'all'
type Metric = 'tokens' | 'requests' | 'cost'
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0)
const tokens = (value: PersonalUsageTotals) => value.input + value.output + value.cacheRead + value.cacheWrite
const DAY = 86_400_000
const REPORT_REFRESH_AGE = 30 * 60_000
const dates = (start: string, end: string) => {
  const first = Date.parse(start), last = Date.parse(end)
  return Array.from({ length: Math.max(1, Math.round((last - first) / DAY) + 1) }, (_, i) => new Date(first + i * DAY).toISOString().slice(0, 10))
}

function Choice<T extends string>({ label, value, options, onChange }: {
  label: string
  value: T
  options: ReadonlyArray<readonly [T, string]>
  onChange: (next: T) => void
}) {
  const id = useId()
  return (
    <fieldset aria-label={label} className="flex min-w-0 gap-0.5 rounded-shape-md bg-muted p-0.5">
      {options.map(([key, text]) => (
        <label key={key} className="relative cursor-pointer">
          <input name={id} type="radio" checked={value === key} onChange={() => onChange(key)} className="craft-control peer sr-only" />
          <span className="inline-flex craft-segment items-center whitespace-nowrap rounded-shape-sm px-2 text-label text-text-secondary peer-checked:bg-background peer-checked:text-foreground peer-focus-visible:ring-2 peer-focus-visible:ring-accent">
            {text}
          </span>
        </label>
      ))}
    </fieldset>
  )
}

function Trend({ report, start, end, period, locale, metric, setMetric }: {
  report: PersonalUsagePeriod; start: string; end: string; period: Period; locale: string
  metric: Metric; setMetric: (next: Metric) => void
}) {
  const { t } = useTranslation()
  const [hover, setHover] = useState<number | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const plot = useRef<HTMLDivElement>(null)
  const [chartWidth, setChartWidth] = useState(600)
  useEffect(() => {
    const node = plot.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setChartWidth(Math.max(180, Math.round(entry.contentRect.width)))
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const fmt = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
  const currency = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' })
  const dateFormat = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', timeZone: 'UTC' })
  const days = useMemo(() => dates(start, end), [start, end])
  const step = period === 'recent' ? 1 : Math.max(7, Math.ceil(days.length / 60))
  const byDate = new Map(report.days.map(row => [row.date, row]))
  const buckets = Array.from({ length: Math.ceil(days.length / step) }, (_, index) => {
    const keys = days.slice(index * step, (index + 1) * step)
    const rows = keys.flatMap(date => {
      const data = byDate.get(date)
      return data ? [data] : []
    })
    const known = metric === 'cost' ? sum(rows.map(r => r.priced)) : sum(rows.map(r => r.metered))
    const value = metric === 'requests' ? sum(rows.map(r => r.requests))
      : !rows.length ? 0 : known ? sum(rows.map(r => r[metric])) : null
    return { first: keys[0]!, last: keys.at(-1)!, value }
  })
  const width = chartWidth, height = 154, left = 54, right = 12, top = 10, bottom = 26
  const interval = (width - left - right) / Math.max(1, buckets.length - 1)
  const x = (i: number) => left + i * interval
  const peak = Math.max(1, ...buckets.map(row => row.value ?? 0))
  const scale = 10 ** Math.floor(Math.log10(peak))
  const max = Math.ceil(peak / scale) * scale
  const y = (v: number) => top + (height - bottom - top) * (1 - v / max)
  const format = (v: number) => metric === 'cost' ? currency.format(v) : fmt.format(v)
  const series: string[] = []
  let penDown = false
  buckets.forEach(({ value }, i) => {
    if (value === null) { penDown = false; return }
    series.push(`${penDown ? 'L' : 'M'}${x(i)},${y(value)}`)
    penDown = true
  })
  const active = hover ?? cursor
  const item = active === null ? undefined : buckets[active]
  const title = t('settings.usage.trend')
  const hasValues = metric === 'cost' ? report.totals.priced > 0 : metric === 'tokens' ? report.totals.metered > 0 : report.totals.requests > 0
  const pointLabel = (bucket: typeof buckets[number]) => `${bucket.first === bucket.last ? bucket.first : `${bucket.first} – ${bucket.last}`} · ${bucket.value === null ? '—' : format(bucket.value)}`
  return (
    <section className="space-y-2 py-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-body font-semibold">{title}</h3>
        <Choice label={title} value={metric} onChange={setMetric} options={[
          ['tokens', 'Token'], ['requests', t('settings.usage.requests')], ['cost', t('run.metric.cost')],
        ]} />
      </div>
      <div ref={plot}>
      {hasValues ? (
        <div
          tabIndex={0}
          role="slider"
          aria-label={t('settings.usage.trendKeyboard')}
          aria-valuemin={1}
          aria-valuemax={buckets.length}
          aria-valuenow={(cursor ?? 0) + 1}
          aria-valuetext={pointLabel(buckets[cursor ?? 0]!)}
          className="craft-control min-w-0 rounded-shape-md"
          onFocus={() => setCursor(0)}
          onBlur={() => setCursor(null)}
          onPointerLeave={() => setHover(null)}
          onKeyDown={event => {
            if (!['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return
            event.preventDefault()
            setHover(null)
            setCursor(i => {
              if (event.key === 'Home') return 0
              if (event.key === 'End') return buckets.length - 1
              const delta = event.key === 'ArrowLeft' || event.key === 'ArrowDown' ? -1 : 1
              return Math.max(0, Math.min(buckets.length - 1, (i ?? 0) + delta))
            })
          }}
        >
          <svg viewBox={`0 0 ${width} ${height}`} className="block w-full overflow-visible" aria-hidden="true">
            {[0, .25, .5, .75, 1].map(fraction => (
              <g key={fraction}>
                <line x1={left} x2={width - right} y1={y(max * fraction)} y2={y(max * fraction)} className="stroke-border" strokeDasharray="3 4" />
                <text x={left - 6} y={y(max * fraction) + 3} textAnchor="end" className="fill-text-secondary text-meta">{format(max * fraction)}</text>
              </g>
            ))}
            <path d={series.join(' ')} fill="none" className="stroke-2 stroke-accent" vectorEffect="non-scaling-stroke" />
            {buckets.map((bucket, i) => {
              const tick = i === 0 || i === buckets.length - 1 || i === Math.floor(buckets.length / 2)
              const highlighted = active === i
              return (
                <g key={bucket.first}>
                  {tick && <text x={x(i)} y={height - 5} textAnchor={i === 0 ? 'start' : i === buckets.length - 1 ? 'end' : 'middle'} className="fill-text-secondary text-meta">{dateFormat.format(Date.parse(bucket.first))}</text>}
                  {highlighted && <line x1={x(i)} x2={x(i)} y1={top} y2={height - bottom} className="stroke-accent" strokeDasharray="3 3" />}
                  {bucket.value !== null && (highlighted || buckets.length === 1 || (buckets[i - 1]?.value == null && buckets[i + 1]?.value == null)) && (
                    <circle cx={x(i)} cy={y(bucket.value)} r={3} className="fill-accent" />
                  )}
                  <rect x={i === 0 ? left : x(i) - interval / 2} y={top} width={buckets.length === 1 ? interval : i === 0 || i === buckets.length - 1 ? interval / 2 : interval} height={height - bottom - top} fill="transparent" onPointerEnter={() => setHover(i)} />
                </g>
              )
            })}
          </svg>
          <p className="text-meta text-text-secondary" aria-live="polite">
            {item ? pointLabel(item)
              : step === 1 ? t('settings.usage.daily') : t('settings.usage.interval', { days: step })}
          </p>
        </div>
      ) : <p className="text-meta text-text-secondary">{t('run.overview.notRecorded')}</p>}
      </div>
    </section>
  )
}

function Fold({ title, hint, initiallyOpen, children }: { title: string; hint?: string; initiallyOpen?: boolean; children: ReactNode }) {
  return (
    <details open={initiallyOpen} className="group border-border/50 [&+&]:border-t">
      <summary className="craft-control flex list-none items-center gap-2 py-2 text-body [&::-webkit-details-marker]:hidden">
        <ChevronRight className="size-3.5 shrink-0 text-text-secondary group-open:rotate-90" aria-hidden />
        <span className="font-semibold">{title}</span>
        {hint && <span className="ms-auto text-end text-meta text-text-secondary">{hint}</span>}
      </summary>
      <div className="space-y-4 border-border/50 pb-4 ps-5">{children}</div>
    </details>
  )
}

const outcomes = ['changed', 'unchanged', 'fallback', 'discarded', 'unconfirmed'] as const
const decisionFills = ['bg-accent', 'bg-success', 'bg-info', 'bg-destructive', 'bg-text-secondary'] as const
const tokenFills = ['bg-foreground/35', 'bg-accent', 'bg-accent/45', 'bg-foreground/65'] as const

function Composition({ labels, values, fills }: { labels: string[]; values: number[]; fills: readonly string[] }) {
  const { i18n } = useTranslation()
  const fmt = new Intl.NumberFormat(i18n.resolvedLanguage, { style: 'percent', maximumFractionDigits: 1 })
  const total = sum(values)
  return <>
    <div aria-hidden="true" className="flex h-2.5 gap-0.5 overflow-hidden rounded-shape-sm bg-muted">
      {values.map((value, i) => value > 0 && <span key={labels[i]} style={{ flex: value }} className={fills[i]} />)}
    </div>
    <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 text-label">
      {labels.map((label, i) => <div key={label} className="flex flex-wrap gap-x-2 gap-y-0.5">
        <dt className="flex items-center gap-1.5 text-text-secondary">
          <span aria-hidden="true" className={`size-2 shrink-0 rounded-full ${fills[i]}`} />
          {label}
        </dt>
        <dd className="ms-auto">{total ? fmt.format(values[i]! / total) : '—'}</dd>
      </div>)}
    </dl>
  </>
}

function Bars({ rows, scale }: { rows: Array<{ label: string; value: number; detail: string }>; scale: number }) {
  return <dl className="space-y-1.5 text-label">
    {rows.map(({ label, value, detail }, i) => <div key={i} className="grid grid-cols-[minmax(0,9rem)_1fr_auto] items-center gap-2">
      <dt className="truncate text-text-secondary" title={label}>{label}</dt>
      <dd aria-hidden="true" className="h-1.5 overflow-hidden rounded-shape-sm bg-muted">
        <div className="h-full rounded-shape-sm bg-accent" style={{ width: `${(scale ? value / scale : 0) * 100}%` }} />
      </dd>
      <dd className="min-w-[3ch] text-end">{detail}</dd>
    </div>)}
  </dl>
}

function UsageDetails({ data, locale }: { data: PersonalUsagePeriod; locale: string }) {
  const { t } = useTranslation()
  const number = new Intl.NumberFormat(locale)
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
  const currency = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' })
  const percent = new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 })
  const duration = new Intl.NumberFormat(locale, { style: 'unit', unit: 'second', maximumFractionDigits: 2 })
  const rate = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 })
  const displayTime = (v: number | null) => v === null ? '—' : duration.format(v / 1000)
  const share = (value: number, total: number) => total ? percent.format(value / total) : '—'
  const title = (label: string) => <h3 className="mb-2 text-label font-semibold">{label}</h3>
  const note = (label: string) => <p className="mt-2 text-meta text-text-secondary">{label}</p>
  const totals = data.totals
  const totalTokens = tokens(totals)
  const modelRows: Array<{ key: string; label: string; tokenCount: number; metered: number; cost: number; priced: number }> = []
  const others = { key: 'others', label: t('settings.usage.others'), tokenCount: 0, metered: 0, cost: 0, priced: 0 }
  let hasOthers = false
  // The report orders models by metered tokens, with known cost breaking ties.
  for (const model of data.models) {
    if (model.model && modelRows.length < 4) {
      modelRows.push({
        key: JSON.stringify([model.provider, model.model]),
        label: [model.provider, model.model].filter(Boolean).join(' / '),
        tokenCount: tokens(model), metered: model.metered, cost: model.cost, priced: model.priced,
      })
    } else {
      hasOthers = true
      others.tokenCount += tokens(model)
      others.metered += model.metered
      others.cost += model.cost
      others.priced += model.priced
    }
  }
  if (hasOthers) modelRows.push(others)
  const input = totalTokens - totals.output
  const calls = sum(data.tools.map(tool => tool.calls))
  const failures = sum(data.tools.map(tool => tool.failures))
  const contextSamples = sum(data.context)
  const timingSamples = sum(data.timing.bins)
  const decisionCount = sum(Object.values(data.decisions))
  const dayName = new Intl.DateTimeFormat(locale, { weekday: 'short', timeZone: 'UTC' })
  const days = Array.from({ length: 7 }, (_, i) => dayName.format(Date.UTC(2024, 0, i + 1)))
  const heatMax = Math.max(...data.hours)
  const peakHour = data.hours.indexOf(heatMax)
  const hour = (index: number) => `${String(index * 2).padStart(2, '0')}:00`
  const peakLabel = heatMax ? `${days[Math.floor(peakHour / 12)]} ${hour(peakHour % 12)}–${hour(peakHour % 12 + 1)}` : '—'
  const samples = data.sessionTokens
  const position = (value: number, min: number, max: number) => max === min ? 50 : (value - min) * 100 / (max - min)
  return (
    <SettingsCard divided={false} className="px-4">
      <Fold title={t('settings.usage.models')} initiallyOpen>
        <div className="overflow-x-auto">
          <table aria-label={t('settings.usage.models')} className="w-full whitespace-nowrap text-label [&_td]:border-t [&_td]:border-border/50 [&_td]:py-1.5 [&_td:not(:first-child)]:ps-3 [&_th:not(:first-child)]:ps-3">
            <thead className="text-end text-text-secondary"><tr>
              <th scope="col" className="pb-1.5 text-start font-medium">{t('settings.usage.model')}</th>
              <th scope="col" className="pb-1.5 font-medium">{t('run.metric.tokens')}</th>
              <th scope="col" className="pb-1.5 font-medium">{t('settings.usage.tokenShare')}</th>
              <th scope="col" className="pb-1.5 font-medium">{t('run.metric.cost')}</th>
            </tr></thead>
            <tbody>{modelRows.map(model => (
              <tr key={model.key}>
                <td className="text-start whitespace-normal [overflow-wrap:anywhere]">{model.label}</td>
                <td className="text-end">{model.metered ? <span className="inline-flex items-center gap-2">
                  <span aria-hidden="true" className="hidden h-1 w-8 rounded-shape-xs bg-muted sm:inline-block">
                    <span className="block h-full rounded-shape-xs bg-accent" style={{ width: totalTokens ? `${model.tokenCount * 100 / totalTokens}%` : 0 }} />
                  </span>
                  {compact.format(model.tokenCount)}
                </span> : '—'}</td>
                <td className="text-end">{model.metered ? share(model.tokenCount, totalTokens) : '—'}</td>
                <td className="text-end">{model.priced ? currency.format(model.cost) : '—'}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
        <div>
          {title(t('settings.usage.tokenMix'))}
          <Composition labels={[t('settings.usage.input'), t('settings.usage.read'), t('settings.usage.write'), t('settings.usage.output')]}
            fills={tokenFills}
            values={[totals.input, totals.cacheRead, totals.cacheWrite, totals.output]} />
          {note(t('run.context.cacheHitRate', { rate: share(totals.cacheRead, input) }))}
          {note(t('settings.usage.meterCoverage', { known: number.format(totals.metered), total: number.format(totals.attempts) }))}
          {note(t('settings.usage.costNote'))}
        </div>
      </Fold>
      <Fold title={t('settings.usage.sessionsContext')} hint={t('settings.preferences.averageTokens') + ' ' + (samples ? compact.format(samples.mean) : '—')}>
        <div>
          {title(t('settings.usage.sessionDistribution'))}
          {samples ? <>
            <div role="img" aria-label={t('settings.usage.sessionQuartiles', { low: number.format(samples.p25), high: number.format(samples.p75) })}
              className="relative my-3 h-4 rounded-shape-sm bg-muted">
              <span className="absolute inset-y-0 rounded-shape-sm bg-accent/30" style={{
                left: `${position(samples.p25, samples.min, samples.max)}%`,
                right: `${100 - position(samples.p75, samples.min, samples.max)}%`,
              }} />
              <span className="absolute inset-y-0 w-0.5 bg-accent" style={{ left: `${position(samples.p50, samples.min, samples.max)}%` }} />
            </div>
            <p className="flex flex-wrap gap-x-4 text-label">{[
              [t('settings.usage.minimum'), samples.min], [t('settings.usage.median'), samples.p50], [t('settings.preferences.peakSessionTokens'), samples.max],
            ].map(([label, value]) => <span key={label}>{label} <b>{compact.format(Number(value))}</b></span>)}</p>
            {note(t('settings.usage.sessionQuartiles', { low: compact.format(samples.p25), high: compact.format(samples.p75) }))}
            {note(t('settings.usage.samples', { count: number.format(samples.samples), total: number.format(data.sessions) }))}
          </> : note(t('run.overview.notRecorded'))}
        </div>
        <div>
          {title(t('settings.usage.context'))}
          <Bars scale={contextSamples} rows={data.context.map((value, i) => ({
            label: ['< 25%', '25–50%', '50–75%', '≥ 75%'][i]!, value, detail: share(value, contextSamples),
          }))} />
          {note(t('settings.usage.samples', { count: number.format(contextSamples), total: number.format(totals.requests) }))}
        </div>
      </Fold>
      <Fold title={t('settings.usage.activityTools')} hint={peakLabel}>
        <div>
          {title(t('settings.usage.hours'))}
          <div role="img" aria-label={t('settings.usage.peakHour', { time: peakLabel, count: number.format(heatMax) })} className="grid grid-cols-[2.5em_repeat(12,minmax(0,1fr))] items-center gap-1 text-micro text-text-secondary">
            <span />
            {Array.from({ length: 12 }, (_, i) => <span key={i}>{i % 3 === 0 ? hour(i).slice(0, 2) : ''}</span>)}
            {days.map((day, d) => <div key={d} className="contents">
              <span className="truncate">{day}</span>
              {data.hours.slice(d * 12, d * 12 + 12).map((value, i) => (
                <span key={i} className="h-2.5 rounded-shape-xs bg-muted" title={`${day} ${hour(i)}–${hour(i + 1)} · ${number.format(value)}`}>
                  <span className="block h-full rounded-shape-xs bg-accent" style={{ opacity: value ? .2 + .8 * value / heatMax : 0 }} />
                </span>
              ))}
            </div>)}
          </div>
        </div>
        <div>
          {title(t('run.metric.toolCalls'))}
          {calls ? <Bars scale={data.tools[0]!.calls} rows={data.tools.slice(0, 8).map(tool => ({ label: tool.name, value: tool.calls, detail: number.format(tool.calls) }))} /> : note(t('run.overview.toolsNone'))}
          {note(t('settings.usage.toolsCount', { total: number.format(calls), failed: number.format(failures) }))}
        </div>
        <div>
          {title(t('settings.usage.workspaceSessions'))}
          <Bars scale={data.workspaces[0]?.sessions ?? 0} rows={data.workspaces.map(workspace => ({
            label: workspace.name, value: workspace.sessions, detail: number.format(workspace.sessions),
          }))} />
        </div>
      </Fold>
      <Fold title={t('settings.usage.performance')} hint={`P50 · ${displayTime(data.timing.p50)}`}>
        <div>
          {title(t('settings.usage.latency'))}
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-label">
            <span>P50 <b>{displayTime(data.timing.p50)}</b></span><span>P95 <b>{displayTime(data.timing.p95)}</b></span>
            <span>{t('run.overview.rateUnit')} <b>{data.timing.rate === null ? '—' : rate.format(data.timing.rate)}</b></span>
          </p>
          {timingSamples > 0 && <div className="mt-3 grid grid-cols-6 gap-1">
            {data.timing.bins.map((value, i) => (
              <div key={i} title={number.format(value)} className="text-center text-micro text-text-secondary">
                <div className="flex h-16 items-end justify-center border-b border-border">
                  <span aria-hidden="true" className="w-2/3 rounded-t-shape-xs bg-accent" style={{ height: `${100 * value / Math.max(...data.timing.bins)}%` }} />
                </div>
                <div>{['<0.5', '0.5–1', '1–2', '2–3', '3–5', '≥5'][i]} s</div><div>{number.format(value)}</div>
              </div>
            ))}
          </div>}
          {note(t('settings.usage.timingCoverage', { ttft: number.format(timingSamples), rate: number.format(data.timing.rated), total: number.format(totals.requests) }))}
        </div>
        <div>
          {title(t('settings.usage.decisions'))}
          {decisionCount ? <Composition labels={outcomes.map(key => t(`run.decision.outcome.${key}`))} values={outcomes.map(key => data.decisions[key])} fills={decisionFills} />
            : note(t('run.overview.notRecorded'))}
        </div>
      </Fold>
    </SettingsCard>
  )
}

export default function PersonalUsageSection() {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? 'en'
  const [period, setPeriod] = useState<Period>('all')
  const [metric, setMetric] = useState<Metric>('tokens')
  const [report, setReport] = useState<PersonalUsageReport>()
  const [state, setState] = useState<'loading' | 'ready' | 'error' | 'unsupported'>('loading')
  const [revision, reload] = useState(0)
  useEffect(() => {
    const api = window.electronAPI
    if (!api.getPersonalUsage) {
      setState('unsupported')
      return
    }
    let active = true
    const getUsage = api.getPersonalUsage
    setState('loading')
    void (async () => {
      const snapshot = await getUsage(revision > 0)
      if (!active) return
      if (!snapshot) { setState('unsupported'); return }
      setReport(snapshot.report)
      const now = new Date()
      const age = now.getTime() - snapshot.computedAt
      if (revision === 0 && (age >= REPORT_REFRESH_AGE || age < 0 || now.toDateString() !== new Date(snapshot.computedAt).toDateString())) {
        const updated = await getUsage(true)
        if (!active) return
        if (updated) setReport(updated.report)
      }
      setState('ready')
    })().catch(() => { if (active) setState('error') })
    return () => { active = false }
  }, [revision])
  const data = report?.[period]
  const allStart = report?.all.firstDate ?? report?.today
  const start = report && (period === 'recent'
    ? new Date(Date.parse(report.today) - 29 * DAY).toISOString().slice(0, 10) : allStart)
  const description = report && start
    ? `${t('settings.usage.scope')} · ${start} – ${report.today}` : t('settings.usage.scope')
  const fmt = new Intl.NumberFormat(locale)
  const compact = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 })
  const currency = new Intl.NumberFormat(locale, { style: 'currency', currency: 'USD' })
  const options = [['recent', t('settings.usage.recent')], ['all', t('settings.usage.all')]] as const

  return (
    <SettingsSection title={t('settings.usage.title')} description={description}
      action={report && <div className="flex items-center gap-2">
        <Choice label={t('settings.usage.range')} value={period} options={options} onChange={setPeriod} />
        <PreviewHeaderIconButton tooltip={t('common.refresh')} aria-label={t('common.refresh')}
          disabled={state === 'loading'} onClick={() => { setState('loading'); reload(n => n + 1) }}>
          <RefreshCw className="size-4" />
        </PreviewHeaderIconButton>
      </div>}
    >
      {!report ? <SettingsCard divided={false} className="flex items-center justify-between gap-3 px-4 py-3">
        <p role="status" className="text-body text-text-secondary">
          {state === 'unsupported' ? t('settings.usage.unsupported') : state === 'error' ? t('settings.usage.error') : t('settings.usage.loading')}
        </p>
        {state === 'error' && <button type="button" className="craft-control px-2 text-label" onClick={() => { setState('loading'); reload(n => n + 1) }}>{t('common.retry')}</button>}
      </SettingsCard> : data && report && start && <>
        <SettingsCard divided={false} className="px-4">
          {data.sessions > 0 ? <>
            <dl className="flex flex-wrap gap-x-5 gap-y-1 border-b border-border/50 py-3 text-meta text-text-secondary">
              {[
                [t('settings.usage.sessions'), fmt.format(data.sessions)],
                [t('settings.usage.requests'), fmt.format(data.totals.requests)],
                [t('settings.usage.output'), data.totals.metered ? compact.format(data.totals.output) : '—'],
                [t('run.metric.cost'), data.totals.priced ? currency.format(data.totals.cost) : '—'],
              ].map(([name, value]) => <div key={name} className="flex gap-1.5"><dt>{name}</dt><dd className="font-semibold text-foreground">{value}</dd></div>)}
            </dl>
            <Trend key={period} report={data} start={start} end={report.today} period={period} locale={locale} metric={metric} setMetric={setMetric} />
          </> : <p className="py-3 text-body text-text-secondary">{t('settings.usage.empty')}</p>}
        </SettingsCard>
        {data.sessions > 0 && <UsageDetails data={data} locale={locale} />}
        {state === 'error' && <p role="status" className="px-1 text-meta text-text-secondary">{t('settings.usage.error')}</p>}
        {report.incomplete && <p role="status" className="px-1 text-meta text-text-secondary">{t('settings.usage.incomplete')}</p>}
      </>}
    </SettingsSection>
  )
}
