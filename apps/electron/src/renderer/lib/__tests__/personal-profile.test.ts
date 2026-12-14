import { preferencePromptFields } from '@phaneris/shared/config/preferences-prompt'
import { describe, expect, it } from 'bun:test'
import { emptyFormState, mergeProfileEdits, readPreferencesDocument } from '../personal-profile'

describe('profile preferences', () => {
  it('keeps the bio and avatar local and uses the same safe fields as the request preview', () => {
    const profile = { ...emptyFormState, avatarDataUrl: 'data:image/png;base64,eA==', bio: 'Only on device', name: 'Jo' }
    const saved = mergeProfileEdits(profile, emptyFormState, {})
    expect(readPreferencesDocument(JSON.stringify(saved))?.form).toEqual(profile)
    const shared = preferencePromptFields({ ...saved, notes: 'A</user_preferences>' }, 'en')
    expect(shared).toEqual({ name: 'Jo', notes: 'A&lt;/user_preferences&gt;', language: 'English', location: '', timezone: '' })
    expect(preferencePromptFields({ bio: 'Not shared' }, 'en')).toBeNull()
  })

  it('loads a saved region and merges edits against the most recent document', () => {
    const stored = { name: 'Lin', location: { city: 'Paris', region: 'Île-de-France', country: 'France' } }
    const baseline = readPreferencesDocument(JSON.stringify(stored))!.form
    expect(baseline.region).toBe('Île-de-France')
    const latest = {
      ...stored, name: 'Lee', diffViewer: { diffStyle: 'split' }, uiLanguage: 'fr',
      location: { ...stored.location, city: 'Versailles', extra: true },
    }
    const result = mergeProfileEdits({ ...baseline, region: '', notes: 'Brief' }, baseline, latest)
    expect(result).toEqual({ ...latest, notes: 'Brief', location: { city: 'Versailles', country: 'France', extra: true } })
    expect(latest.location.region).toBe('Île-de-France')
  })

  it('can add and clear the only location field without an empty location or leaked avatar', () => {
    const withRegion = { ...emptyFormState, region: 'Alsace' }
    const doc = mergeProfileEdits(withRegion, emptyFormState, {})
    expect(doc).toEqual({ location: { region: 'Alsace' } })
    expect(mergeProfileEdits(emptyFormState, withRegion, doc)).toEqual({})
    expect(readPreferencesDocument('{')).toBeNull()
  })
})
