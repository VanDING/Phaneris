import * as React from 'react'
import { Autocomplete } from '@base-ui/react/autocomplete'
import { cn } from '@/lib/utils'

/** COSS Command uses inline Autocomplete. Feature adapters supply their filtered items. */
function Command({ className, children, ...props }: {
  value: string
  onValueChange: (value: string) => void
  items: readonly string[]
  className?: string
  children: React.ReactNode
}) {
  return (
    <Autocomplete.Root inline open autoHighlight="always" keepHighlight filter={null} {...props}>
      <div data-slot="command" className={className}>{children}</div>
    </Autocomplete.Root>
  )
}

function CommandInput(props: React.ComponentProps<typeof Autocomplete.Input>) {
  return <Autocomplete.Input data-slot="command-input" {...props} />
}

function CommandList(props: React.ComponentProps<typeof Autocomplete.List>) {
  return <Autocomplete.List data-slot="command-list" {...props} />
}

function CommandItem({ className, ...props }: Omit<React.ComponentProps<typeof Autocomplete.Item>, 'className'> & { className?: string }) {
  return <Autocomplete.Item data-slot="command-item" className={cn('craft-menu-item outline-none', className)} {...props} />
}

function CommandEmpty(props: React.ComponentProps<'div'>) {
  return <div role="status" data-slot="command-empty" {...props} />
}

export { Command, CommandInput, CommandList, CommandItem, CommandEmpty }
