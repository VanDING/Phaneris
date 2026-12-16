import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import { readFile, writeFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { gzip } from 'node:zlib'
import { resolve } from 'path'
import { reactPdfAlias } from '../../scripts/build/react-pdf-alias.ts'

const compress = promisify(gzip)

export default defineConfig({
  worker: { format: 'es' },
  plugins: [
    react(),
    babel({
      plugins: [
        // Jotai 3 moved these plugins out of the core package into `jotai-babel`.
        'jotai-babel/plugin-debug-label',
        ['jotai-babel/plugin-react-refresh', { customAtomNames: ['atomFamily'] }],
      ],
    }),
    tailwindcss(),
    {
      name: 'webui-preload-renderer',
      apply: 'build',
      // Fetch and compile the authenticated shell alongside main. Evaluation
      // still waits for initializeClient, including config failure and retry.
      transformIndexHtml: {
        order: 'post',
        handler(_html, { path, bundle }) {
          if (path !== '/index.html' || !bundle) return
          const app = Object.values(bundle).find(chunk => chunk.type === 'chunk'
            && chunk.facadeModuleId?.replaceAll('\\', '/').endsWith('/electron/src/renderer/App.tsx'))
          if (!app) return
          return [{ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: '', href: './' + app.fileName }, injectTo: 'head' }]
        },
      },
    },
    {
      name: 'webui-precompress',
      apply: 'build',
      // Read the final bytes, including sourcemap links added at the end of the build.
      async writeBundle({ dir }, bundle) {
        if (!dir) return
        for (const name of Object.keys(bundle)) {
          if (!/^(?:assets|login-assets)\/[^/]+-[\w-]{8}\.(?:js|css)$/.test(name)) continue
          const target = resolve(dir, name)
          const contents = await readFile(target)
          if (contents.length < 16 * 1024) continue
          const compressed = await compress(contents)
          if (compressed.length < contents.length) await writeFile(target + '.gz', compressed)
        }
      },
    },
  ],
  root: resolve(import.meta.dirname, 'src'),
  base: './',
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    sourcemap: true,
    rolldownOptions: {
      input: {
        main: resolve(import.meta.dirname, 'src/index.html'),
        login: resolve(import.meta.dirname, 'src/login.html'),
      },
      output: {
        assetFileNames: ({ names }) =>
          names.some(name => name === 'login.css' || /^(inter|jetbrains-mono)-.*\.woff2$/.test(name))
            ? 'login-assets/[name]-[hash][extname]'
            : 'assets/[name]-[hash][extname]',
      },
      // Suppress warnings for Node.js externalized modules — these are
      // referenced by shared code but only used in server/Electron codepaths.
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE') return
        warn(warning)
      },
    },
  },
  resolve: {
    alias: {
      ...reactPdfAlias(import.meta.url),
      // Reuse the Electron renderer's components, hooks, pages, etc.
      '@': resolve(import.meta.dirname, '../electron/src/renderer'),
      // Web-specific overrides
      '@webui': resolve(import.meta.dirname, 'src'),
      // Config alias (same as Electron)
      '@config': resolve(import.meta.dirname, '../../packages/shared/src/config'),
      // Force single React copy from root node_modules
      'react': resolve(import.meta.dirname, '../../node_modules/react'),
      'react-dom': resolve(import.meta.dirname, '../../node_modules/react-dom'),
      // rehype-katex 7 declares katex ^0.16 but only calls the stable
      // renderToString API; resolve both copies to the single current katex to
      // avoid shipping two ~240 KB copies in the initial renderer graph.
      'katex': resolve(import.meta.dirname, '../../node_modules/katex'),
      // The browser runtime closure needs only optional diagnostics and the Node WS fallback.
      '@sentry/electron/renderer': resolve(import.meta.dirname, 'src/shims/sentry-electron.ts'),
      'ws': resolve(import.meta.dirname, 'src/shims/ws.ts'),
      'electron-log/main': resolve(import.meta.dirname, 'src/shims/electron-log.ts'),
      'electron-log/renderer': resolve(import.meta.dirname, 'src/shims/electron-log.ts'),
    },
    dedupe: ['react', 'react-dom', 'katex'],
  },
  define: {
    // Flag to detect web UI context in shared code
    'import.meta.env.IS_WEBUI': 'true',
  },
  optimizeDeps: {
    include: ['react', 'react-dom', 'jotai'],
    exclude: ['@phaneris/ui'],
  },
  server: {
    port: 5175,
    open: false,
    host: true,
    // Proxy API + WS to the headless server so the dev bundle on :5175 works
    // end-to-end with HMR. Target port follows PHANERIS_RPC_PORT (default 9100).
    // Auto-detects TLS: if the server has PHANERIS_RPC_TLS_KEY/CERT set, we proxy
    // over https/wss with secure:false to accept the self-signed dev cert.
    proxy: (() => {
      const port = process.env.PHANERIS_RPC_PORT ?? '9100'
      const useTls = Boolean(process.env.PHANERIS_RPC_TLS_KEY || process.env.PHANERIS_RPC_TLS_CERT)
      const httpProto = useTls ? 'https' : 'http'
      const wsProto = useTls ? 'wss' : 'ws'
      const httpTarget = `${httpProto}://127.0.0.1:${port}`
      const wsTarget = `${wsProto}://127.0.0.1:${port}`
      return {
        '/api': { target: httpTarget, changeOrigin: true, secure: false },
        '/login': { target: httpTarget, changeOrigin: true, secure: false },
        '/ws': { target: wsTarget, ws: true, secure: false },
      }
    })(),
  },
})
