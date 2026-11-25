import type { SessionDecisionOutcome } from '../decisions/session'

export interface PersonalUsageTotals {
  attempts: number
  requests: number
  metered: number
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
  cost: number
  priced: number
}

export interface PersonalUsagePeriod {
  firstDate?: string
  days: Array<Pick<PersonalUsageTotals, 'metered' | 'priced' | 'cost' | 'requests'> & { date: string; tokens: number }>
  totals: PersonalUsageTotals
  sessions: number
  workspaces: Array<{ name: string; sessions: number }>
  models: Array<PersonalUsageTotals & { model?: string; provider?: string }>
  tools: Array<{ name: string; calls: number; failures: number }>
  hours: number[]
  sessionTokens: { min: number; p25: number; p50: number; p75: number; max: number; mean: number; samples: number } | null
  context: number[]
  timing: { p50: number | null; p95: number | null; bins: number[]; rated: number; rate: number | null }
  decisions: Record<SessionDecisionOutcome, number>
}

export interface PersonalUsageReport {
  today: string
  all: PersonalUsagePeriod
  recent: PersonalUsagePeriod
  incomplete: boolean
}
