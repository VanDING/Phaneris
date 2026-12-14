import { randomUUID } from 'node:crypto'
import { mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  CuaDriver,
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
import type { ComputerInput, ComputerAction, ComputerGrant, ComputerView } from '@phaneris/shared/agent/computer-use'

export interface Target {
  pid: number
  hwnd: string
  calculator: boolean
}
export type Reply = {
  status: 'observed' | 'verified' | 'delivered' | 'refused' | 'stale' | 'unknown'
  view?: ComputerView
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
          (grant.write ? ', click, set_value, scroll' : '') +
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
const safeButton = /^(?:preview|next page|previous page|zoom in|zoom out|预览|下一页|上一页|放大|缩小)$/i
const calculatorButton =
  /^(?:[0-9+*/%=×÷−.-]|[零一二三四五六七八九]|[加减乘除]|乘以|除以|等于|清除|小数点|加上|减去|加号|减号|plus|minus|multiply by|divide by|equals|clear|decimal separator|zero|one|two|three|four|five|six|seven|eight|nine)$/i

function permitted(e: WindowElement, calculator: boolean): ComputerAction['action'][] {
  if (!e.elementToken || !e.enabled || e.inWebContent || e.isPassword || !e.label || secret.test(e.label)) return []
  const out: ComputerAction['action'][] = []
  if (e.role === 'Edit' && e.isPassword === false && e.actions?.includes('set_value')) out.push('fill')
  if (
    e.role === 'Button' &&
    e.actions?.includes('invoke') &&
    (safeButton.test(e.label) || (calculator && calculatorButton.test(e.label)))
  )
    out.push('click')
  if (e.actions?.includes('scroll') && e.frame && (e.role !== 'Edit' || e.isPassword === false)) out.push('scroll')
  return out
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

/** UIA frames are in screen coordinates. Offer relative visual hints only
 * when the capture and window have matching proportions. Never click pixels. */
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
    Math.abs(w - (h * b.width) / b.height) > 3 ||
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
  private readonly session = 'window-' + randomUUID().slice(0, 8)
  private readonly driver: ReturnType<typeof openBounded>
  private readonly target
  private snapshot?: { id: string; hash: string; items: Map<string, WindowElement> }
  constructor(
    private readonly window: Target,
    private readonly grant: ComputerGrant,
    private readonly check: () => Promise<void>,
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
    return { state, entries }
  }
  private project(state: WindowStateOutput, entries: WindowElement[], query?: string, image?: boolean): ComputerView {
    const id = randomUUID()
    const items = new Map<string, WindowElement>()
    const rows: unknown[] = []
    const visual = image && this.grant.vision && !query ? imageProjection(state) : undefined
    const matches = (s: string) => !query || s.toLowerCase().includes(query.toLowerCase())
    for (const e of entries) {
      if (!matches([e.role, e.label, e.value].join(' '))) continue
      const actions =
        this.grant.write && !state.degraded && !state.truncated && state.elementsComplete !== false && rows.length < 100
          ? permitted(e, this.window.calculator)
          : []
      const ref = actions.length ? 'e' + (items.size + 1) : undefined
      if (ref) items.set(ref, e)
      rows.push({
        ref,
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
    const view: ComputerView = {
      text: JSON.stringify({
        untrustedWindowData: true,
        observationId: id,
        truncated:
          !!state.truncated || !!state.observationsTruncated || state.elementsComplete === false || rows.length > 100,
        degraded: !!state.degraded,
        rows: rows.slice(0, 100),
      }),
    }
    if (visual) view.image = visual.image
    this.snapshot = { id, items, hash: fingerprint(state) }
    return view
  }
  preview(action: ComputerAction) {
    const snap = this.snapshot
    const e = snap?.items.get(action.ref)
    if (
      !this.grant.write ||
      !snap ||
      action.observationId !== snap.id ||
      !e ||
      !permitted(e, this.window.calculator).includes(action.action)
    )
      return
    return { label: e.label!.slice(0, 120), replaces: !!e.value, calculator: this.window.calculator }
  }
  async execute(input: ComputerInput): Promise<Reply> {
    if (!('action' in input)) {
      this.snapshot = undefined
      const { state, entries } = await this.read(this.grant.vision && input.screenshot && !input.query)
      return { status: 'observed', view: this.project(state, entries, input.query, input.screenshot) }
    }
    const old = this.snapshot
    const valid = this.preview(input)
    if (!valid || !old) return { status: 'stale' }
    this.snapshot = undefined
    const original = old.items.get(input.ref)!
    const { state, entries } = await this.read()
    const live = entries.find((e) => e.elementIndex === original.elementIndex)
    if (
      state.degraded ||
      state.truncated ||
      state.elementsComplete === false ||
      fingerprint(state) !== old.hash ||
      !live?.elementToken ||
      !permitted(live, this.window.calculator).includes(input.action)
    )
      return { status: 'stale' }
    await this.check()
    const session = this.session,
      target = this.target,
      deliveryMode = InputDeliveryMode.Background
    try {
      if (input.action === 'click') {
        const r = await this.driver.click({
          session,
          target,
          deliveryMode,
          position: new ClickPosition.Element({ elementToken: live.elementToken }),
        })
        if (r.effect === ActionEffect.Refused) return { status: 'refused' }
        if (r.delivery?.mode === ActionDeliveryMode.Foreground) return { status: 'unknown' }
      } else {
        // Tool protocol requires a JSON integer. Interpolate only the validated decimal HWND.
        const result =
          input.action === 'fill'
            ? await this.driver.callTool(
                'set_value',
                '{"window_id":' +
                  this.window.hwnd +
                  ',' +
                  JSON.stringify({
                    session,
                    pid: this.window.pid,
                    element_token: live.elementToken,
                    value: input.value,
                    delivery_mode: 'background',
                  }).slice(1),
              )
            : await this.driver.scroll({
                session,
                target,
                deliveryMode,
                by: ScrollBy.Line,
                amount: 3n,
                direction: input.direction === 'up' ? ScrollDirection.Up : ScrollDirection.Down,
                x: Math.floor(live.frame!.x + live.frame!.w / 2),
                y: Math.floor(live.frame!.y + live.frame!.h / 2),
              })
        if (result.isError) return { status: refusal(result.errorCode) ? 'refused' : 'unknown' }
      }
    } catch (e) {
      if (DriverError.Tool.instanceOf(e) && refusal(e.inner.errorCode)) return { status: 'refused' }
      if (DriverError.ActionInterrupted.instanceOf(e) && e.inner.completion === ActionCompletion.NotStarted)
        return { status: 'refused' }
      return { status: 'unknown' }
    }
    try {
      const next = await this.read()
      const match = next.entries.filter((e) => e.role === live.role && e.label === live.label)
      const verified =
        input.action === 'fill' && match.length === 1 && match[0]?.value === input.value && !next.state.degraded
      return { status: verified ? 'verified' : 'delivered', view: this.project(next.state, next.entries) }
    } catch {
      return { status: 'delivered' }
    }
  }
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
