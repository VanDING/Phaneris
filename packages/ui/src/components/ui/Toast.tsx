import type { MouseEvent, ReactNode } from 'react'
import { Toast } from '@base-ui/react/toast'
import { X } from 'lucide-react'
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
            {toasts.filter(item => item.data?.position === position).map(item => (
              <Toast.Root
                key={item.id}
                toast={item}
                swipeDirection="right"
                data-slot="toast"
                data-type={item.type}
                className="craft-toast transition-[opacity,translate] data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 data-[ending-style]:translate-x-2 motion-reduce:transition-none"
              >
                <Toast.Content className="min-w-0">
                  <Toast.Title className="truncate text-body font-medium" />
                  {item.description && <Toast.Description className="line-clamp-2 break-words text-meta text-text-secondary" />}
                  {item.actionProps && <Toast.Action className="craft-control mt-2 rounded-sm border px-2 py-1 text-meta" onClick={event => {
                    item.actionProps?.onClick?.(event)
                    if (!event.defaultPrevented) close(item.id)
                  }}>{item.actionProps.children}</Toast.Action>}
                </Toast.Content>
                <Toast.Close className="craft-icon-button absolute end-1.5 top-1.5 p-1 text-text-secondary hover:bg-foreground/5" aria-label={t('common.close')}>
                  <X className="size-3.5" />
                </Toast.Close>
              </Toast.Root>
            ))}
          </div>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  )
}

export function Toaster() {
  return <Toast.Provider toastManager={manager}><ToastMessages /></Toast.Provider>
}
