import { geometry, matchesImageSize, previewBox, type Endpoint, type Box } from './geometry.ts'
import { ObservationDelta } from './observation.ts'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CuaDriver,
  defaultCursorMotionParams,
  planCursorMove,
  SessionPermissionMode,
  DriverExecutionMode,
  InputDeliveryMode,
  ActionTarget,
  ClickPosition,
  ActionEffect,
  ActionDeliveryMode,
  ScrollDirection,
  ScrollBy,
  ActionCompletion,
  DriverError,
  type WindowElement,
  type WindowStateOutput,
} from '@trycua/cua-driver'
import type {
  ComputerEffect,
  ComputerInput,
  ComputerAction,
  ComputerGrant,
  ComputerView,
} from '@phaneris/shared/agent/computer-use'
import type { WindowGesture } from '../../shared/computer-use'

export interface Target {
  pid: number
  hwnd: string
  calculator: boolean
  explorer?: boolean
  elevated?: boolean
}
export type Reply = {
  gesture?: WindowGesture
  status: 'observed' | 'verified' | 'delivered' | 'refused' | 'stale' | 'focus' | 'unknown'
  view?: ComputerView
  transfer?: 'copy' | 'move' | 'import' | 'upload' | 'drag'
  denied?: boolean
  reason?: 'foreground' | 'input' | 'notready' | 'lost' | 'composing' | 'field'
}

export function openBounded(target: Target, grant: ComputerGrant) {
  const { pid, hwnd } = target
  if (!Number.isSafeInteger(pid) || pid < 1 || !/^[1-9]\d{0,19}$/.test(hwnd) || BigInt(hwnd) >= 2n ** 64n)
    throw new Error('Invalid target')
  const dir = mkdtempSync(join(tmpdir(), 'phaneris-window-'))
  const file = join(dir, 'grant.yaml')
  const mode = SessionPermissionMode.Bounded
  try {
    writeFileSync(
      file,
      [
        'version: 3',
        'expires_after: 10m',
        'idle_timeout: 2m',
        'allow:',
        '  tools: [start_session, get_window_state, end_session' +
          (grant.write
            ? ', click, set_value, scroll, type_text, press_key, hotkey' + (grant.desktop ? ', drag' : '')
            : '') +
          ']',
        'resources:',
        '  desktop:',
        '    display: false',
        '    windows:',
        '      - pid: ' + pid,
        '        window_id: ' + hwnd,
      ].join('\n'),
      { flag: 'wx', mode: 0o600 },
    )
    const driver = CuaDriver.createConfigured({
      claudeCodeCompatibility: false,
      authorization: {
        allowedModes: [mode],
        compatibilityMode: mode,
        compatibilityCapabilityManifestPath: file,
        unrestrictedAcknowledged: false,
        maxSessionTtlSeconds: 600n,
        maxIdleTtlSeconds: 120n,
      },
    })
    if (driver.executionMode() !== DriverExecutionMode.Embedded) throw new Error('Unexpected driver runtime')
    return driver
  } finally {
    unlinkSync(file)
    rmdirSync(dir)
  }
}

const secret =
  /password|passcode|one.time|verification code|security code|\b(?:pin|otp|cvv|token|secret|2fa)\b|密码|口令|验证码|密钥|令牌|助记词|支付/i
function permitted(e: WindowElement, explorer = false): ComputerAction['action'][] {
  if (!e.elementToken || !e.enabled || e.inWebContent || e.isPassword || secret.test(e.label ?? '')) return []
  const out: ComputerAction['action'][] = []
  if (explorer && e.frame && ['ListItem', 'TreeItem', 'DataItem'].includes(e.role))
    out.push('activate', 'press', 'hotkey')
  if (e.role === 'Edit' && e.isPassword === false) {
    if (e.actions?.includes('set_value')) {
      out.push('fill', 'clear')
      out.push('append')
    }
    if (e.frame) out.push('type', 'activate', 'press', 'hotkey')
  }
  if (e.frame && e.role === 'Document') out.push('activate', 'type', 'press', 'hotkey')
  if (
    e.actions?.some((a) =>
      ['invoke', 'toggle', 'select', 'expand', 'collapse', 'expand_collapse', 'selection_item', 'click'].includes(a),
    )
  )
    out.push('click')
  if (e.actions?.includes('scroll') && e.frame) out.push('scroll')
  return out
}

