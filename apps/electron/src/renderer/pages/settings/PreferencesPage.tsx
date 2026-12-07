/**
 * Personal profile and preferences.
 *
 * Combines a local, read-only usage profile with the existing editable
 * preferences document. The page deliberately follows the settings system's
 * single-page layout: no nested tabs or secondary navigation.
 */

import * as React from 'react'
import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, X } from '@phaneris/ui/icons'
import { Button, Spinner } from '@phaneris/ui'
import { useAtomValue, useSetAtom } from 'jotai'
import { personalProfileAtom } from '@/atoms/personal-profile'
import { CrossfadeAvatar } from '@/components/ui/avatar'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { ScrollArea } from '@/components/ui/scroll-area'
import { routes } from '@/lib/navigate'
import {
  SettingsSection,
  SettingsCard,
  SettingsInput,
  SettingsTextarea,
} from '@/components/settings'
import { EditPopover, EditButton, getEditConfig } from '@/components/ui/EditPopover'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import { ProfileActivityHeatmap } from './ProfileActivityHeatmap'
import PersonalUsageSection from './PersonalUsageSection'
import { computeProfileActivity } from './profile-activity'
import { emptyFormState, parsePreferences, readPreferencesDocument, getInitials, type PreferencesFormState } from '@/lib/personal-profile'
import { updatePreferencesDocument } from '@/lib/update-preferences'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'preferences',
}

function mergeProfileEdits(state: PreferencesFormState, baseline: PreferencesFormState, existing: Record<string, unknown>) {
  const prefs = { ...existing }
  for (const field of ['name', 'timezone', 'notes'] as const) {
    if (state[field] === baseline[field]) continue
    if (state[field]) prefs[field] = state[field]
    else delete prefs[field]
  }
  if (state.avatarDataUrl !== baseline.avatarDataUrl) {
    if (state.avatarDataUrl) prefs.avatar = { kind: 'image', dataUrl: state.avatarDataUrl }
    else delete prefs.avatar
  }
  if (state.city !== baseline.city || state.country !== baseline.country) {
    const location = existing.location && typeof existing.location === 'object' && !Array.isArray(existing.location)
      ? { ...existing.location }
      : {} as Record<string, unknown>
    for (const field of ['city', 'country'] as const) {
      if (state[field] === baseline[field]) continue
      if (state[field]) location[field] = state[field]
      else delete location[field]
    }
    if (Object.keys(location).length) prefs.location = location
    else delete prefs.location
  }
  return prefs
}

function formatCompactNumber(value: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    notation: value >= 10_000 ? 'compact' : 'standard',
    maximumFractionDigits: value >= 1_000_000 ? 1 : 0,
  }).format(value)
}

