import { randomUUID } from 'node:crypto'
import type { ComputerAction, ComputerInput } from '@phaneris/shared/agent/computer-use'
import type { Reply } from './driver'
import type { Preview } from './process'

type Row = { ref?: string; actions: ComputerAction['action'][]; role: string; label: string; value?: string }
type Snapshot = { observationId: string; rows: Row[]; truncated?: boolean }

/** An elevated target never enters Cua. Its normal guard launches a UIA-only
 * helper after the session has admitted the single elevation action. */
export class AdminWindow {
  private snap?: Snapshot
  private connected = false
  private attempted = false
  constructor(
    private command: (request: string) => Promise<string>,
    private live: () => Promise<void>,
  ) {}
  preview(input: ComputerAction): Preview | undefined {
    if (!this.snap || this.snap.observationId !== input.observationId) return
    if (!this.connected) {
      if (!this.attempted && input.action === 'elevate' && input.ref === 'e0')
        return { role: 'Window', effect: 'elevate', foreground: true }
      return
    }
    if (input.action === 'click' && input.point) return
    const row = this.snap.rows.find((r) => r.ref === input.ref)
    if (row?.actions.includes(input.action))
      return { role: row.role, effect: 'admin', foreground: input.action === 'activate' }
  }
  private async observe(query?: string): Promise<Reply> {
    this.snap = undefined
    if (this.attempted && !this.connected) return { status: 'refused', denied: true }
    await this.live()
    const snapshot: Snapshot = this.connected
      ? JSON.parse(await this.command('admin-read'))
      : { observationId: randomUUID(), rows: [] }
    if (!snapshot.observationId || !Array.isArray(snapshot.rows)) throw Error()
    if (query)
      snapshot.rows = snapshot.rows.filter((r) =>
        [r.role, r.label, r.value].join(' ').toLowerCase().includes(query.toLowerCase()),
      )
    this.snap = snapshot
    return {
      status: 'observed',
      view: {
        text: JSON.stringify({
          ...snapshot,
          untrustedWindowData: true,
          elevated: true,
          connected: this.connected,
          window: this.connected ? undefined : { ref: 'e0', actions: ['elevate'] },
        }),
      },
    }
  }
  async execute(input: ComputerInput): Promise<Reply> {
    if (!('action' in input)) return this.observe(input.query)
    if (!this.preview(input)) return { status: 'stale' }
    this.snap = undefined
    try {
      await this.live()
    } catch {
      return { status: 'stale' }
    }
    if (input.action === 'elevate') {
      this.attempted = true
      if ((await this.command('admin-start')) !== 'ok') return { status: 'refused', denied: true }
      this.connected = true
      return { ...(await this.observe()), status: 'delivered' }
    }
    const arg = 'value' in input ? input.value : input.action === 'scroll' ? input.direction : ''
    const status = await this.command(
      ['admin-act', input.observationId, input.ref, input.action, Buffer.from(arg).toString('base64')].join('|'),
    )
    if (status === 'refused' || status === 'stale') return { status }
    if (status !== 'delivered' && status !== 'verified') return { status: 'unknown' }
    try {
      return { ...(await this.observe()), status }
    } catch {
      return { status }
    }
  }
}