function chord(keys: string[]) {
  const lower = keys.map((k) => k.toLowerCase())
  return [...['ctrl', 'alt', 'shift'].filter((m) => lower.includes(m)), lower.at(-1)!].join('+')
}

// A hint for the common session policy, never a second allow/deny decision.
function effect(a: ComputerAction, e: WindowElement, calculator: boolean): ComputerEffect {
  switch (a.action) {
    case 'fill':
      return e.value === '' ? 'fill' : 'replace'
    case 'clear':
    case 'type':
      return 'replace'
    case 'append':
      return 'append'
    case 'scroll':
    case 'activate':
      return 'navigate'
    case 'click':
      if (a.point) return 'unknown'
      if (/send|publish|submit|share|upload|发送|发布|提交|分享|上传/i.test(e.label ?? '')) return 'external'
      if (/delete|remove|discard|删除|移除|丢弃/i.test(e.label ?? '')) return 'destructive'
      if (/^save$|^保存$/i.test(e.label ?? '')) return 'save'
      return calculator ? 'navigate' : 'unknown'
    case 'press':
      if (/^(return|enter)$/i.test(a.key)) return 'external'
      if (/^(backspace|delete)$/i.test(a.key)) return 'destructive'
      return /^(tab|left|right|up|down|home|end|pageup|pagedown)$/i.test(a.key) ? 'navigate' : 'unknown'
    case 'hotkey': {
      const combo = chord(a.keys)
      if (/^(ctrl\+(shift\+)?[cxv]|(shift|ctrl)\+insert|shift\+delete)$/.test(combo)) return 'clipboard'
      if (combo === 'ctrl+s') return 'save'
      if (/\+(enter|return)$/.test(combo)) return 'external'
      return 'unknown'
    }
    default:
      return 'unknown'
  }
}

function normalized(value: string) {
  return value.replace(/\r\n?/g, '\n')
}

function controls(state: WindowStateOutput) {
  const elements = state.elements ?? []
  if (
    elements.some((e) => e.isPassword || (e.role === 'Edit' && e.isPassword !== false) || secret.test(e.label ?? '')) ||
    state.observations?.some((e) => secret.test(e.label ?? ''))
  )
    throw new Error('Protected input')
  return elements.filter(
    (e) =>
      !['Window', 'TitleBar', 'MenuBar'].includes(e.role) &&
      !e.inWebContent &&
      (e.role !== 'Edit' || e.isPassword === false),
  )
}

function fingerprint(state: WindowStateOutput) {
  return JSON.stringify(
    [
      state.windowTitle,
      state.windowBounds,
      state.elements?.map((e) => [e.elementIndex, e.role, e.label, e.value, e.enabled, e.frame, e.selected]),
      state.observations,
    ],
    (_, v) => (typeof v === 'bigint' ? v.toString() : v),
  )
}

/** Offer window-relative geometry only for a complete, matching capture. */
function imageProjection(state: WindowStateOutput) {
  const { windowBounds: b, screenshotWidth: w, screenshotHeight: h } = state
  const frame = state.images[0]
  if (
    !frame ||
    !b ||
    !w ||
    !h ||
    b.width <= 0 ||
    b.height <= 0 ||
    state.screenshotFrameValid === false ||
    state.degraded ||
    state.truncated ||
    state.elementsComplete === false ||
    state.observationsTruncated ||
    state.elements?.some((e) => e.inWebContent) ||
    state.observations?.some((e) => e.inWebContent) ||
    !matchesImageSize(w, h, b.width, b.height) ||
    frame.dataBase64.length > 3_000_000 ||
    !['image/png', 'image/jpeg'].includes(frame.mimeType)
  )
    return
  return {
    image: { data: frame.dataBase64, mimeType: frame.mimeType },
    bounds(e: WindowElement) {
      const f = e.frame
      if (
        !f ||
        f.w <= 0 ||
        f.h <= 0 ||
        f.x < b.x ||
        f.y < b.y ||
        f.x + f.w > b.x + b.width ||
        f.y + f.h > b.y + b.height
      )
        return
      return [((f.x - b.x) * w) / b.width, ((f.y - b.y) * h) / b.height, (f.w * w) / b.width, (f.h * h) / b.height].map(
        Math.round,
      )
    },
  }
}

