import { settingsTargetAtom } from './settings-search'
import { useState, useEffect, useCallback, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Button, Spinner, Stack } from '@phaneris/ui'
import { atom, useAtom, useAtomValue, useSetAtom, useStore } from 'jotai'
import { personalProfileAtom } from '@/atoms/personal-profile'
import { PanelHeader } from '@/components/app-shell/PanelHeader'
import { HeaderMenu } from '@/components/ui/HeaderMenu'
import { ScrollArea } from '@/components/ui/scroll-area'
import { routes } from '@/lib/navigate'
import type { DetailsPageMeta } from '@/lib/navigation-registry'
import {
  emptyFormState,
  mergeProfileEdits,
  parsePreferences,
  readPreferencesDocument,
  type PreferencesFormState,
} from '@/lib/personal-profile'
import { updatePreferencesDocument } from '@/lib/update-preferences'
import { SettingsHeading } from './SettingsHeading'
import { ProfileCover, type ProfileDraft } from './ProfileCover'
import { ProfileNotes } from './ProfileNotes'
import { ProfileActivityHeatmap } from './ProfileActivityHeatmap'
import './profile.css'

export const meta: DetailsPageMeta = {
  navigator: 'settings',
  slug: 'preferences',
}

const draftAtom = atom<ProfileDraft | null>(null)
const pendingAtom = atom<Partial<PreferencesFormState>>({})
// Finish the previous page's writes before reading the profile on a quick return.
let writes = Promise.resolve()

export default function PreferencesPage() {
  const { t } = useTranslation()
  const [formState, setFormState] = useState<PreferencesFormState>(emptyFormState)
  const setPersonalProfile = useSetAtom(personalProfileAtom)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [loadStatus, setLoadStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [saveStatus, setSaveStatus] = useState<'idle' | 'pending' | 'saved' | 'failed'>('idle')
  const personalProfileZone = useAtomValue(personalProfileAtom).timezone
  const [draft, setDraft] = useAtom(draftAtom)
  const [showNotes, setShowNotes] = useState(false)
  const store = useStore()
  const setPending = useSetAtom(pendingAtom)
  const target = useAtomValue(settingsTargetAtom)
  useEffect(() => {
    if (target?.page !== 'preferences') return
    const isIdentity = [
      'settings.profile.callMe',
      'settings.profile.edit',
      'settings.profile.bio',
      'settings.preferences.name',
      'settings.profile.avatar',
      'settings.preferences.location',
      'settings.preferences.city',
      'settings.preferences.region',
      'settings.preferences.country',
      'settings.preferences.timezone',
    ].includes(target.key)
    setShowNotes(target.key === 'settings.profile.notes' || target.key === 'settings.preferences.notes')
    if (isIdentity) setDraft((current) => current ?? {})
  }, [target, setDraft])

  const formStateRef = useRef(formState)
  const savedForm = useRef<PreferencesFormState | null>(null)
  const mounted = useRef(false)

  const saveEdits = useCallback(() => {
    writes = writes
      .then(async () => {
        const baseline = savedForm.current
        const state = formStateRef.current
        if (!baseline) return
        const changed = (Object.keys(state) as Array<keyof PreferencesFormState>).some(
          (field) => state[field] !== baseline[field]
        )
        const clearPending = () =>
          setPending((current) =>
            Object.fromEntries(
              Object.entries(current).filter(([key, value]) => state[key as keyof PreferencesFormState] !== value)
            )
          )
        if (!changed) {
          clearPending()
          // Undoing an edit before the debounce expires leaves nothing to persist.
          if (mounted.current) setSaveStatus((current) => (current === 'saved' ? current : 'idle'))
          return
        }

        const serialized = await updatePreferencesDocument((document) => mergeProfileEdits(state, baseline, document))
        savedForm.current = state
        clearPending()
        setPersonalProfile(parsePreferences(serialized).form)
        if (mounted.current && state === formStateRef.current) setSaveStatus('saved')
      })
      .catch((error) => {
        console.error('Failed to save profile preferences:', error)
        if (mounted.current) setSaveStatus('failed')
      })
  }, [setPending, setPersonalProfile])

  useEffect(() => {
    let cancelled = false
    void writes
      .then(() => window.electronAPI.readPreferences())
      .then((result) => {
        if (cancelled) return
        const parsed = readPreferencesDocument(result.content)
        if (!parsed) throw new Error('Invalid preferences document')
        savedForm.current = parsed.form
        formStateRef.current = { ...parsed.form, ...store.get(pendingAtom) }
        setFormState(formStateRef.current)
        setPersonalProfile(parsed.form)
        setLoadStatus('ready')
      })
      .catch((error) => {
        if (cancelled) return
        console.error('Failed to load stored user preferences:', error)
        setLoadStatus('error')
      })
    return () => {
      cancelled = true
    }
  }, [loadAttempt, setPersonalProfile, store])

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

  const update = (patch: Partial<PreferencesFormState>) => {
    const next = { ...formStateRef.current, ...patch }
    setPending((current) => ({ ...current, ...patch }))
    formStateRef.current = next
    setSaveStatus('pending')
    setFormState(next)
  }

  return (
    <div className="h-full flex flex-col">
      <PanelHeader actions={<HeaderMenu route={routes.view.settings('preferences')} helpFeature="preferences" />} />
      {loadStatus === 'loading' ? (
        <div className="flex flex-1 items-center justify-center" role="status">
          <Spinner className="text-title text-text-secondary" />
          <span className="sr-only">{t('common.loading')}</span>
        </div>
      ) : loadStatus === 'error' ? (
        <Stack align="center" className="flex-1 justify-center p-4 text-center">
          <p role="alert" className="text-body text-text-secondary">
            {t('settings.preferences.loadFailed')}
          </p>
          <Button
            variant="outline"
            onClick={() => {
              setLoadStatus('loading')
              setLoadAttempt((attempt) => attempt + 1)
            }}
          >
            {t('common.retry')}
          </Button>
        </Stack>
      ) : (
        <div className="flex-1 min-h-0">
          <ScrollArea className="h-full" viewportClassName="mask-fade-y">
            <div className="settings-page-body profile-page">
              <SettingsHeading page="preferences" />
              <ProfileCover
                profile={showNotes ? formState : { ...formState, ...draft }}
                editing={draft !== null && !showNotes}
                start={() => {
                  setShowNotes(false)
                  setDraft((current) => current ?? {})
                }}
                change={(patch) => setDraft((current) => current && { ...current, ...patch })}
                finish={(save) => {
                  if (save && draft) {
                    update(Object.fromEntries(Object.entries(draft).map(([key, value]) => [key, value.trim()])))
                    saveEdits()
                  }
                  setDraft(null)
                }}
              />
              {saveStatus === 'failed' && (
                <div className="flex flex-wrap items-center gap-3 py-3">
                  <p role="alert" className="text-body text-destructive-text">
                    {t('settings.preferences.saveFailed')}
                  </p>
                  <Button variant="outline" onClick={saveEdits}>
                    {t('common.retry')}
                  </Button>
                </div>
              )}
              <ProfileActivityHeatmap zone={personalProfileZone} />
              {(!draft || showNotes) && (
                <div className="papercol">
                  <ProfileNotes
                    profile={formState}
                    update={(notes) => update({ notes })}
                    status={
                      <span role="status">
                        {saveStatus === 'pending' && t('common.saving')}
                        {saveStatus === 'saved' && t('settings.profile.saved')}
                      </span>
                    }
                  />
                </div>
              )}
            </div>
          </ScrollArea>
        </div>
      )}
    </div>
  )
}
