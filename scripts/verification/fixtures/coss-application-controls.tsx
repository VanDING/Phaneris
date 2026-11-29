import { useRef, useState } from 'react'
import { createStore, Provider, useAtomValue } from 'jotai'
import { TooltipProvider } from '@phaneris/ui'
import { AppShellProvider, type AppShellContextType } from '@/context/AppShellContext'
import { ContextWorkbenchTabs } from '@/components/app-shell/ContextWorkbenchTabs'
import { openWorkbenchItemAtom, setPrimarySurfaceRouteAtom, workbenchStateAtom } from '@/atoms/workbench'
import { ApiKeyInput } from '@/components/apisetup/ApiKeyInput'
import { SourceSelectorPopover } from '@/components/ui/SourceSelectorPopover'
import { CompactSourceSelector } from '@/components/ui/CompactSourceSelector'
import { TurnCardActionsMenu } from '../../../packages/ui/src/components/chat/TurnCardActionsMenu'
import { SettingsMenuSelect } from '@/components/settings/SettingsMenuSelect'
import { SearchableModelInput } from '@/components/settings/SearchableModelInput'
import { SettingsSegmentedControl } from '@/components/settings/SettingsSegmentedControl'
import { SettingsDisclosure } from '@/components/settings/SettingsDisclosure'
import { QuestionPanel } from '@/components/app-shell/input/structured/QuestionPanel'
import { TaskEditor } from '@/components/app-shell/kanban/TaskEditor'
import { sourcesAtom } from '@/atoms/sources'
import { skillsAtom } from '@/atoms/skills'
import { TaskPlanPanel, EMPTY_TASK_PLAN } from '@/components/app-shell/kanban/TaskPlanPanel'
import { SubtaskProgress } from '@/components/app-shell/kanban/SubtaskProgress'
import { InlineMentionMenu } from '@/components/ui/mention-menu'
import { InlineSlashCommand, DEFAULT_SLASH_COMMANDS } from '@/components/ui/slash-command-menu'
import { InlineLabelMenu } from '@/components/ui/label-menu'
import { RichTextInput, type RichTextInputHandle } from '@/components/ui/rich-text-input'

const names = ['Alpha', 'Alpine', 'Beta']
const options = names.map(name => ({ value: name, label: name, description: name + ' description' }))

const sources = names.map(name => ({
  config: { name, slug: name, id: name, enabled: true, provider: 'local', type: 'local' as const },
  guide: null, folderPath: '', workspaceRootPath: '', workspaceId: 'fixture',
}))

function Workbench() {
  const state = useAtomValue(workbenchStateAtom)
  return <ContextWorkbenchTabs state={state} />
}

