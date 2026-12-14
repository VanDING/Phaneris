import { z } from 'zod'
import type { DurableToolExecutionIdentity } from '../durable-runtime/types.ts'
import type { PiProxyToolResult } from './backend/pi/protocol.ts'

import { COMPUTER_OBSERVE as OBSERVE, COMPUTER_ACT as ACT } from './backend/pi/constants.ts'
export { ACT, OBSERVE }
export { isDesktopTool } from './backend/pi/constants.ts'
export type ComputerAction = {
  observationId: string
  ref: string
  action: 'click' | 'fill' | 'scroll'
  value?: string
  direction?: 'up' | 'down'
}
export type ComputerRead = { query?: string; screenshot?: boolean }
export type ComputerInput = ComputerAction | ComputerRead
export type ComputerView = { text: string; image?: { data: string; mimeType: string } }
export type ComputerGrant = { write: boolean; vision: boolean }
export interface ComputerTurn {
  grant: ComputerGrant
  available(): boolean
  approve(input: ComputerInput, ask: boolean): Promise<boolean>
  run(input: ComputerInput, id: DurableToolExecutionIdentity, signal: AbortSignal): Promise<PiProxyToolResult>
  settled?(operationId: string): void
  close(): void
}
export type ComputerTurnFactory = (inputId: string, runId: string) => ComputerTurn | undefined

const ref = { observationId: z.string().uuid(), ref: z.string().regex(/^e[0-9]{1,4}$/) }
const action = z.discriminatedUnion('action', [
  z.strictObject({ ...ref, action: z.literal('click') }),
  z.strictObject({
    ...ref,
    action: z.literal('fill'),
    value: z
      .string()
      .min(1)
      .max(4096)
      .regex(/^[^\u0000]+$/),
  }),
  z.strictObject({ ...ref, action: z.literal('scroll'), direction: z.enum(['up', 'down']) }),
])
const observe = z.strictObject({
  query: z.string().trim().min(1).max(100).optional(),
  screenshot: z.boolean().optional(),
})
export function computerInput(name: string, args: unknown, grant: ComputerGrant): ComputerInput | undefined {
  if (name === OBSERVE) {
    const read = observe.safeParse(args)
    if (read.success && (!read.data.screenshot || grant.vision)) return read.data
  }
  if (name === ACT && grant.write) return action.safeParse(args).data
  return undefined
}
