import React from 'react'
import { createRoot } from 'react-dom/client'
import { createInstance } from 'i18next'
import { TooltipProvider } from '@phaneris/ui'
import { I18nextProvider } from 'react-i18next'
import en from '../../../packages/shared/src/i18n/locales/en.json'
import { FocusBoard } from '@/components/resident-assistant/FocusBoard'
import '@/index.css'

declare global {
  interface Window {
    focusBoardData: { items: unknown[]; deliverables: unknown[]; scheduling: unknown }
    focusBoardSurface: (surface: 'peek' | 'dock') => void
    /** Render the same surfaces with an empty projection (no tasks in play). */
    focusBoardEmpty: (empty: boolean) => void
    focusBoardMode: (dark: boolean) => void
  }
}

const data = window.focusBoardData
const i18n = createInstance()
await i18n.init({ lng: 'en', keySeparator: false, resources: { en: { translation: en } } })

const freeze = document.createElement('style')
freeze.textContent = '*,*::before,*::after{transition:none!important;animation:none!important}'
document.head.append(freeze)

/* The empty board is a state, not a second fixture: the Host returns no
   projections, which is what a workspace with no delegations reports. */
let empty = false

Object.assign(window, {
  electronAPI: {
    getAssistantTasks: async () => ({ observedAt: Date.now(), items: empty ? [] : data.items, counts: {}, total: empty ? 0 : data.items.length }),
    getAssistantWork: async (_workspaceId: string, options: { view: string }) => options.view === 'current'
      ? { scheduling: data.scheduling, items: [] }
      : { scheduling: data.scheduling, deliverables: data.deliverables },
    getArtifact: async () => { throw new Error('no preview in this fixture') },
    onAssistantTasksChanged: () => () => {},
  },
})

let surface: 'peek' | 'dock' = 'peek'
let dark = false
let generation = 0
const container = document.getElementById('root')!
let root = createRoot(container)
function render() {
  /* Remount on a data change: the hook reads once per mount, so re-rendering in
     place would keep serving the first page (which is exactly how an empty board
     would silently keep showing tasks). */
  if (generation > 0) { root.unmount(); root = createRoot(container) }
  generation += 1
  root.render(<I18nextProvider i18n={i18n}><TooltipProvider>
    <div data-mode={dark ? 'dark' : 'light'} className={dark ? 'dark h-screen bg-background' : 'h-screen bg-background'} data-surface={surface}
      style={{ display: 'flex', justifyContent: surface === 'dock' ? 'flex-end' : 'center',
        alignItems: surface === 'dock' ? 'stretch' : 'flex-start', padding: surface === 'dock' ? 12 : 24 }}>
      <div style={surface === 'dock' ? { width: 'min(384px, 100%)', display: 'flex', borderRadius: 'var(--shape-xl)', overflow: 'hidden', boxShadow: '0 0 0 1px var(--border)' } : { width: 'min(420px, 100%)', display: 'flex', borderRadius: 'var(--shape-xl)', overflow: 'hidden', boxShadow: '0 0 0 1px var(--border)' }}>
        {surface === 'peek'
          ? <FocusBoard workspaceId="fixture" surface="peek" onOpenTask={() => { surface = 'dock'; render() }} />
          : <FocusBoard workspaceId="fixture" surface="dock" onPreview={() => {}} />}
      </div>
    </div>
  </TooltipProvider></I18nextProvider>)
}
window.focusBoardMode = value => { dark = value; document.documentElement.classList.toggle('dark', dark); render() }
window.focusBoardSurface = next => { surface = next; render() }
window.focusBoardEmpty = next => { empty = next; render() }
render()
