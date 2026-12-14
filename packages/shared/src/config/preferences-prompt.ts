import type { UserPreferences } from './preferences.ts'
import { LOCALE_REGISTRY, type LanguageCode } from '../i18n/registry.ts'
import { sanitizePromptBody, sanitizePromptLine } from '../prompts/prompt-sanitize.ts'

/** Shared allowlist for the request and the settings preview. Display-only fields never leave the host. */
export function preferencePromptFields(prefs: UserPreferences, langCode: LanguageCode) {
  const { name, timezone, location, notes } = prefs
  if (Object.keys(prefs).length === 0 || (!name && !timezone && !location && !notes && langCode === 'en')) return null

  const line = (value: string) => sanitizePromptLine(value, ['user_preferences'])
  return {
    name: line(name ?? ''),
    timezone: line(timezone ?? ''),
    location: [location?.city, location?.region, location?.country]
      .filter(Boolean)
      .map((value) => line(value!))
      .join(', '),
    language: line(LOCALE_REGISTRY[langCode]?.nativeName ?? 'English'),
    notes: sanitizePromptBody(notes ?? '', ['user_preferences']),
  }
}
