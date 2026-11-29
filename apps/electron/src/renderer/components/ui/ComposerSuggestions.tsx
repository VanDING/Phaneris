import * as React from 'react'
import { Popover } from '@base-ui/react/popover'
import { Button } from '@base-ui/react/button'
import { usePortalLayer } from '@phaneris/ui/context'
import { isImeSubmitBlocked } from '../app-shell/input/input-event-guards'
import type { RichTextInputHandle } from './rich-text-input'
import { cn } from '@/lib/utils'

export interface ComposerSuggestion {
  key: string
  content: React.ReactNode
  select: () => void
  group?: string
  className?: string
}

export type SuggestionEditorRef = React.RefObject<RichTextInputHandle | null>

interface ComposerSuggestionsProps {
  editorRef: SuggestionEditorRef
  options: ComposerSuggestion[]
  query: string
  position: { x: number; y: number }
  label: string
  header?: React.ReactNode
  footer?: React.ReactNode
  empty?: React.ReactNode
  className?: string
  style?: React.CSSProperties
  onClose: () => void
}

/** COSS Composer popup: the editing host retains its DOM selection and owns the active descendant. */
export function ComposerSuggestions({ editorRef, options, query, position, label, header, footer, empty, className, style, onClose }: ComposerSuggestionsProps) {
  const id = React.useId()
  const [cursor, setCursor] = React.useState({ query, key: options[0]?.key })
  const index = cursor.query === query ? Math.max(0, options.findIndex(item => item.key === cursor.key)) : 0
  const activeId = options[index] ? `${id}-${index}` : undefined
  const layer = usePortalLayer('dropdown')
  const anchor = React.useMemo(() => ({
    getBoundingClientRect: () => new DOMRect(position.x, position.y, 0, 0),
    contextElement: editorRef.current?.element ?? undefined,
  }), [editorRef, position.x, position.y])

  const navigate = React.useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
    if (event.key === 'Escape') {
      onClose()
    } else if (!options.length) {
      return
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      const delta = event.key === 'ArrowDown' ? 1 : -1
      setCursor({ query, key: options[(index + delta + options.length) % options.length]!.key })
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      options[index]!.select()
      onClose()
    } else {
      return
    }
    event.preventDefault()
    event.stopPropagation()
  })

  React.useLayoutEffect(() => {
    const editor = editorRef.current?.element
    if (!editor) return
    const previousRole = editor.getAttribute('role')
    editor.setAttribute('role', 'combobox')
    editor.setAttribute('aria-expanded', 'true')
    editor.setAttribute('aria-autocomplete', 'list')
    editor.setAttribute('aria-controls', id)
    let compositionEnd = 0
    let composing = false
    const start = () => { composing = true }
    const end = () => { composing = false; compositionEnd = performance.now() }
    const keydown = (event: KeyboardEvent) => {
      if (!composing && !isImeSubmitBlocked(event, compositionEnd)) navigate(event)
    }
    editor.addEventListener('compositionstart', start)
    editor.addEventListener('compositionend', end)
    editor.addEventListener('keydown', keydown)
    return () => {
      editor.removeEventListener('compositionstart', start)
      editor.removeEventListener('compositionend', end)
      editor.removeEventListener('keydown', keydown)
      if (previousRole) editor.setAttribute('role', previousRole)
      else editor.removeAttribute('role')
      for (const attr of ['aria-expanded', 'aria-autocomplete', 'aria-controls', 'aria-activedescendant']) editor.removeAttribute(attr)
    }
  }, [editorRef, id])

  React.useLayoutEffect(() => {
    const editor = editorRef.current?.element
    if (activeId) {
      editor?.setAttribute('aria-activedescendant', activeId)
      editor?.ownerDocument.getElementById(activeId)?.scrollIntoView({ block: 'nearest' })
    } else {
      editor?.removeAttribute('aria-activedescendant')
    }
  }, [editorRef, activeId])

  return <Popover.Root open modal={false} onOpenChange={(open, details) => {
    const editor = editorRef.current?.element
    if (details.event.target instanceof Node && editor?.contains(details.event.target)) return
    if (!open) onClose()
  }}>
    <Popover.Portal>
      <Popover.Positioner anchor={anchor} side="top" align="start" alignOffset={-10} sideOffset={8} collisionPadding={8} style={{ zIndex: layer }}>
        <Popover.Popup data-inline-menu role="presentation" initialFocus={false} finalFocus={false}
          className={cn('overflow-hidden rounded-shape-lg bg-background text-foreground shadow-modal-small', className)} style={style}>
          {header}
          <div id={id} role="listbox" aria-label={label} className="max-h-[min(260px,var(--available-height))] overflow-y-auto py-1">
            {!options.length && empty}
            {options.map((option, i) => (
              <React.Fragment key={option.key}>
                {option.group && option.group !== options[i - 1]?.group && (
                  <div role="presentation" className="border-b border-foreground/5 px-3 py-1.5 text-label font-medium text-muted-foreground">{option.group}</div>
                )}
                <Button id={`${id}-${i}`} role="option" tabIndex={-1} aria-selected={index === i}
                  data-selected={index === i} onMouseDown={event => event.preventDefault()}
                  onMouseMove={() => { if (index !== i) setCursor({ query, key: option.key }) }}
                  onClick={() => { option.select(); onClose() }}
                  className={cn('mx-1 flex w-[calc(100%-0.5rem)] cursor-pointer select-none items-center gap-2.5 rounded-shape-md px-2 py-1.5 text-left text-body',
                    index === i && 'bg-foreground/5', option.className)}>
                  {option.content}
                </Button>
              </React.Fragment>
            ))}
          </div>
          {footer}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>
}
