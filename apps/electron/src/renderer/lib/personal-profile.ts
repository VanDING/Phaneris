export interface PreferencesFormState {
  name: string
  bio: string
  avatarDataUrl: string
  timezone: string
  city: string
  region: string
  country: string
  notes: string
}

export const emptyFormState: PreferencesFormState = {
  name: '',
  bio: '',
  avatarDataUrl: '',
  timezone: '',
  city: '',
  region: '',
  country: '',
  notes: '',
}

export function readPreferencesDocument(json: string): {
  form: PreferencesFormState
  document: Record<string, unknown>
} | null {
  try {
    const parsed = JSON.parse(json)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null
    const prefs = parsed as Record<string, unknown>
    const location = prefs.location && typeof prefs.location === 'object' && !Array.isArray(prefs.location)
      ? prefs.location as Record<string, unknown>
      : {}

    return {
      form: {
        name: typeof prefs.name === 'string' ? prefs.name : '',
        bio: typeof prefs.bio === 'string' ? prefs.bio : '',
        avatarDataUrl: prefs.avatar && typeof prefs.avatar === 'object' && !Array.isArray(prefs.avatar)
          && (prefs.avatar as Record<string, unknown>).kind === 'image'
          && typeof (prefs.avatar as Record<string, unknown>).dataUrl === 'string'
          ? (prefs.avatar as Record<string, unknown>).dataUrl as string
          : '',
        timezone: typeof prefs.timezone === 'string' ? prefs.timezone : '',
        city: typeof location.city === 'string' ? location.city : '',
        region: typeof location.region === 'string' ? location.region : '',
        country: typeof location.country === 'string' ? location.country : '',
        notes: typeof prefs.notes === 'string' ? prefs.notes : '',
      },
      document: prefs,
    }
  } catch {
    return null
  }
}

export function parsePreferences(json: string) {
  return readPreferencesDocument(json) ?? { form: emptyFormState, document: {} }
}

export function getInitials(name: string): string {
  const trimmed = name.trim()
  if (!trimmed) return 'CA'
  const parts = trimmed.split(/\s+/)
  if (parts.length === 1) return [...trimmed].slice(0, 2).join('').toUpperCase()
  return `${[...parts[0]][0] ?? ''}${[...parts.at(-1)!][0] ?? ''}`.toUpperCase()
}

export function mergeProfileEdits(state: PreferencesFormState, baseline: PreferencesFormState, existing: Record<string, unknown>) {
  const prefs = { ...existing }
  for (const field of ['name', 'bio', 'timezone', 'notes'] as const) {
    if (state[field] === baseline[field]) continue
    if (state[field]) prefs[field] = state[field]
    else delete prefs[field]
  }
  if (state.avatarDataUrl !== baseline.avatarDataUrl) {
    if (state.avatarDataUrl) prefs.avatar = { kind: 'image', dataUrl: state.avatarDataUrl }
    else delete prefs.avatar
  }
  if (state.city !== baseline.city || state.region !== baseline.region || state.country !== baseline.country) {
    const location = existing.location && typeof existing.location === 'object' && !Array.isArray(existing.location)
      ? { ...existing.location }
      : {} as Record<string, unknown>
    for (const field of ['city', 'region', 'country'] as const) {
      if (state[field] === baseline[field]) continue
      if (state[field]) location[field] = state[field]
      else delete location[field]
    }
    if (Object.keys(location).length) prefs.location = location
    else delete prefs.location
  }
  return prefs
}