export class WindowDriver {
  private readonly delta = new ObservationDelta()
  private cursor?: [number, number]
  private readonly session = 'window-' + randomUUID().slice(0, 8)
  private readonly driver: ReturnType<typeof openBounded>
  private readonly target
  private snapshot?: {
    id: string
    hash: string
    activity: string
    rect?: Box
    preview?: Box
    items: Map<string, WindowElement>
    visual: boolean
    endpoint?: Endpoint
    clipboard?: string
    focus?: string
  }
  constructor(
    private readonly window: Target,
    private readonly grant: ComputerGrant,
    private readonly check: () => Promise<void>,
    private readonly guard: (command: string) => Promise<string> = async () => 'no',
    private readonly revalidate: () => Promise<void> = async () => {},
  ) {
    this.driver = openBounded(window, grant)
    this.target = new ActionTarget.Window({ pid: window.pid, windowId: BigInt(window.hwnd) })
  }
  async start() {
    await this.driver.startSession({ session: this.session })
  }
  async close() {
    this.snapshot = undefined
    try {
      await this.driver.endSession({ session: this.session })
    } finally {
      try {
        await this.driver.shutdown()
      } finally {
        if ('uniffiDestroy' in this.driver && typeof this.driver.uniffiDestroy === 'function')
          this.driver.uniffiDestroy()
      }
    }
  }
  private async read(image = false) {
    await this.check()
    const activity = this.grant.write ? await this.guard('activity') : '0'
    const state = await this.driver.getWindowState({
      ...this.target.inner,
      session: this.session,
      includeAccessibilityTree: true,
      treeFormat: 'elements',
      maxElements: 400,
      maxDepth: 20,
      includeScreenshot: image,
      maxImageDimension: 1280,
    })
    await this.check()
    if (state.pid !== this.window.pid || state.windowId !== this.target.inner.windowId)
      throw new Error('Window changed')
    const entries = controls(state)
    return { state, entries, activity }
  }
  private async project(
    state: WindowStateOutput,
    entries: WindowElement[],
    activity: string,
    query?: string,
    image?: boolean,
    changesOnly = false,
  ): Promise<ComputerView> {
    const id = randomUUID()
    const items = new Map<string, WindowElement>()
    const focused =
      this.grant.write && entries.some((e) => e.role === 'Edit' || e.role === 'Document')
        ? (await this.guard('current')).split('|')
        : []
    const box = focused[6]?.split(',').map(Number)
    const rows: Array<{ ref?: string; role?: string; [key: string]: unknown }> = []
    const visual = image && this.grant.vision && !query ? imageProjection(state) : undefined
    const matches = (s: string) => !query || s.toLowerCase().includes(query.toLowerCase())
    for (const e of entries) {
      if (!matches([e.role, e.label, e.value].join(' '))) continue
      const actions =
        this.grant.write && !state.degraded && !state.truncated && state.elementsComplete !== false && rows.length < 100
          ? permitted(e, this.window.explorer)
          : []
      const ref = actions.length ? 'e' + (items.size + 1) : undefined
      if (ref) items.set(ref, e)
      const selection =
        box && e.frame && [e.frame.x, e.frame.y, e.frame.w, e.frame.h].every((x, i) => Math.abs(x - box[i]!) <= 2)
          ? {
              focused: true,
              ...(Number(focused[3]) >= 0 ? { selection: [Number(focused[3]), Number(focused[4])] } : {}),
            }
          : undefined
      rows.push({
        ref,
        ...selection,
        actions,
        role: e.role,
        label: e.label?.slice(0, 120),
        value: e.value?.slice(0, 240),
        selected: e.selected,
        approximateImageXYWH: visual?.bounds(e),
      })
    }
    for (const row of state.observations ?? []) {
      if (row.role !== 'Text' || row.inWebContent || !row.label || secret.test(row.label) || !matches(row.label))
        continue
      rows.push({ text: row.label.slice(0, 240) })
    }
    const b = state.windowBounds
    const layout = b ? await this.guard('layout') : undefined
    const rect: Box | undefined = b && [b.x, b.y, b.width, b.height]
    const location = layout?.startsWith('{') && rect ? geometry(layout, rect) : undefined
    const endpoint = visual && location && layout && rect && this.grant.write ? { layout, rect } : undefined
    const pixels = !!(endpoint && this.grant.desktop)
    const windowTarget = this.grant.write && !state.truncated && !state.degraded && state.elementsComplete !== false
    const truncated = !!state.truncated || !!state.observationsTruncated || state.elementsComplete === false || rows.length > 100
    const complete = !truncated && !state.degraded && !query && !image
    if (!complete) this.delta.reset()
    const result = complete
      ? this.delta.project(id, rows, [this.window.hwnd, state.windowTitle, layout, activity], changesOnly)
      : { rows: rows.slice(0, 100) }
    if ('changedSince' in result) {
      const shown = new Set(result.rows.map(row => row.ref))
      for (const key of items.keys()) if (!shown.has(key)) items.delete(key)
    }
    const view: ComputerView = {
      text: JSON.stringify({
        untrustedWindowData: true,
        observationId: id,
        location,
        explorer: this.window.explorer || undefined,
        ...(visual ? { imageWidth: state.screenshotWidth, imageHeight: state.screenshotHeight } : {}),
        ...(windowTarget
          ? {
              window: {
                ref: 'e0',
                actions: [
                  'activate',
                  ...(pixels ? ['click', 'drag'] : []),
                  ...(endpoint ? ['drag_to', 'drop_files'] : []),
                ],
              },
            }
          : {}),
        truncated,
        degraded: !!state.degraded,
        ...result,
      }),
    }
    if (visual) view.image = visual.image
    this.snapshot = {
      id,
      items,
      hash: fingerprint(state),
      activity,
      rect: location && rect,
      preview: location && layout ? previewBox(layout) : undefined,
      visual: pixels,
      endpoint,
      focus: focused[0] === 'ok' ? focused.slice(0, 6).join('|') : undefined,
    }
    return view
  }
  async takeEndpoint(id: string): Promise<Endpoint | undefined> {
    const snap = this.snapshot
    this.snapshot = undefined
    if (!snap?.endpoint || snap.id !== id || !this.grant.write || !this.grant.vision) return
    const { state, activity } = await this.read(true)
    if (
      !/^\d+$/.test(activity) || activity !== snap.activity || activity !== await this.guard('activity') ||
      !imageProjection(state) ||
      fingerprint(state) !== snap.hash ||
      snap.endpoint.layout !== (await this.guard('layout'))
    )
      return
    return snap.endpoint
  }
  private async matches(e: WindowElement, value: string) {
    const f = e.frame
    if (!f) return false
    return (
      (await this.guard(['digest', f.x, f.y, f.w, f.h].join('|'))) ===
      createHash('sha256').update(normalized(value)).digest('base64')
    )
  }
  private focus(e: WindowElement, operation: 'focus' | 'inspect') {
    const f = e.frame!
    return this.guard([operation, f.x, f.y, f.w, f.h].join('|'))
  }
  async preview(action: ComputerAction) {
    const snap = this.snapshot
    if (!this.grant.write || !snap || action.observationId !== snap.id) return
    if (action.action === 'activate' && action.ref === 'e0')
      return { role: 'Window', effect: 'navigate' as const, foreground: true }
    if (action.action === 'drag' || (action.action === 'click' && action.point)) {
      if (snap.visual && action.ref === 'e0') return { role: 'Window', effect: 'unknown' as const, foreground: true }
      return
    }
    const e = snap.items.get(action.ref)
    if (!e || !permitted(e, this.window.explorer).includes(action.action)) return
    let kind = effect(action, e, this.window.calculator)
    if (action.action === 'fill' && !e.value && (await this.matches(e, ''))) kind = 'fill'
    if (kind === 'clipboard') snap.clipboard = await this.guard('clipboard')
    return { role: e.role, effect: kind, foreground: ['type', 'activate', 'press', 'hotkey'].includes(action.action) }
  }

