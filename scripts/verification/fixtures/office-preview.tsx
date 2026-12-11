import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import en from '../../../packages/shared/src/i18n/locales/en.json'
import '../../../apps/electron/src/renderer/index.css'
import { FilePreviewContent } from '../../../apps/electron/src/renderer/components/content-panels/FilePreviewContent'

declare global {
  interface Window { officeFixtureFiles: Record<string, number[]> }
}

Object.defineProperty(window, 'electronAPI', {
  value: {
    readFileBinary: async (path: string) => new Uint8Array(window.officeFixtureFiles[path]),
  },
})
const i18n = createInstance()
await i18n.init({ lng: 'en', keySeparator: false, resources: { en: { translation: en } } })

function Fixture() {
  const [file, setFile] = useState('')
  return <>
    {Object.keys(window.officeFixtureFiles).map(name => <button key={name} onClick={() => setFile(name)}>{name}</button>)}
    <main style={{ width: 960, height: 670, display: 'grid' }}>
      {file && <FilePreviewContent filePath={file} />}
    </main>
  </>
}

createRoot(document.getElementById('root')!).render(<I18nextProvider i18n={i18n}><Fixture /></I18nextProvider>)
