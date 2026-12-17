import { execFileSync } from 'node:child_process'
import { mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { scaffoldPage } from '../../../resources/docs/pages-scaffold.mjs'

// Exercise the shipped builder offline, with test content outside the bundled docs.
export async function withPageProject(run) {
  const temporary = await mkdtemp(join(tmpdir(), 'pages-react-build-'))
  try {
    const project = await scaffoldPage(join(temporary, 'project'))
    const modules = fileURLToPath(new URL('../../../../../node_modules', import.meta.url))
    await symlink(modules, join(project, 'node_modules'), 'junction')
    return await run(project)
  } finally {
    await rm(temporary, { recursive: true, force: true })
  }
}

export async function buildPage(project) {
  execFileSync(process.execPath, ['build.mjs'], { cwd: project, timeout: 30000, stdio: 'pipe' })
  return readFile(join(project, 'dist/index.html'), 'utf8')
}

export async function buildCounterPage(project) {
  await writeFile(join(project, 'src/styles.css'), '@import "tailwindcss";\n')
  await writeFile(join(project, 'src/icon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"><circle r="4"/></svg>')
  await writeFile(join(project, 'src/App.tsx'), `import { useState } from 'react'
import { usePageSnapshot } from '@/hooks/use-page'
import icon from './icon.svg'

export function App() {
  const [count, setCount] = useState(0)
  const snapshot = usePageSnapshot()
  return <main className="p-8 text-3xl">
    <img src={icon} alt="" />
    <button onClick={() => setCount(value => value + 1)}>Count: {count}</button>
    <pre>{JSON.stringify(snapshot?.kv, null, 2)}</pre>
  </main>
}
`)
  return buildPage(project)
}
