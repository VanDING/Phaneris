import { z } from 'zod'
import type { DurableToolExecutionIdentity } from '../durable-runtime/types.ts'
import type { PiProxyToolResult } from './backend/pi/protocol.ts'

import { COMPUTER_OBSERVE as OBSERVE, COMPUTER_ACT as ACT } from './backend/pi/constants.ts'
export { ACT, OBSERVE }
export { isDesktopTool } from './backend/pi/constants.ts'
export type ComputerEffect =
  | 'fill'
  | 'replace'
  | 'append'
  | 'navigate'
  | 'save'
  | 'external'
  | 'destructive'
  | 'unknown'
  | 'clipboard'
  | 'launch'
  | 'drag'
  | 'copy'
  | 'move'
  | 'import'
  | 'upload'
  | 'elevate'
  | 'admin'
export interface ComputerFacts {
  target: string
  effect: ComputerEffect
  role: string
  summary?: string
  foreground?: boolean
}
export interface ComputerPolicy extends ComputerFacts {
  description: string
  rememberKey?: string
}
export type ComputerAction = z.infer<typeof action>
export type ComputerRead = z.infer<typeof observe>
export type ComputerInput = ComputerAction | ComputerRead
export type ComputerView = { text: string; image?: { data: string; mimeType: string } }
export type ComputerGrant = { write: boolean; vision: boolean; desktop?: boolean; elevated?: boolean }
export interface ComputerTurn {
  grant: ComputerGrant
  available(): boolean
  describe(input: ComputerInput): Promise<ComputerFacts | undefined>
  run(input: ComputerInput, id: DurableToolExecutionIdentity, signal: AbortSignal): Promise<PiProxyToolResult>
  settled?(operationId: string): void
  close(): void
}
export type ComputerTurnFactory = (inputId: string, runId: string) => ComputerTurn | undefined

const ref = { observationId: z.string().uuid(), ref: z.string().regex(/^e[0-9]{1,4}$/) }
const value = z
  .string()
  .min(1)
  .max(65536)
  .refine((s) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]|\p{Surrogate}/u.test(s))
const key = z
  .string()
  .regex(
    /^(?:tab|return|enter|escape|backspace|delete|left|right|up|down|home|end|pageup|pagedown|space|f(?:[1-9]|1[0-2])|[a-z0-9])$/i,
  )
const point = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])
const windowRef = z.string().regex(/^w[1-9]\d{0,3}$/)
const fileRefs = z
  .array(z.string().regex(/^f[1-9]\d{0,5}$/))
  .min(1)
  .max(32)
  .refine((ids) => new Set(ids).size === ids.length)
const action = z.discriminatedUnion('action', [
  z.strictObject({ ...ref, action: z.literal('click'), point: point.optional() }),
  z.strictObject({ ...ref, action: z.literal('drag'), from: point, to: point }),
  z.strictObject({ ...ref, action: z.literal('activate') }),
  z.strictObject({
    ...ref,
    ref: z.literal('e0'),
    action: z.literal('drag_to'),
    from: point,
    to: point,
    destination: windowRef,
    destinationObservationId: z.string().uuid(),
  }),
  z.strictObject({
    ...ref,
    ref: z.literal('e0'),
    action: z.literal('drop_files'),
    files: fileRefs,
    to: point,
    intent: z.enum(['copy', 'move', 'import', 'upload']),
  }),
  z.strictObject({ ...ref, ref: z.literal('e0'), action: z.literal('elevate') }),
  z.strictObject({ ...ref, action: z.literal('launch') }),
  z.strictObject({ ...ref, action: z.literal('fill'), value }),
  z.strictObject({ ...ref, action: z.literal('append'), value }),
  z.strictObject({ ...ref, action: z.literal('clear') }),
  z.strictObject({ ...ref, action: z.literal('type'), text: value }),
  z.strictObject({ ...ref, action: z.literal('press'), key }),
  z.strictObject({
    ...ref,
    action: z.literal('hotkey'),
    keys: z
      .array(z.string().max(12))
      .min(2)
      .max(4)
      .refine((keys) => {
        const mods = keys.slice(0, -1).map((m) => m.toLowerCase())
        return (
          mods.every((m) => ['ctrl', 'alt', 'shift'].includes(m)) &&
          new Set(mods).size === mods.length &&
          key.safeParse(keys.at(-1)).success &&
          !(['escape', 'delete'].includes(keys.at(-1)!.toLowerCase()) && mods.includes('ctrl') && mods.includes('alt'))
        )
      }),
  }),
  z.strictObject({ ...ref, action: z.literal('scroll'), direction: z.enum(['up', 'down']) }),
])
const observe = z.strictObject({
  target: windowRef.optional(),
  targets: z.array(windowRef).min(2).max(4).refine((ids) => new Set(ids).size === ids.length).optional(),
  changesOnly: z.boolean().optional(),
  selectedFiles: z.boolean().optional(),
  list: z.boolean().optional(),
  query: z.string().trim().min(1).max(100).optional(),
  screenshot: z.boolean().optional(),
})
export function computerInput(name: string, args: unknown, grant: ComputerGrant): ComputerInput | undefined {
  if (name === OBSERVE) {
    const read = observe.safeParse(args)
    if (
      read.success &&
      (!read.data.targets || (!read.data.target && !read.data.list && !read.data.screenshot && !read.data.selectedFiles && !read.data.changesOnly)) &&
      (!read.data.changesOnly || (!read.data.list && !read.data.screenshot && !read.data.selectedFiles && !read.data.query)) &&
      (!read.data.screenshot || grant.vision) &&
      (!read.data.selectedFiles || (grant.write && grant.vision && !read.data.list && !!read.data.target))
    )
      return read.data
  }
  if (name === ACT && grant.write) {
    const parsed = action.safeParse(args).data
    if ((parsed?.action === 'drag_to' || parsed?.action === 'drop_files') && !grant.vision) return
    if (parsed?.action === 'elevate' && !grant.elevated) return
    if (parsed?.action === 'launch' && !grant.desktop) return
    if (
      (!grant.desktop || !grant.vision) &&
      (parsed?.action === 'drag' || (parsed?.action === 'click' && parsed.point))
    )
      return
    return parsed
  }
  return undefined
}
