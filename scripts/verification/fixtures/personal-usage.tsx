import { createRoot } from 'react-dom/client'
import i18next from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { createStore, Provider } from 'jotai'
import { AppShellProvider } from '@/context/AppShellContext'
import { EscapeInterruptProvider } from '@/context/EscapeInterruptContext'
import { ThemeProvider } from '@/context/ThemeContext'
import PreferencesPage from '@/pages/settings/PreferencesPage'
import { sessionMetaMapAtom } from '@/atoms/sessions'
import type { ElectronAPI } from '../../../apps/electron/src/shared/types'
import type { PersonalUsageReport } from '@phaneris/shared/protocol'
import zh from '../../../packages/shared/src/i18n/locales/zh-Hans.json'
import '@/index.css'

await i18next.init({ lng: 'zh-Hans', keySeparator: false, resources: { 'zh-Hans': { translation: zh } } })
const mode = new URLSearchParams(location.search).get('mode') === 'dark' ? 'dark' : 'light'
const scenario = new URLSearchParams(location.search).get('scenario')
const input = (window as unknown as { personalUsageFixture: { initial: PersonalUsageReport; ranked: PersonalUsageReport } }).personalUsageFixture
let preferences = JSON.stringify({ name: 'Captain', city: '成都', timezone: 'Asia/Shanghai' })
const requests: boolean[] = []
let finishRefresh: (() => void) | undefined
Object.assign(window, { usageRequests: requests, finishUsageRefresh: () => finishRefresh?.() })
window.electronAPI = {
  readPreferences: async () => ({ content: preferences, exists: true, path: '/fixture/preferences.json' }),
  writePreferences: async content => { preferences = content; return { success: true } },
  getThemePreferences: async () => ({ mode, font: 'inter', colorTheme: 'default' }),
  getPersonalUsage: scenario === 'unsupported' ? undefined : async (refresh = false) => {
    requests.push(refresh)
    if (requests.length === 1 && scenario === 'retry') throw new Error('Fixture read failed')
    if (refresh && scenario === 'stale') await new Promise<void>(resolve => { finishRefresh = resolve })
    return {
      computedAt: Date.now() - (scenario === 'stale' && !refresh ? 60 * 60_000 : 0),
      report: scenario === 'ranking' || (scenario === 'stale' && refresh) ? input.ranked : input.initial,
    }
  },
} as ElectronAPI

const store = createStore()
store.set(sessionMetaMapAtom, new Map([
  ['test', { id: 'test', workspaceId: 'local-a', createdAt: Date.now() - 3_600_000, tokenUsage: { totalTokens: 134 } }],
]) as never)
createRoot(document.getElementById('root')!).render(
  <Provider store={store}>
    <I18nextProvider i18n={i18next}>
      <ThemeProvider defaultMode={mode}>
        <AppShellProvider value={{
          isCompactMode: false, pendingPermissions: new Map(), pendingCredentials: new Map(), pendingQuestions: new Map(),
        } as never}>
          <EscapeInterruptProvider>
            <main className="h-screen bg-background text-foreground"><PreferencesPage /></main>
          </EscapeInterruptProvider>
        </AppShellProvider>
      </ThemeProvider>
    </I18nextProvider>
  </Provider>,
)