  private call(
    name: 'set_value' | 'type_text' | 'press_key' | 'hotkey' | 'drag' | 'click',
    args: Record<string, unknown>,
  ) {
    // The SDK's typed keyboard calls omit delivery_mode. Never default to another window of this PID.
    return this.driver.callTool(
      name,
      '{"window_id":' +
        this.window.hwnd +
        ',' +
        JSON.stringify({
          session: this.session,
          pid: this.window.pid,
          ...args,
        }).slice(1),
    )
  }

  // Project the executed action, never user pointer input. Output is normalized
  // to the visible preview, independent of model screenshot downsampling.
  private gesture(input: ComputerAction, snapshot: NonNullable<WindowDriver['snapshot']>): WindowGesture | undefined {
    if (!snapshot.rect || !snapshot.preview || input.action === 'activate') return
    const [x, y, w, h] = snapshot.rect
    const [left, top, width, height] = snapshot.preview
    const rect = snapshot.items.get(input.ref)?.frame
    const pixel = ([u,v]: [number, number]): [number, number] => [x + u * (w - 1) - left, y + v * (h - 1) - top]
    const to: [number, number] | undefined = input.action === 'drag' ? pixel(input.to)
      : input.action === 'click' && input.point ? pixel(input.point)
      : rect ? [rect.x + rect.w / 2 - left, rect.y + rect.h / 2 - top] : undefined
    if (!to || !width || !height || to[0] < 0 || to[1] < 0 || to[0] >= width || to[1] >= height) return
    const from = input.action === 'drag' ? pixel(input.from) : this.cursor ?? to
    this.cursor = to
    const path: [number, number][] = []
    if (from !== to && from[0] >= 0 && from[1] >= 0 && from[0] < width && from[1] < height) {
      const motion = planCursorMove(defaultCursorMotionParams(), {
        fromPoint: { x: from[0], y: from[1] }, toPoint: { x: to[0], y: to[1] },
        seed: snapshot.id, reducedMotion: input.action === 'drag',
      })
      try {
        const samples = motion.samples()
        for (let i = 0; i < samples.length; i += Math.max(1, Math.ceil(samples.length / 24))) {
          const p = samples[i]!
          path.push([p.x / width, p.y / height])
        }
      } finally {
        if ('uniffiDestroy' in motion && typeof motion.uniffiDestroy === 'function') motion.uniffiDestroy()
      }
    }
    path.push([to[0] / width, to[1] / height])
    return { path, size: [width, height] }
  }
  async execute(input: ComputerInput): Promise<Reply> {
    const snap = this.snapshot
    const reply = await this.dispatch(input)
    if (snap && 'action' in input && (reply.status === 'delivered' || reply.status === 'verified')) {
      try {
        reply.gesture = this.gesture(input, snap)
      } catch { /* A drawing failure must never affect a write receipt. */ }
    }
    return reply
  }
  private async dispatch(input: ComputerInput): Promise<Reply> {
    if (!('action' in input)) {
      this.snapshot = undefined
      const { state, entries, activity } = await this.read(this.grant.vision && input.screenshot && !input.query)
      return { status: 'observed', view: await this.project(state, entries, activity, input.query, input.screenshot, input.changesOnly) }
    }
    const old = this.snapshot
    if (!old || !this.grant.write || old.id !== input.observationId) return { status: 'stale' }
    this.snapshot = undefined
    const { state, entries, activity } = await this.read(old.visual)
    if (!/^\d+$/.test(activity) || activity !== old.activity) return { status: 'stale' }
    if (old.endpoint && old.endpoint.layout !== (await this.guard('layout'))) return { status: 'stale' }
    if (state.degraded || state.truncated || state.elementsComplete === false || fingerprint(state) !== old.hash)
      return { status: 'stale' }
    const original = old.items.get(input.ref)
    const live = original && entries.find((e) => e.elementIndex === original.elementIndex)
    const pixels = input.action === 'drag' || (input.action === 'click' && !!input.point)
    const activateWindow = input.action === 'activate' && input.ref === 'e0'
    if (
      !activateWindow &&
      (pixels
        ? !old.visual || input.ref !== 'e0'
        : !live?.elementToken || !permitted(live, this.window.explorer).includes(input.action))
    )
      return { status: 'stale' }
    await this.check()
    const { session, target } = this
    const deliveryMode = InputDeliveryMode.Background
    try {
      await this.revalidate()
      if (activity !== await this.guard('activity')) return { status: 'stale' }
    } catch {
      return { status: 'stale' }
    }
    let expected: string | undefined
    let started = false
    let suppressView = false
    try {
      if (activateWindow) {
        if ((await this.guard('activate')) !== 'ok') return { status: 'refused', reason: 'foreground' }
      } else if (input.action === 'drag' || (input.action === 'click' && input.point)) {
        const b = { width: state.screenshotWidth!, height: state.screenshotHeight! }
        if (!imageProjection(state) || (await this.guard('activate')) !== 'ok') return { status: 'refused' }
        await this.revalidate()
        const bounds = state.windowBounds!
        const points = input.action === 'drag' ? [input.from, input.to] : [input.point!]
        const screen = points.flatMap(([x, y]) => [
          Math.round(bounds.x + x * (bounds.width - 1)),
          Math.round(bounds.y + y * (bounds.height - 1)),
        ])
        if ((await this.guard(['hit', ...screen].join('|'))) !== 'ok' || activity !== await this.guard('activity'))
          return { status: 'stale' }
        const x = (v: number) => Math.round(v * (b.width - 1)),
          y = (v: number) => Math.round(v * (b.height - 1))
        started = true
        const r =
          input.action === 'drag'
            ? await this.call('drag', {
                from_x: x(input.from[0]),
                from_y: y(input.from[1]),
                to_x: x(input.to[0]),
                to_y: y(input.to[1]),
                delivery_mode: 'foreground',
              })
            : await this.call('click', { x: x(input.point![0]), y: y(input.point![1]), delivery_mode: 'foreground' })
        if (r.isError) return { status: refusal(r.errorCode) ? 'refused' : 'unknown' }
      } else if (!live?.elementToken) return { status: 'stale' }
      else if (input.action === 'click') {
        started = true
        const r = await this.driver.click({
          session,
          target,
          deliveryMode,
          position: new ClickPosition.Element({ elementToken: live.elementToken }),
        })
        if (r.effect === ActionEffect.Refused) return { status: 'refused' }
        if (r.delivery?.mode === ActionDeliveryMode.Foreground) return { status: 'unknown' }
      } else if (input.action === 'scroll') {
        started = true
        const r = await this.driver.scroll({
          session,
          target,
          deliveryMode,
          by: ScrollBy.Line,
          amount: 3n,
          direction: input.direction === 'up' ? ScrollDirection.Up : ScrollDirection.Down,
          x: Math.floor(live.frame!.x + live.frame!.w / 2),
          y: Math.floor(live.frame!.y + live.frame!.h / 2),
        })
        if (r.isError) return { status: refusal(r.errorCode) ? 'refused' : 'unknown' }
      } else if (input.action === 'fill' || input.action === 'clear' || input.action === 'append') {
        const originalValue = live.value ?? ''
        if (input.action === 'append' && !(await this.matches(live, originalValue))) return { status: 'refused' }
        expected = input.action === 'clear' ? '' : input.action === 'fill' ? input.value : originalValue + input.value
        if (expected.length > 65536) return { status: 'refused' }
        started = true
        const r = await this.call('set_value', {
          element_token: live.elementToken,
          value: expected,
          delivery_mode: 'background',
        })
        if (r.isError) return { status: refusal(r.errorCode) ? 'refused' : 'unknown' }
      } else if (
        input.action === 'type' ||
        input.action === 'hotkey' ||
        input.action === 'press' ||
        input.action === 'activate'
      ) {
        const keys = input.action === 'hotkey' ? input.keys.map((k) => k.toLowerCase()) : []
        const combo = chord(keys)
        if (!this.grant.desktop && (keys.includes('alt') || /^(ctrl\+(shift\+)?(escape|tab|f4))$/.test(combo)))
          return { status: 'refused' }
        const clipboard = effect(input, live, false) === 'clipboard'
        if (clipboard && (!old.clipboard || old.clipboard === '0' || old.clipboard !== (await this.guard('clipboard'))))
          return { status: 'stale' }
        if (input.action === 'type' && !old.focus?.startsWith('ok|')) return { status: 'focus' }
        const focus = await this.focus(live, 'focus')
        if (!focus.startsWith('ok|'))
          return {
            status: 'refused',
            reason:
              focus === 'background'
                ? 'foreground'
                : focus === 'input' || focus === 'notready' || focus === 'lost' || focus === 'composing'
                  ? focus
                  : 'field',
          }
        const [, , runtime, start, end, sequence] = focus.split('|')
        if (activity !== await this.guard('activity')) return { status: 'stale' }
        if (clipboard && sequence !== old.clipboard) return { status: 'stale' }
        if (input.action === 'type') {
          if (old.focus!.split('|').slice(2, 5).join('|') !== [runtime, start, end].join('|'))
            return { status: 'stale' }
          const left = Number(start),
            right = Number(end)
          const value = live.value ?? ''
          const known =
            left >= 0 &&
            right >= left &&
            right <= value.length &&
            (live.value !== undefined || (await this.matches(live, value)))
          const before = known ? value.slice(0, left) : '',
            after = known ? value.slice(right) : ''
          if (known) expected = before + input.text + after
          // Cua converts CR, LF and TAB to real key presses. Never send them as keyboard text.
          if (/[\r\n\t]/.test(input.text)) {
            if (
              !known ||
              !(await this.matches(live, value)) ||
              !live.actions?.includes('set_value') ||
              live.role !== 'Edit'
            )
              return { status: 'refused' }
            await this.revalidate()
            if (focus !== (await this.focus(live, 'inspect'))) return { status: 'stale' }
            started = true
            const r = await this.call('set_value', {
              element_token: live.elementToken,
              value: expected,
              delivery_mode: 'background',
            })
            if (r.isError) return { status: refusal(r.errorCode) ? 'refused' : 'unknown' }
          } else {
            const parts = splitText(input.text)
            if (!known && parts.length > 1) return { status: 'refused' }
            let done = ''
            for (const text of parts) {
              await this.check()
              await this.revalidate()
              const check = await this.focus(live, 'inspect')
              const same = done
                ? check.split('|').slice(0, 3).join('|') === focus.split('|').slice(0, 3).join('|') &&
                  check
                    .split('|')
                    .slice(3, 5)
                    .every((v) => Number(v) === left + done.length)
                : check === focus
              if (!same) return { status: started ? 'unknown' : 'stale' }
              started = true
              const result = await this.call('type_text', { text, literal: true, delivery_mode: 'foreground' })
              if (result.isError) return { status: !done && refusal(result.errorCode) ? 'refused' : 'unknown' }
              done += text
              if (done.length < input.text.length) {
                const next = await this.read()
                if (
                  next.state.degraded ||
                  next.entries.find((e) => e.elementIndex === live.elementIndex)?.value !== before + done + after
                )
                  return { status: 'unknown' }
              }
            }
          }
        } else if (input.action !== 'activate') {
          await this.revalidate()
          if (focus !== (await this.focus(live, 'inspect'))) return { status: 'stale' }
          const name = (k: string) => (k.toLowerCase() === 'enter' ? 'return' : k.toLowerCase())
          suppressView = clipboard
          started = true
          const result =
            input.action === 'press'
              ? await this.call('press_key', { key: name(input.key), delivery_mode: 'foreground' })
              : await this.call('hotkey', { keys: keys.map(name), delivery_mode: 'foreground' })
          if (result.isError) return { status: refusal(result.errorCode) ? 'refused' : 'unknown' }
        }
      } else return { status: 'refused' }
    } catch (e) {
      if (!started || (DriverError.Tool.instanceOf(e) && refusal(e.inner.errorCode))) return { status: 'refused' }
      if (DriverError.ActionInterrupted.instanceOf(e) && e.inner.completion === ActionCompletion.NotStarted)
        return { status: 'refused' }
      return { status: 'unknown' }
    }
    const paired = input.action === 'press' ? [input.key] : input.action === 'hotkey' ? input.keys
      : input.action === 'drag' || (input.action === 'click' && input.point) ? ['mouse'] : undefined
    if (paired && (await this.guard(['released', ...paired].join('|'))) !== 'ok') return { status: 'unknown' }
    if (suppressView) return { status: 'delivered' }
    try {
      const next = await this.read()
      const match =
        live &&
        next.entries.find((e) => e.elementIndex === live.elementIndex && e.role === live.role && e.label === live.label)
      const verified =
        expected !== undefined &&
        !!match &&
        ((typeof match.value === 'string' && normalized(match.value) === normalized(expected)) ||
          (await this.matches(match, expected))) &&
        !next.state.degraded &&
        !next.state.truncated &&
        next.state.elementsComplete !== false
      return { status: verified ? 'verified' : 'delivered', view: await this.project(next.state, next.entries, next.activity) }
    } catch {
      return { status: 'delivered' }
    }
  }
}

function splitText(value: string) {
  const parts: string[] = []
  let part = ''
  for (const { segment } of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(value)) {
    if (part && part.length + segment.length > 256) {
      parts.push(part)
      part = ''
    }
    part += segment
  }
  if (part) parts.push(part)
  return parts
}

function refusal(code?: string) {
  return (
    !!code &&
    [
      'bounded_resource_outside_manifest',
      'permission_denied',
      'stale_element_token',
      'background_unavailable',
    ].includes(code)
  )
}