export default function PreferencesPage() {
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage ?? i18n.language
  const [formState, setFormState] = useState<PreferencesFormState>(emptyFormState)
  const setPersonalProfile = useSetAtom(personalProfileAtom)
  const sessionMetaMap = useAtomValue(sessionMetaMapAtom)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [saveFailed, setSaveFailed] = useState(false)
  const [preferencesPath, setPreferencesPath] = useState<string | null>(null)
  const formStateRef = useRef(formState)
  const savedForm = useRef<PreferencesFormState | null>(null)
  const saveQueue = useRef(Promise.resolve())
  const mounted = useRef(false)

  const saveEdits = useCallback(() => {
    saveQueue.current = saveQueue.current.then(async () => {
      const baseline = savedForm.current
      const state = formStateRef.current
      if (!baseline || !(Object.keys(state) as Array<keyof PreferencesFormState>).some(field => state[field] !== baseline[field])) return

      const serialized = await updatePreferencesDocument(document => mergeProfileEdits(state, baseline, document))
      savedForm.current = state
      setPersonalProfile(parsePreferences(serialized).form)
      if (mounted.current) setSaveFailed(false)
    }).catch(error => {
      console.error('Failed to save profile preferences:', error)
      if (mounted.current) setSaveFailed(true)
    })
  }, [setPersonalProfile])

  useEffect(() => {
    let cancelled = false
    void window.electronAPI.readPreferences().then(result => {
      if (cancelled) return
      const parsed = readPreferencesDocument(result.content)
      if (!parsed) throw new Error('Invalid preferences document')
      savedForm.current = parsed.form
      formStateRef.current = parsed.form
      setFormState(parsed.form)
      setPersonalProfile(parsed.form)
      setPreferencesPath(result.path)
      setLoadStatus('ready')
    }).catch(error => {
      if (cancelled) return
      console.error('Failed to load stored user preferences:', error)
      setLoadStatus('error')
    })
    return () => { cancelled = true }
  }, [loadAttempt, setPersonalProfile])

  useEffect(() => {
    if (loadStatus !== 'ready') return
    const timeout = setTimeout(saveEdits, 500)
    return () => clearTimeout(timeout)
  }, [formState, loadStatus, saveEdits])

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      saveEdits()
    }
  }, [saveEdits])

  const updateField = useCallback(<K extends keyof PreferencesFormState>(
    field: K,
    value: PreferencesFormState[K],
  ) => {
    if (!mounted.current || !savedForm.current) return
    const next = { ...formStateRef.current, [field]: value }
    formStateRef.current = next
    setFormState(next)
  }, [])

  const chooseAvatar = useCallback(async () => {
    try {
      const [path] = await window.electronAPI.openFileDialog()
      if (!path) return
      const dataUrl = await window.electronAPI.readFilePreviewDataUrl(path, 512)
      if (!dataUrl.startsWith('data:image/png;base64,')) throw new Error('Unsupported image')
      updateField('avatarDataUrl', dataUrl)
    } catch (error) {
      console.error('Failed to select profile image:', error)
    }
  }, [updateField])

  const sessions = useMemo(() => [...sessionMetaMap.values()], [sessionMetaMap])
  const profile = useMemo(() => computeProfileActivity(sessions), [sessions])
  const displayName = formState.name.trim() || t('settings.preferences.defaultName')
  const locationParts = [formState.city, formState.country].filter(Boolean)
  const profileMeta = [locationParts.join(', '), formState.timezone].filter(Boolean).join(' · ')

  const metrics = [
    [formatCompactNumber(profile.totalSessions, locale), t('settings.preferences.totalSessions')],
    [formatCompactNumber(profile.totalTokens, locale), t('settings.preferences.lifetimeTokens')],
  ]

  return (
    <div className="h-full flex flex-col">
      <PanelHeader
        title={t('settings.preferences.title')}
        actions={<HeaderMenu route={routes.view.settings('preferences')} helpFeature="preferences" />}
      />
      {loadStatus === 'loading' ? (
        <div className="flex flex-1 items-center justify-center" role="status">
          <Spinner className="text-title text-text-secondary" />
          <span className="sr-only">{t('common.loading')}</span>
        </div>
      ) : loadStatus === 'error' ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center">
          <p role="alert" className="text-body text-text-secondary">{t('settings.preferences.loadFailed')}</p>
          <Button variant="outline" onClick={() => { setLoadStatus('loading'); setLoadAttempt(attempt => attempt + 1) }}>{t('common.retry')}</Button>
        </div>
      ) : <div className="flex-1 min-h-0">
        <ScrollArea className="h-full" viewportClassName="mask-fade-y">
          <div className="px-5 py-8 max-w-3xl mx-auto">
            <div className="space-y-8">
              <section className="flex flex-col items-center text-center pt-2 pb-1">
                <div className="group relative h-20 w-20">
                  <CrossfadeAvatar
                    src={formState.avatarDataUrl || undefined}
                    alt={displayName}
                    fallback={getInitials(displayName)}
                    className="h-20 w-20 rounded-full bg-accent text-display font-medium text-background shadow-minimal select-none"
                    fallbackClassName="bg-accent text-background"
                    imageClassName="object-cover"
                  />
                  <button
                    type="button"
                    onClick={chooseAvatar}
                    title={t('common.change')}
                    className="craft-row-actions craft-control absolute inset-0 flex items-center justify-center rounded-full bg-black/45 text-white opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Camera className="h-5 w-5" />
                  </button>
                  {formState.avatarDataUrl && (
                    <button
                      type="button"
                      onClick={() => updateField('avatarDataUrl', '')}
                      title={t('common.remove')}
                      className="craft-row-actions craft-control absolute -right-1 -top-1 z-component-chrome flex h-6 w-6 items-center justify-center rounded-full border border-border bg-background text-text-secondary opacity-0 shadow-minimal transition-[opacity,color] hover:text-foreground group-hover:opacity-100 focus-visible:opacity-100"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <h2 className="mt-4 text-display font-semibold tracking-tight">{displayName}</h2>
                {profileMeta && <p className="mt-1 text-body text-text-secondary">{profileMeta}</p>}
                <p className="mt-2 text-meta text-text-secondary">{t('settings.preferences.avatarStorage')}</p>
              </section>

              <SettingsCard divided={false}>
                <div className="grid grid-cols-2">
                  {metrics.map(([value, label], index) => (
                    <div
                      key={label}
                      className={`relative px-3 py-4 text-center ${index >= 2 ? 'border-t sm:border-t-0 border-border/50' : ''}`}
                    >
                      {index > 0 && (
                        <div className={`${index === 2 ? 'hidden sm:block' : ''} absolute left-0 top-3 bottom-3 w-px bg-border/50`} />
                      )}
                      <div className="text-reading font-semibold tabular-nums">{value}</div>
                      <div className="mt-1 text-meta text-text-secondary">{label}</div>
                    </div>
                  ))}
                </div>
              </SettingsCard>

              <SettingsSection
                title={t('settings.preferences.activity')}
                description={t('settings.preferences.activityDesc')}
              >
                <ProfileActivityHeatmap calendar={profile.calendar} locale={locale} />
              </SettingsSection>

              <PersonalUsageSection />

              {saveFailed && (
                <div className="flex flex-wrap items-center gap-3">
                  <p role="alert" className="text-body text-destructive-text">{t('settings.preferences.saveFailed')}</p>
                  <Button variant="outline" onClick={saveEdits}>{t('common.retry')}</Button>
                </div>
              )}
              <SettingsSection title={t('settings.preferences.basicInfo')} description={t('settings.preferences.modelUse')}>
                <SettingsCard>
                  <SettingsInput
                    label={t('settings.preferences.name')}
                    controlWidth="medium"
                    value={formState.name}
                    onChange={value => updateField('name', value)}
                    placeholder={t('settings.preferences.namePlaceholder')}
                    inCard
                  />
                  <SettingsInput
                    label={t('settings.preferences.timezone')}
                    value={formState.timezone}
                    onChange={value => updateField('timezone', value)}
                    placeholder={t('settings.preferences.timezonePlaceholder')}
                    inCard
                  />
                </SettingsCard>
              </SettingsSection>

              <SettingsSection title={t('settings.preferences.location')}>
                <SettingsCard>
                  <SettingsInput
                    label={t('settings.preferences.city')}
                    controlWidth="medium"
                    value={formState.city}
                    onChange={value => updateField('city', value)}
                    placeholder={t('settings.preferences.cityPlaceholder')}
                    inCard
                  />
                  <SettingsInput
                    label={t('settings.preferences.country')}
                    controlWidth="medium"
                    value={formState.country}
                    onChange={value => updateField('country', value)}
                    placeholder={t('settings.preferences.countryPlaceholder')}
                    inCard
                  />
                </SettingsCard>
              </SettingsSection>

              <SettingsSection
                title={t('settings.preferences.notes')}
                action={preferencesPath ? (
                  <EditPopover
                    trigger={<EditButton />}
                    {...getEditConfig('preferences-notes', preferencesPath)}
                    secondaryAction={{
                      label: t('common.editFile'),
                      filePath: preferencesPath,
                    }}
                  />
                ) : null}
              >
                <SettingsCard divided={false}>
                  <SettingsTextarea
                    value={formState.notes}
                    onChange={value => updateField('notes', value)}
                    placeholder={t('settings.preferences.notesPlaceholder')}
                    rows={5}
                    inCard
                  />
                </SettingsCard>
              </SettingsSection>
            </div>
          </div>
        </ScrollArea>
      </div>}
    </div>
  )
}
