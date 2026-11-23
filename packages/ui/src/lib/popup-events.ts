
import type { MouseEvent } from 'react'

/** A menu action can cancel dismissal without cancelling the underlying browser click. */
export function menuItemClick<E extends MouseEvent & { preventBaseUIHandler?: () => void }>(
  onClick?: (event: E) => void,
  onSelect?: (event: Event) => void,
) {
  return (event: E) => {
    onClick?.(event)
    if (event.defaultPrevented) {
      event.preventBaseUIHandler?.()
      return
    }
    if (!onSelect) return
    const selection = new Event('select', { cancelable: true })
    onSelect(selection)
    if (selection.defaultPrevented) event.preventBaseUIHandler?.()
  }
}

export function popupFocus(handler: (event: Event) => void) {
  return () => {
    const event = new Event('focus', { cancelable: true })
    handler(event)
    return event.defaultPrevented ? false : undefined
  }
}
