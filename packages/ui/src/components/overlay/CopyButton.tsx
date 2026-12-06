/**
 * CopyButton - Reusable copy-to-clipboard button with feedback
 *
 * Shows "Copy" initially, then "Copied!" with checkmark for 2 seconds after copying.
 * Used in overlay headers for copying content.
 */

import * as React from 'react'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Copy, Check } from '@phaneris/ui/icons'
import { cn } from '../../lib/utils'

export interface CopyButtonProps {
  /** Content to copy to clipboard */
  content: string
  /** @deprecated Retained for source compatibility; use title for the tooltip. */
  label?: string
  /** Optional tooltip for the button */
  title?: string
  /** Optional className override */
  className?: string
}

export function CopyButton({ content, title, className }: CopyButtonProps) {
  const { t } = useTranslation()
  const resolvedTitle = title ?? t('common.copy')
  const [copied, setCopied] = useState(false)
  const resetTimer = React.useRef<number | null>(null)

  React.useEffect(() => () => {
    clearTimeout(resetTimer.current ?? undefined)
  }, [])

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(content)
      clearTimeout(resetTimer.current ?? undefined)
      setCopied(true)
      resetTimer.current = window.setTimeout(() => setCopied(false), 2500)
    } catch (err) {
      console.error('Failed to copy:', err)
    }
  }, [content])

  return (
    <button
      onClick={handleCopy}
      className={cn(
        'flex items-center justify-center w-7 h-7 rounded-shape-md transition-colors shrink-0 select-none',
        copied
          ? 'text-success'
          : 'text-muted-foreground hover:text-foreground hover:bg-foreground/5',
        'focus:outline-none focus-visible:ring-1 focus-visible:ring-ring',
        className
      )}
      title={copied ? t('common.copied') : resolvedTitle}
    >
      {copied ? <Check className="w-3.5 h-3.5 animate-check-decay" /> : <Copy className="w-3.5 h-3.5" />}
    </button>
  )
}
