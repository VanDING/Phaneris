/**
 * Header - App header with branding and controls
 */

import { Sun, Moon, X } from '@phaneris/ui/icons'
import { useTranslation } from 'react-i18next'
import { PRODUCT_NAME, REPOSITORY_URL } from '../../../../packages/shared/src/identity.generated'
import phanerisMark from '../../../electron/resources/icon.svg'

interface HeaderProps {
  hasSession: boolean
  sessionTitle?: string
  isDark: boolean
  onToggleTheme: () => void
  onClear: () => void
}

export function Header({ hasSession, sessionTitle, isDark, onToggleTheme, onClear }: HeaderProps) {
  const { t } = useTranslation()
  return (
    <header className="shrink-0 grid grid-cols-[minmax(6.5rem,1fr)_minmax(0,3fr)_minmax(6.5rem,1fr)] items-center px-4 py-3">
      {/* Logo - links to main site */}
      <a
        href={REPOSITORY_URL}
        className="justify-self-start hover:opacity-80 transition-opacity"
        title={PRODUCT_NAME}
      >
        <img src={phanerisMark} className="size-6" alt={PRODUCT_NAME} />
      </a>

      {/* Session title - centered */}
      <div className="flex min-w-0 justify-center">
        {sessionTitle && (
          <span className="text-body font-semibold text-foreground truncate max-w-md" title={sessionTitle}>
            {sessionTitle}
          </span>
        )}
      </div>

      <div className="flex items-center justify-self-end gap-2">
        {/* Clear button (when session is loaded) */}
        {hasSession && (
          <button
            onClick={onClear}
            className="craft-icon-button inline-flex items-center justify-center p-1.5 bg-background shadow-minimal text-muted-foreground hover:text-foreground transition-colors"
            aria-label={t('viewer.clearSession')}
            title={t('viewer.clearSession')}
          >
            <X className="w-4 h-4" />
          </button>
        )}

        {/* Theme toggle */}
        <button
          onClick={onToggleTheme}
          className="craft-icon-button inline-flex items-center justify-center p-1.5 bg-background shadow-minimal text-muted-foreground hover:text-foreground transition-colors"
          aria-label={t(isDark ? 'viewer.switchToLight' : 'viewer.switchToDark')}
          title={t(isDark ? 'viewer.switchToLight' : 'viewer.switchToDark')}
        >
          {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>
      </div>
    </header>
  )
}
