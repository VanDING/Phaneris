import { useRef, type ReactNode } from 'react'
import { Dialog } from '@base-ui/react/dialog'
import { useTranslation } from 'react-i18next'
import { ArrowLeft } from 'lucide-react'
import { PortalStackProvider, usePortalLayer } from '../../context/PortalStackContext'
import { Button } from '../ui/Button'

export function FileReadingSurface({ nested, onBack, top, title, children }: {
  nested?: boolean
  onBack(): void
  top?: string
  title?: string
  children: ReactNode
}) {
  const { t } = useTranslation()
  const back = useRef<HTMLButtonElement>(null)
  const layer = usePortalLayer('modal')
  return <Dialog.Root open onOpenChange={(next, event) => {
    if (next) return
    if (event.reason === 'escape-key') onBack()
    else event.cancel()
  }}>
    <Dialog.Portal>
      <PortalStackProvider layer={String(layer)}>
        <Dialog.Popup data-testid="file-reader" initialFocus={back} finalFocus={false}
          className="fixed inset-x-0 bottom-0 flex min-h-0 flex-col bg-background text-foreground outline-none"
          style={{ top: top ?? 0, zIndex: layer }}>
          <header className="flex shrink-0 items-center gap-3 border-b border-border bg-muted/40 px-3 py-2">
            <Button ref={back} size="sm" variant="ghost" onClick={onBack}>
              <ArrowLeft className="size-4" />{t(nested ? 'fileReader.backToFile' : 'fileReader.back')}
            </Button>
            <Dialog.Title className="min-w-0 truncate text-body font-semibold" title={title}>{title ?? t('fileReader.title')}</Dialog.Title>
          </header>
          {children}
        </Dialog.Popup>
      </PortalStackProvider>
    </Dialog.Portal>
  </Dialog.Root>
}
