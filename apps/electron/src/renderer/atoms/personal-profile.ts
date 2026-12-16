import { atom } from 'jotai'
import { emptyFormState, parsePreferences } from '@/lib/personal-profile'
import { initialPreferences } from '@/lib/initial-reads'

/** Shared profile for surfaces that can mount independently of the sidebar. */
export const personalProfileAtom = atom(emptyFormState)

personalProfileAtom.onMount = setProfile => {
  let cancelled = false
  let latestRequest = 0
  const refresh = async () => {
    const request = ++latestRequest
    try {
      const result = await (request === 1 ? initialPreferences() : window.electronAPI.readPreferences())
      if (!cancelled && request === latestRequest) setProfile(parsePreferences(result.content).form)
    } catch (error) {
      if (!cancelled) console.error('Failed to load personal profile:', error)
    }
  }
  void refresh()
  window.addEventListener('focus', refresh)
  return () => {
    cancelled = true
    window.removeEventListener('focus', refresh)
  }
}
