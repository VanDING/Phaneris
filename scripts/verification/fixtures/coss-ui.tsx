import { ApplicationControls } from './coss-application-controls'
import { Inbox } from '@phaneris/ui/icons'

import { createRoot } from 'react-dom/client'
import { useRef, useState } from 'react'
import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import { Button } from '../../../packages/ui/src/components/ui/Button'
import { AcceptPlanDropdown } from '../../../packages/ui/src/components/chat/AcceptPlanDropdown'
import { CompactAcceptPlanDrawer } from '../../../packages/ui/src/components/chat/CompactAcceptPlanDrawer'
import { Toaster, toast } from '@phaneris/ui/ui/toast'
import { Dialog, DialogTrigger, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'
import { Drawer, DrawerTrigger, DrawerContent, DrawerTitle, DrawerDescription, DrawerClose } from '@/components/ui/drawer'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuSub, DropdownMenuSubTrigger, DropdownMenuSubContent } from '@/components/ui/dropdown-menu'
import { ContextMenu, ContextMenuTrigger, ContextMenuContent, ContextMenuItem } from '@/components/ui/context-menu'
import { Select, SelectValue, SelectTrigger, SelectItem, SelectContent } from '@/components/ui/select'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Command, CommandInput, CommandItem, CommandList } from '@/components/ui/command'
import { SegmentedTabs } from '@/components/ui/segmented-tabs'
import { SettingsInput } from '@/components/settings/SettingsInput'
import { DateField } from '@/components/ui/date-field'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { ModalProvider } from '@/context/ModalContext'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '../../../packages/ui/src/components/tooltip'

void i18next.use(initReactI18next).init({ lng: 'en', resources: { en: { translation: { 'common.close': 'Close' } } } })
const longLabel = 'WorkspaceConnection'.repeat(8)
const options = [{ value: 'ask', label: 'Ask each time' }, { value: 'read', label: 'Read only' }, { value: 'long', label: longLabel }]
const tabs = [
  { id: 'all', label: <><Inbox className="inline size-4" /> All</> },
  { id: 'done', label: <><Inbox className="inline size-4" /> Done</> },
]

function Fixture() {
  const [permission, setPermission] = useState('ask')
  const [popover, setPopover] = useState(false)
  const [tab, setTab] = useState('all')
  const [query, setQuery] = useState('')
  const [message, setMessage] = useState('')
  const [name, setName] = useState('')
  const [date, setDate] = useState('')
  const [confirm, setConfirm] = useState(false)
  const viewport = useRef<HTMLDivElement>(null)
  const commands = ['Open workspace', 'Open notes'].filter(item => item.toLowerCase().includes(query.toLowerCase()))
  return (
    <main className="space-y-4 p-6">
      <Dialog>
        <DialogTrigger asChild><Button>Open dialog</Button></DialogTrigger>
        <DialogContent>
          <DialogTitle>Workspace</DialogTitle>
          <DialogDescription>Change permissions</DialogDescription>
          <Select items={options} value={permission} onValueChange={setPermission}>
            <SelectTrigger aria-label="Permissions"><SelectValue /></SelectTrigger>
            <SelectContent>{options.map(item => <SelectItem key={item.value} value={item.value}>{item.label}</SelectItem>)}</SelectContent>
          </Select>
        </DialogContent>
      </Dialog>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button>Actions</Button></DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem onSelect={event => { event.preventDefault(); setMessage('Kept open') }}>Keep open</DropdownMenuItem>
          <DropdownMenuItem>{longLabel}</DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>More</DropdownMenuSubTrigger>
            <DropdownMenuSubContent><DropdownMenuItem onSelect={() => setMessage('Submenu selected')}>Select nested</DropdownMenuItem></DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
      <ContextMenu>
        <ContextMenuTrigger asChild><button type="button" className="craft-control">Right-click target</button></ContextMenuTrigger>
        <ContextMenuContent><ContextMenuItem onClick={() => setMessage('Context selected')}>Select context</ContextMenuItem></ContextMenuContent>
      </ContextMenu>
      <Popover open={popover} onOpenChange={setPopover}>
        <PopoverAnchor asChild><button type="button" className="craft-control" onClick={() => setPopover(true)}>Anchor</button></PopoverAnchor>
        <PopoverContent initialFocus={false}><p>Anchored content</p></PopoverContent>
      </Popover>
      <Drawer>
        <DrawerTrigger asChild><Button>Open drawer</Button></DrawerTrigger>
        <DrawerContent>
          <DrawerTitle>Task detail</DrawerTitle><DrawerDescription>Review task</DrawerDescription>
          <DrawerClose asChild><Button>Finish review</Button></DrawerClose>
        </DrawerContent>
      </Drawer>
      <SegmentedTabs items={tabs} value={tab} onChange={setTab} ariaLabel="Status" />
      <ScrollArea viewportRef={viewport} className="h-[80px]" viewportClassName="w-full">
        <div className="h-[220px]">Scrollable content</div>
      </ScrollArea>
      <ScrollArea data-testid="vertical-scroll" className="h-20">
        <div data-testid="local-horizontal-scroll" className="overflow-x-auto">
          <div className="min-w-[560px]">Wide calendar</div>
        </div>
      </ScrollArea>
      <ScrollArea data-testid="explicit-wide-scroll" className="h-12">
        <div className="w-[560px]">Wide strip</div>
      </ScrollArea>
      <Command value={query} onValueChange={setQuery} items={commands}>
        <CommandInput aria-label="Search commands" />
        <CommandList>{commands.map(item => <CommandItem key={item} value={item} onClick={() => setMessage(item)}>{item}</CommandItem>)}</CommandList>
      </Command>
      <Button onClick={() => toast.success('Workspace saved', { action: { label: 'Undo', onClick: () => setMessage('Undone') } })}>Notify</Button>
      <SettingsInput label="Workspace name" description="Visible in the sidebar" value={name} onChange={setName} error={!name ? 'Enter a name' : undefined} />
      <DateField value={date} onChange={setDate} ariaLabel="Due date" />
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger render={<Button>Help</Button>} />
          <TooltipContent>Workspace help</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <Button onClick={() => setConfirm(true)}>Request confirmation</Button>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title="Confirm reset" confirmLabel="Reset" cancelLabel="Cancel" onConfirm={() => setConfirm(false)} />
      <AcceptPlanDropdown acceptLabel="Accept desktop plan" acceptOptionLabel="Run desktop plan"
        onAccept={() => setMessage('Desktop plan accepted')} onAcceptWithCompact={() => setMessage('Desktop plan compacted')} />
      <CompactAcceptPlanDrawer acceptLabel="Accept compact plan" acceptOptionLabel="Run compact plan"
        onAccept={() => setMessage('Compact plan accepted')} onAcceptWithCompact={() => setMessage('Compact plan compacted')} />
      <output>{message}</output>
      <Toaster />
    </main>
  )
}
createRoot(document.getElementById('root')!).render(<ModalProvider>{location.search === '?controls' ? <ApplicationControls /> : <Fixture />}</ModalProvider>)
