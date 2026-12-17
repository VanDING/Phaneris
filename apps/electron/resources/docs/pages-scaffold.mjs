/** Optional React build helper for self-contained Pages.
 * Run: bun "$HOME/.phaneris/docs/pages-scaffold.mjs" <new-project-directory>
 * Only creates source files. Dependency installation and builds are explicit commands.
 */
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const json = (value) => JSON.stringify(value, null, 2) + '\n'

export const templateFiles = {
  'package.json': json({
    name: 'phaneris-page', private: true, version: '1.0.0', type: 'module',
    scripts: { build: 'node build.mjs', typecheck: 'tsc --noEmit' },
    dependencies: {
      react: '19.2.7', 'react-dom': '19.2.7',
    },
    devDependencies: {
      vite: '8.1.5', '@vitejs/plugin-react': '5.2.0',
      tailwindcss: '4.3.3', '@tailwindcss/vite': '4.3.3',
      typescript: '^5.9.3', '@types/react': '19.0.0', '@types/react-dom': '19.0.0',
    },
  }),
  '.gitignore': 'node_modules/\ndist/\n',
  'tsconfig.json': json({ compilerOptions: {
    target: 'ES2022', lib: ['ES2022', 'DOM', 'DOM.Iterable'],
    module: 'ESNext', moduleResolution: 'Bundler', jsx: 'react-jsx',
    strict: true, skipLibCheck: true, noEmit: true, esModuleInterop: true, types: ['vite/client'],
    baseUrl: '.', paths: { '@/*': ['./src/*'] },
  }, include: ['src'] }),
  'page.json': json({ title: '', lang: '' }),
  'build.mjs': String.raw`import { build } from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = dirname(fileURLToPath(import.meta.url))
const output = resolve(root, 'dist/index.html')
// A failed build must not leave an old artifact that could be imported by mistake.
await rm(output, { force: true })
const metadata = JSON.parse(await readFile(resolve(root, 'page.json'), 'utf8'))
const result = await build({
  root, configFile: false, envDir: false, publicDir: false,
  plugins: [react(), tailwind(), {
    name: 'pages-no-external-modules', enforce: 'pre',
    resolveId(id) {
      if (/^(?:https?:|\/\/|node:)/i.test(id)) {
        throw new Error('Pages dependencies must be bundled locally: ' + id)
      }
    },
  }],
  resolve: { alias: { '@': resolve(root, 'src') } },
  define: { 'process.env.NODE_ENV': JSON.stringify('production') },
  build: {
    write: false, sourcemap: false, cssCodeSplit: false,
    lib: { entry: resolve(root, 'src/main.tsx'), name: 'PhanerisPage', formats: ['iife'] },
    rolldownOptions: { output: { codeSplitting: false } },
  },
})
const outputs = (Array.isArray(result) ? result : [result]).flatMap(r => r.output)
const chunks = outputs.filter(o => o.type === 'chunk')
if (chunks.length !== 1 || chunks[0].imports.length || chunks[0].dynamicImports.length) {
  throw new Error('Pages requires one bundled script with no external imports')
}
const assets = outputs.filter(o => o.type === 'asset')
if (assets.some(o => !o.fileName.endsWith('.css'))) {
  throw new Error('Unbundled assets: import assets from src so Vite can inline them; workers are unsupported')
}
const css = assets.map(o => String(o.source)).join('\n')
// Reject remaining CSS imports and non-inline URLs. This is an artifact check,
// not a security sandbox; arbitrary JS network calls still belong in the bridge.
if (/@import\b/i.test(css) || /url\(\s*['"]?(?!data:|#)[^\s'")]/i.test(css)) {
  throw new Error('Pages CSS must not reference external files; import local assets for inlining')
}
const escapeHtml = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
})[c])
// Raw-text HTML elements must not be terminated by strings in bundled code/CSS.
const js = chunks[0].code.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '\\x3c!--')
const styles = css.replace(/<\/style/gi, '\\3c /style')
const html = '<!doctype html>\n<html lang="' + escapeHtml(metadata.lang ?? '') + '"><head>'
  + '<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'
  + '<title>' + escapeHtml(metadata.title ?? '') + '</title><style>' + styles + '</style>'
  + '</head><body><div id="root"></div><script>' + js + '</script></body></html>\n'
if (Buffer.byteLength(html) > 5 * 1024 * 1024) throw new Error('Built page exceeds the 5 MiB HTML limit')
await mkdir(dirname(output), { recursive: true })
await writeFile(output + '.tmp', html)
await rename(output + '.tmp', output)
console.log('Built ' + output + ' (' + Buffer.byteLength(html) + ' bytes). Import with contentFile; use kind interactive or live.')
`,
  'src/main.tsx': String.raw`import { createRoot } from 'react-dom/client'
import { App } from './App'
import './styles.css'

createRoot(document.getElementById('root')!).render(<App />)
`,
  'src/hooks/use-page.ts': String.raw`import { useSyncExternalStore } from 'react'

export interface PageSnapshot {
  version: 1
  generatedAt: number
  kv: Record<string, unknown>
  series: Record<string, Array<{ t: number; v: number }>>
}

let snapshot: PageSnapshot | null = null
let nonce: string | null = null
const listeners = new Set<() => void>()
// Register before React renders and ask for init immediately: no effect timing race.
window.addEventListener('message', event => {
  if (event.source !== window.parent) return
  const msg = event.data
  // Older hosts still speak the legacy envelope name; accept both.
  if (!msg || (msg.protocol !== 'phaneris-pages/v1' && msg.protocol !== 'craft-pages/v1')) return
  if (msg.type === 'init' && typeof msg.payload?.nonce === 'string') {
    nonce = msg.payload.nonce
    snapshot = msg.payload.snapshot ?? null
  } else if (msg.type === 'data' && nonce !== null) {
    snapshot = msg.payload?.snapshot ?? null
  } else return
  listeners.forEach(listener => listener())
})
window.parent.postMessage({ protocol: 'phaneris-pages/v1', type: 'ready' }, '*')

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
export function usePageSnapshot() {
  return useSyncExternalStore(subscribe, () => snapshot, () => null)
}
// Call inside a click handler. Source actions/grant requests follow pages.md;
// keeping this send synchronous preserves the host's user-activation check.
export function postPageMessage(message: Record<string, unknown>) {
  if (!nonce) throw new Error('Page bridge is not ready')
  window.parent.postMessage({ ...message, protocol: 'phaneris-pages/v1', nonce }, '*')
}
`,
  'src/App.tsx': `export function App() {
  return null
}
`,
  'src/styles.css': '',
}

export async function scaffoldPage(directory) {
  const target = resolve(directory)
  await mkdir(dirname(target), { recursive: true })
  // Fail on an existing directory, including an existing symlink. Never overwrite work.
  await mkdir(target)
  for (const [name, content] of Object.entries(templateFiles)) {
    const file = resolve(target, name)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, content, { flag: 'wx' })
  }
  return target
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.length !== 3) {
    console.error('Usage: bun pages-scaffold.mjs <new-project-directory>')
    process.exitCode = 1
  } else {
    try {
      console.log('Created ' + await scaffoldPage(process.argv[2]))
      console.log('Implement src/App.tsx and set title and lang in page.json. Run bun install, bun run typecheck and bun run build in the project.')
    } catch (error) {
      console.error(error.message)
      process.exitCode = 1
    }
  }
}
