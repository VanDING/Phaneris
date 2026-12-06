import { MessageSquare, Send, Terminal, Webhook } from '@phaneris/ui/icons'
import { cn } from '@/lib/utils'

export function ActionTypeIcon({ type, className }: { type: 'prompt' | 'webhook' | 'message' | 'script'; className?: string }) {
  const Icon = { webhook: Webhook, message: Send, script: Terminal, prompt: MessageSquare }[type]
  return <Icon className={cn('text-text-secondary', className)} />
}
