import { useEffect, useRef } from 'react'
import { useAtom } from 'jotai'
import { settingsTargetAtom } from './settings-search'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useActiveWorkspace } from '@/context/AppShellContext'
import { getSettingsPage, type SettingsSubpage } from '../../../shared/settings-registry'
import './settings.css'

const targetKeys: Record<string, string> = {
  WeChat: 'settings.messaging.wechat.title',
  WeCom: 'settings.messaging.wecom.title',
  Lark: 'settings.messaging.lark.title',
  'settings.ai.performance': 'settings.ai.cacheTitle',
  'settings.assistant.manageBranches': 'settings.assistant.branches',
  'settings.profile.callMe': 'settings.preferences.name',
  'settings.preferences.notes': 'settings.profile.notes',
  'settings.notifications.title': 'settings.notifications.desktopNotifications',
  'settings.power.title': 'settings.power.keepScreenAwake',
  'settings.memory.title': 'settings.memory.learning',
  'settings.extra.assistantTasks': 'settings.extra.concurrency',
  'settings.preferences.totalSessions': 'settings.usage.sessions',
  'settings.about.versionAndUpdates': 'settings.about.version',
}

export function SettingsHeading({
  page,
  action,
  subtitle,
  initialSection,
}: {
  page: SettingsSubpage
  action?: ReactNode
  subtitle?: string
  initialSection?: SettingsSubpage
}) {
  const { t } = useTranslation()
  const workspace = useActiveWorkspace()
  const { labelKey, group } = getSettingsPage(page)
  const isWorkspace = group === 'workspace'
  const header = useRef<HTMLElement>(null)
  const [request, setTarget] = useAtom(settingsTargetAtom)
  const anchored = useRef(false)

  useEffect(() => {
    const body = header.current?.closest<HTMLElement>('.settings-page-body')
    if (!body) return
    const target = request?.page === page ? request : undefined
    if (!target && (!initialSection || anchored.current)) return
    // Some sections only mount after asynchronous settings reads.
    const observer = new MutationObserver(findRow)
    const timeout = window.setTimeout(finish, 2200)
    function finish() {
      observer.disconnect()
      window.clearTimeout(timeout)
      anchored.current = true
      if (target) setTarget((current) => (current === target ? null : current))
    }
    function findRow() {
      if (!body) return
      if (target && !target.key) {
        body.closest('[data-slot="scroll-area-viewport"]')?.scrollTo({ top: 0 })
        finish()
        return
      }
      const nodes = body.querySelectorAll<HTMLElement>(
        'label, label > span, label > div, h2, dt, .craft-field-label, .text-text-primary, [aria-label], [data-setting], [data-layout="settings-row"]'
      )
      const key = target ? (targetKeys[target.key] ?? target.key) : ''
      const label = target && key === target.key ? target.label : key && t(key)
      const section = target ? target.section : initialSection
      const match =
        (target && body.querySelector<HTMLElement>(`[data-setting="${CSS.escape(key)}"]`)) ??
        (target &&
          Array.from(nodes).find(
            (node) => node.textContent?.trim() === label || node.getAttribute('aria-label') === label
          )) ??
        (target && (key.startsWith('settings.ai.decisions.') || key === 'settings.extra.deadline')
          ? body.querySelector<HTMLElement>('.settings-section-heading h2')
          : null) ??
        (key === 'settings.extra.fullOutput' && body.querySelector<HTMLElement>('[data-rtk-unavailable]') || undefined) ??
        (section && body.querySelector<HTMLElement>(`[data-section="${section}"]`))
      if (!match) return
      const row = match.closest<HTMLElement>('[data-layout="settings-row"], .inline-meta, .labeled') ?? match
      row.scrollIntoView({
        block:
          row.offsetHeight > (body.closest('[data-slot="scroll-area-viewport"]')?.clientHeight ?? body.clientHeight)
            ? 'start'
            : 'center',
      })
      if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        row.animate(
          [
            { backgroundColor: 'color-mix(in srgb, var(--accent) 14%, transparent)' },
            { backgroundColor: 'transparent' },
          ],
          1400
        )
      }
      finish()
    }
    observer.observe(body, { childList: true, subtree: true })
    findRow()
    return () => {
      observer.disconnect()
      window.clearTimeout(timeout)
    }
  }, [page, request, setTarget, initialSection, t])
  if (page === 'preferences') return <header ref={header} hidden />
  return (
    <header ref={header} className="settings-page-heading">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-x-3">
          <h1>{t(labelKey)}</h1>
          {isWorkspace && workspace && <span className="truncate text-body text-text-secondary">{workspace.name}</span>}
        </div>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {action}
    </header>
  )
}
