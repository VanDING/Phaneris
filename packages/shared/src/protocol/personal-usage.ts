import { z } from 'zod'

const number = z.number()
const totals = z.object({
  attempts: number, requests: number, metered: number, input: number, output: number,
  cacheRead: number, cacheWrite: number, cost: number, priced: number,
})

const period = z.object({
  firstDate: z.iso.date().optional(),
  days: z.array(totals.pick({ metered: true, priced: true, cost: true, requests: true }).extend({ date: z.iso.date(), tokens: number })),
  totals,
  sessions: number,
  workspaces: z.array(z.object({ name: z.string(), sessions: number })),
  models: z.array(totals.extend({ model: z.string().optional(), provider: z.string().optional() })),
  tools: z.array(z.object({ name: z.string(), calls: number, failures: number })),
  hours: z.array(number).length(84),
  sessionTokens: z.object({ min: number, p25: number, p50: number, p75: number, max: number, mean: number, samples: number }).nullable(),
  context: z.array(number).length(4),
  timing: z.object({ p50: number.nullable(), p95: number.nullable(), bins: z.array(number).length(6), rated: number, rate: number.nullable() }),
  decisions: z.object({ changed: number, unchanged: number, fallback: number, discarded: number, unconfirmed: number }),
})

// The profile only needs session counts by local day and time of day.
export interface ProfileActivity {
  today: string
  timeZone: string
  sessions: number[]
  hours: number[]
}

const report = z.object({ today: z.iso.date(), all: period, recent: period, incomplete: z.boolean() })

export const personalUsageSnapshotSchema = z.object({ computedAt: z.number().int().nonnegative(), report })

export type PersonalUsageTotals = z.infer<typeof totals>
export type PersonalUsagePeriod = z.infer<typeof period>
export type PersonalUsageReport = z.infer<typeof report>
export type PersonalUsageSnapshot = z.infer<typeof personalUsageSnapshotSchema>
