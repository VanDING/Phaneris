import { useAtomValue } from 'jotai'
import { fileReaderAtom } from '@/atoms/file-reader'
import React from 'react'
import { createRoot } from 'react-dom/client'
import { createInstance } from 'i18next'
import { TooltipProvider } from '@phaneris/ui'
import { I18nextProvider } from 'react-i18next'
import type { TaskPageView } from '@phaneris/session-tools-core/task-delegation-contracts'
import type { TaskDeliverable } from '@phaneris/session-tools-core/task-result-contracts'
import type { ResolvedArtifact } from '@phaneris/shared/artifacts'
import en from '../../../packages/shared/src/i18n/locales/en.json'
import { FocusBoard } from '@/components/resident-assistant/FocusBoard'
import type { OutputSource } from '@/components/resident-assistant/task-panel-outputs'
import '@/index.css'

type Surface = 'peek' | 'dock'
type Tab = 'tasks' | 'files'
type Runtime = { connected: boolean; state: string }
type StatusListener = (ws: string, name: string, next: Runtime) => void
declare global {
  interface Window {
    focusBoardData: Pick<TaskPageView, 'items' | 'watches'> & { deliverables: TaskDeliverable[]; artifacts: ResolvedArtifact[] }
    focusBoardSurface(surface: Surface): void
    focusBoardEmpty(empty: boolean): void
    focusBoardMode(dark: boolean): void
    focusBoardChannel(ws: string, name: string, status: Runtime): void
    focusBoardLastPreview?: { revision: string; artifactId: string }
    focusBoardLastSource?: OutputSource
    focusBoardPair?: { session: string; platform: string }
  }
}
const data = window.focusBoardData
const i18n = createInstance()
await i18n.init({ lng: 'en', keySeparator: false, resources: { en: { translation: en } } })
const freeze = document.createElement('style')
freeze.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}'
document.head.append(freeze)

const sessionId = 'fixture-assistant'
let empty = false
const statuses = new Set<StatusListener>()
const runtime: Record<string, Runtime> = { wechat: { connected: true, state: 'connected' }, lark: { connected: false, state: 'disconnected' } }
window.focusBoardChannel = (ws, name, next) => {
  if (ws === 'fixture') runtime[name] = next
  for (const fn of statuses) fn(ws, name, next)
}
Object.assign(window, {
  electronAPI: {
    getAssistantTasks: async (_ws: string, query: { beforeTaskId?: string }) => {
      const items = empty ? [] : data.items
      const next = items[2]?.task.id
      const first = !query.beforeTaskId
      return { observedAt: Date.now(), items: first ? items.slice(0, 3) : items.slice(3), counts: {}, total: items.length,
        watches: first && !empty ? data.watches : [], nextBeforeTaskId: first && items.length > 3 ? next : undefined }
    },
    getAssistantWork: async (_ws: string, query: { cursor?: { id: string } }) => {
      const files = empty ? [] : data.deliverables
      return { deliverables: !query.cursor ? files.slice(0, 1) : files.slice(1),
        nextCursor: !query.cursor && files.length > 1 ? { id: files[0]!.id, createdAt: files[0]!.createdAt } : undefined }
    },
    listArtifacts: async (ws: string, filter: { sessionId: string }) => ws === 'fixture' && filter.sessionId === sessionId && !empty ? data.artifacts : [],
    getArtifact: async (_ws: string, id: string, revision: string) => ({
      viewedRevision: revision, activePath: '/fixture/' + revision, artifact: { id, workspaceId: 'fixture', revisions: [] },
    }),
    getSessionMessages: async () => null,
    getMessagingBindings: async () => (empty ? [] : [
      ['fixture', sessionId, 'wechat', 'Design room', true], ['fixture', sessionId, 'lark', 'Review group', true],
      ['other', sessionId, 'telegram', 'Wrong workspace', true], ['fixture', 'elsewhere', 'whatsapp', 'Wrong assistant', true],
      ['fixture', sessionId, 'telegram', 'Disabled', false],
    ]).map(([workspaceId, sessionId, platform, channelName, enabled], i) => ({ id: String(i), workspaceId, sessionId, platform, channelId: String(i), channelName, enabled })),
    getMessagingConfig: async () => ({ runtime }),
    onMessagingPlatformStatus: (fn: StatusListener) => { statuses.add(fn); return () => statuses.delete(fn) },
    generateMessagingPairingCode: async (session: string, platform: string) => {
      window.focusBoardPair = { session, platform }
      return { code: 'fixture', expiresAt: Date.now() + 60000 }
    },
    onMessagingBindingChanged: () => () => {},
    onAssistantTasksChanged: () => () => {},
    onArtifactsChanged: () => () => {},
  },
})
let surface: Surface = 'peek'
let dark = false
let generation = 0
const root = createRoot(document.getElementById('root')!)
function Demo() {
  const [selected, setSelected] = React.useState<{ taskId?: string; tab?: Tab }>({})
  const reader = useAtomValue(fileReaderAtom)
  React.useEffect(() => {
    const target = reader?.pages.at(-1)?.target
    if (target?.type === 'artifact' && target.revision) {
      window.focusBoardLastPreview = { revision: target.revision, artifactId: target.artifactId }
    }
  }, [reader])
  const open = (taskId?: string) => { surface = 'dock'; setSelected({ taskId, tab: 'tasks' }); render() }
  return <div className={dark ? 'dark h-screen bg-background' : 'h-screen bg-background'} data-surface={surface}
    style={{ display: 'flex', justifyContent: surface === 'dock' ? 'flex-end' : 'center',
      alignItems: surface === 'dock' ? 'stretch' : 'flex-start', padding: surface === 'dock' ? 12 : 24 }}>
    <div style={{ width: surface === 'dock' ? 'min(384px, 100%)' : 'min(420px, 100%)', display: 'flex',
      borderRadius: 'var(--shape-xl)', overflow: 'hidden', boxShadow: '0 0 0 1px var(--border)' }}>
      {surface === 'peek'
        ? <FocusBoard workspaceId="fixture" sessionId={sessionId} surface="peek" onOpenTask={open} />
        : <FocusBoard workspaceId="fixture" sessionId={sessionId} surface="dock"
          selection={{ ...selected, onChange: (taskId, tab) => setSelected({ taskId, tab }) }} onOpenSource={source => { window.focusBoardLastSource = source }} />}
    </div>
  </div>
}
function render() {
  root.render(<I18nextProvider i18n={i18n}><TooltipProvider><Demo key={generation} /></TooltipProvider></I18nextProvider>)
}
window.focusBoardMode = value => { dark = value; document.documentElement.classList.toggle('dark', dark); render() }
window.focusBoardSurface = next => { surface = next; render() }
window.focusBoardEmpty = next => { empty = next; generation++; render() }
render()