export function ApplicationControls() {
  const [workbench] = useState(() => {
    const store = createStore()
    store.set(sourcesAtom, sources)
    store.set(skillsAtom, [{ slug: 'review', source: 'workspace', path: '', content: '', metadata: { name: 'Review', description: 'Review a task' } }])
    store.set(setPrimarySurfaceRouteAtom, 'allSessions/session/s1')
    for (const route of ['files', 'trajectory', 'terminal'] as const) store.set(openWorkbenchItemAtom, route)
    return store
  })
  const [showTask, setShowTask] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [open, setOpen] = useState(false)
  const [slugs, setSlugs] = useState<string[]>([])
  const [value, setValue] = useState('Alpha')
  const [model, setModel] = useState('')
  const fetchDone = useRef<(() => void) | null>(null)
  const [disclosed, setDisclosed] = useState(false)
  const [text, setText] = useState('')
  const [suggestions, setSuggestions] = useState('')
  const [result, setResult] = useState('')
  const [plan, setPlan] = useState(EMPTY_TASK_PLAN)
  const anchor = useRef<HTMLButtonElement>(null)
  const editor = useRef<RichTextInputHandle>(null)
  const [caret, setCaret] = useState({ x: 0, y: 0 })
  const close = (visible: boolean) => { if (!visible) setSuggestions('') }

  const toggle = (name: string) => setSlugs(prev => prev.includes(name) ? prev.filter(key => key !== name) : [...prev, name])

  return <main className="space-y-3 p-6">
    <TurnCardActionsMenu onOpenDetails={() => setResult('details')} />
    <button type="button" ref={anchor} onClick={() => setOpen(prev => !prev)}>Sources</button>
    <SourceSelectorPopover open={open} onOpenChange={setOpen} anchorRef={anchor} sources={sources} selectedSlugs={slugs} onToggleSlug={toggle} />
    <button type="button" onClick={() => setDrawerOpen(true)}>Compact sources</button>
    <CompactSourceSelector open={drawerOpen} onOpenChange={setDrawerOpen} sources={sources} selectedSlugs={slugs} onToggleSlug={toggle} />
    <output data-testid="sources">{slugs.join(',')}</output>
    <SettingsMenuSelect value={value} onValueChange={setValue} options={options} ariaLabel="Fixed option" searchable={false} />
    <SettingsMenuSelect value={value} onValueChange={setValue} options={options} ariaLabel="Search options" searchable searchPlaceholder="Filter options" />
    <SettingsSegmentedControl value={value} onValueChange={setValue} options={options} aria-label="Appearance" />
    <SearchableModelInput models={[{ id: 'model-alpha', name: 'Alpha' }]} value={model} onChange={setModel}
      onFetchModels={() => new Promise<void>(resolve => { fetchDone.current = resolve })} />
    <button type="button" onClick={() => fetchDone.current?.()}>Finish model fetch</button>
    <ApiKeyInput status="idle" providerType="pi_api_key" initialValues={{
      activePreset: 'custom', baseUrl: 'https://example.test/v1', models: ['catalog-model'],
    }} onSubmit={data => setResult(JSON.stringify(data.models))} />
    <button form="api-key-form" type="submit">Save fixture models</button>
    <Provider store={workbench}><AppShellProvider value={{ activeWorkspaceId: 'fixture' } as AppShellContextType}>
      <TooltipProvider>
        <Workbench />
        <button type="button" onClick={() => setShowTask(true)}>Open task editor</button>
        {showTask && <TaskEditor workspaceId="fixture" modelGroups={[]} modelToConnection={new Map()} defaultModel="" onClose={() => setShowTask(false)} />}
      </TooltipProvider>
    </AppShellProvider></Provider>
    <SettingsDisclosure title="Advanced settings" summary="Settings" open={disclosed} onOpenChange={setDisclosed}>Advanced content</SettingsDisclosure>
    <TaskPlanPanel value={plan} onChange={patch => setPlan(prev => ({ ...prev, ...patch }))} statuses={[]} workItems={[]} />
    <output data-testid="progress">{plan.progress}</output>
    <SubtaskProgress subtasks={[{ id: 'one', title: 'First', runState: 'done', model: '' }]} total={3} />
    <QuestionPanel request={{ requestId: 'test', sessionId: 'fixture', toolName: 'ask_user', questions: [
      { id: 'first', question: 'Pick one', options: [{ label: 'One' }, { label: 'Two' }] },
      { id: 'second', question: 'Pick several', multiSelect: true, options: [{ label: 'Three' }, { label: 'Four' }] },
    ] }} onResponse={response => setResult(JSON.stringify(response))} />
    <RichTextInput ref={editor} aria-label="Draft" value={text} onChange={next => {
      const rect = editor.current?.getCaretRect() ?? editor.current?.element?.getBoundingClientRect()
      if (rect) setCaret({ x: rect.x, y: rect.y })
      setText(next)
      setSuggestions(next[0] ?? '')
    }} />
    <InlineMentionMenu editorRef={editor} open={suggestions === '@'} onOpenChange={close} filter={text.slice(1)}
      sections={[{ id: 'files', label: 'Files', items: names.map(name => ({ id: name, label: name, type: 'file' })) }]}
      position={caret} onSelect={item => setResult(item.id)} />
    <InlineSlashCommand editorRef={editor} open={suggestions === '/'} onOpenChange={close}
      sections={[{ id: 'commands', label: 'Commands', items: DEFAULT_SLASH_COMMANDS }]} filter={text.slice(1)} position={caret}
      onSelectCommand={setResult} onSelectFolder={setResult} onSelectPlugin={setResult} />
    <InlineLabelMenu editorRef={editor} open={suggestions === '#'} onOpenChange={close} items={[]} filter={text.slice(1)}
      position={caret} onSelect={setResult} onAddLabel={label => setResult(label)} />
    <output data-testid="result">{result}</output>
  </main>
}
