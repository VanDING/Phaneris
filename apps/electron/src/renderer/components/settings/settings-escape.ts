import type { KeyboardEvent } from 'react'

/** Let focused controls handle Escape first, including IME and inline child pickers. */
export function settingsEscape(cancel: (event: KeyboardEvent) => void) {
  return {
    onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.nativeEvent.isComposing) return
      event.stopPropagation()
      event.preventDefault()
      cancel(event)
    },
  }
}
