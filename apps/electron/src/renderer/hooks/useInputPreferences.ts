import { useEffect, useState } from 'react'
import type { InputPreferences } from '@phaneris/shared/protocol'

export function useInputPreferences() {
  const [preferences, setPreferences] = useState<InputPreferences>({
    autoCapitalisation: true,
    sendMessageKey: 'enter',
    spellCheck: false,
  })

  useEffect(() => {
    const api = window.electronAPI
    if (!api) return
    let useInitial = true
    const unsubscribe = api.onInputPreferencesChange?.(current => {
      useInitial = false
      setPreferences(current)
    })
    void Promise.all([api.getAutoCapitalisation(), api.getSendMessageKey(), api.getSpellCheck()])
      .then(([autoCapitalisation, sendMessageKey, spellCheck]) => {
        if (useInitial) setPreferences({ autoCapitalisation, sendMessageKey: sendMessageKey ?? 'enter', spellCheck })
      })
      .catch(error => console.error('Failed to load input preferences:', error))
    return () => {
      useInitial = false
      unsubscribe?.()
    }
  }, [])

  return [preferences, setPreferences] as const
}
