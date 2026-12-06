import type { MouseEvent, ReactNode } from 'react'
import { Toast } from '@base-ui/react/toast'
import { CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert, X, type LucideIcon } from '@phaneris/ui/icons'
import { useTranslation } from 'react-i18next'

interface ToastOptions {
  id?: string | number
  description?: ReactNode
  duration?: number
  onDismiss?: () => void
  action?: { label: ReactNode; onClick: (event: MouseEvent<HTMLButtonElement>) => void }
  position?: 'top-left' | 'top-center' | 'top-right' | 'bottom-left' | 'bottom-center' | 'bottom-right'
}

type ToastPosition = NonNullable<ToastOptions['position']>
type ToastData = { position: ToastPosition }
const manager = Toast.createToastManager()
const positions: ToastPosition[] = ['top-left', 'top-center', 'top-right', 'bottom-left', 'bottom-center', 'bottom-right']
const statusIcons: Partial<Record<string, LucideIcon>> = {
  error: CircleAlert,
  info: Info,
  loading: LoaderCircle,
  success: CircleCheck,
  warning: TriangleAlert,
}

function notify(title: ReactNode, options: ToastOptions = {}, type?: string) {
  const { id, description, duration, action, onDismiss, position = 'top-right' } = options
  return manager.add<ToastData>({
    id: id === undefined ? undefined : String(id),
    title,
    description,
    type,
    timeout: duration === Infinity || type === 'loading' && duration === undefined ? 0 : duration,
    onClose: onDismiss,
    priority: type === 'error' ? 'high' : 'low',
    actionProps: action ? {
      children: action.label,
      onClick: action.onClick,
    } : undefined,
    data: { position },
  })
}

export const toast = Object.assign((title: ReactNode, options?: ToastOptions) => notify(title, options), {
  success: (title: ReactNode, options?: ToastOptions) => notify(title, options, 'success'),
  info: (title: ReactNode, options?: ToastOptions) => notify(title, options, 'info'),
  warning: (title: ReactNode, options?: ToastOptions) => notify(title, options, 'warning'),
  error: (title: ReactNode, options?: ToastOptions) => notify(title, options, 'error'),
  loading: (title: ReactNode, options?: ToastOptions) => notify(title, options, 'loading'),
  dismiss: (id?: string | number) => manager.close(id === undefined ? undefined : String(id)),
})

function ToastMessages() {
  const { toasts, close } = Toast.useToastManager<ToastData>()
  const { t } = useTranslation()
  return (
    <Toast.Portal>
      <Toast.Viewport className="craft-toast-viewport">
        {positions.map(position => (
          <div key={position} className="craft-toast-stack" data-position={position}>
            {toasts.filter(item => item.data?.position === position).map(item => {
              const StatusIcon = item.type ? statusIcons[item.type] : undefined
              return (
                <Toast.Root
                  key={item.id}
                  toast={item}
                  swipeDirection="right"
                  data-slot="toast"
                  data-type={item.type}
                  className="craft-toast transition-[opacity,translate] data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 data-[ending-style]:translate-x-2 motion-reduce:transition-none"
                >
                  {StatusIcon && <StatusIcon aria-hidden="true" className="craft-toast-icon mt-1 size-4 shrink-0" />}
                  <Toast.Content className="min-w-0 flex-1 py-0.5">
                    <Toast.Title className="break-words text-body font-medium" />
                    {item.description && <Toast.Description className="mt-0.5 break-words text-label text-text-secondary" />}
                    {item.actionProps && <Toast.Action className="craft-control mt-1 rounded-shape-sm px-2 text-label font-medium hover:bg-foreground/5" onClick={event => {
                      item.actionProps?.onClick?.(event)
                      if (!event.defaultPrevented) close(item.id)
                    }}>{item.actionProps.children}</Toast.Action>}
                  </Toast.Content>
                  <Toast.Close className="craft-icon-button size-control-xs shrink-0 text-text-secondary hover:bg-foreground/5" aria-label={t('common.close')}>
                    <X className="size-3.5" />
                  </Toast.Close>
                </Toast.Root>
              )
            })}
          </div>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  )
}

export function Toaster() {
  return <Toast.Provider toastManager={manager}><ToastMessages /></Toast.Provider>
}
