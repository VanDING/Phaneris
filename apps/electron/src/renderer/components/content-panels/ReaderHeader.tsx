import { createContext, useContext, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Maximize2, Minimize2, X } from '@phaneris/ui/icons'
import { SessionHeaderIconButton } from '@/components/app-shell/SessionHeaderIconButton'

export const ReaderNavigation = createContext<{
  onBack?: () => void
  onClose: () => void
  expanded: boolean
  onToggleExpand?: () => void
} | null>(null)

export function ReaderHeader({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  const { t } = useTranslation()
  const navigation = useContext(ReaderNavigation)
  return <header className="flex shrink-0 items-center gap-1 border-b border-border/60 bg-background px-2 py-1.5">
    {navigation?.onBack && <SessionHeaderIconButton tooltip={t('fileReader.backToFile')} onClick={navigation.onBack}><ArrowLeft /></SessionHeaderIconButton>}
    <div className="min-w-0 flex-1 px-1">
      <h2 className="truncate text-body font-semibold" title={title}>{title}</h2>
      {subtitle && <p className="truncate text-meta text-text-secondary" title={subtitle}>{subtitle}</p>}
    </div>
    {children}
    {navigation?.onToggleExpand && <SessionHeaderIconButton tooltip={t(navigation.expanded ? 'contentPanel.restore' : 'contentPanel.expand')}
      onClick={navigation.onToggleExpand}>{navigation.expanded ? <Minimize2 /> : <Maximize2 />}</SessionHeaderIconButton>}
    {navigation && <SessionHeaderIconButton tooltip={t('common.close')} onClick={navigation.onClose}><X /></SessionHeaderIconButton>}
  </header>
}
