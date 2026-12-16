import { useRegisterModal } from '@/context/ModalContext'
import { Dialog as Modal, DialogContent as ModalContent } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import type { ComponentProps, ReactNode } from 'react'

export { DialogHeader, DialogFooter, DialogTitle, DialogDescription } from '@/components/ui/dialog'

export function Dialog({
  open,
  onOpenChange,
  children,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  children: ReactNode
}) {
  useRegisterModal(open, () => onOpenChange(false))
  return (
    <Modal open={open} onOpenChange={onOpenChange}>
      {children}
    </Modal>
  )
}

/** Keep setup actions reachable in short windows, including the channel QR flows. */
export function DialogContent({ className, ...props }: ComponentProps<typeof ModalContent>) {
  return <ModalContent {...props} className={cn('max-h-[90dvh] overflow-y-auto', className)} />
}
