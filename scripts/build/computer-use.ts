import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { build } from 'esbuild'

/** Keep npm's native resolver and the generated UniFFI glue together. No global install. */
export async function buildComputerUse(root: string) {
  if (process.platform !== 'win32' || process.arch !== 'x64') return
  const src = join(root, 'apps/electron/src/main/computer-use')
  const dest = join(root, 'apps/electron/dist/computer-use')
  mkdirSync(dest, { recursive: true })
  const csc = join(process.env.SystemRoot!, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
  execFileSync(
    csc,
    [
      '/nologo',
      '/target:exe',
      '/r:System.Windows.Forms.dll',
      '/r:System.Drawing.dll',
      '/r:System.Web.Extensions.dll',
      '/r:Microsoft.CSharp.dll',
      ...['UIAutomationClient', 'UIAutomationTypes', 'WindowsBase'].map(
        (lib) => '/r:' + join(process.env.SystemRoot!, 'Microsoft.NET/Framework64/v4.0.30319/WPF', lib + '.dll'),
      ),
      '/out:' + join(dest, 'WindowGuard.exe'),
      join(src, 'WindowGuard.cs'),
      join(src, 'WindowPreview.cs'),
      join(src, 'WindowIdentity.cs'),
      join(src, 'WindowTransfer.cs'),
      join(src, 'WindowAdmin.cs'),
      join(src, 'AdminPipe.cs'),
      join(src, 'AdminControls.cs'),
    ],
    { windowsHide: true, stdio: 'inherit' },
  )
  const native = '@trycua/cua-driver-win32-x64-msvc'
  for (const name of ['@trycua/cua-driver', native, '@ubjs/core', '@ubjs/node']) {
    const dir = join(root, 'node_modules', name)
    const version = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).version
    if (version !== (name.startsWith('@trycua/') ? '0.73.7' : '0.31.0-3'))
      throw new Error('Unexpected desktop runtime ' + name)
    cpSync(dir, join(dest, 'node_modules', name), { recursive: true, dereference: true })
  }
  const pins = {
    'cua_driver_sdk.dll': '9728b9325a0b13dc7ae1de1af6b3a1319fa8b34757e0c93952b01f0a7f353165',
    'cua_driver_node_runtime.node': '0bac39c26d5789d7a656e1a05eb388c0ecfa6d8aa8564a3cf06e86231b6099a9',
  }
  for (const [file, sha] of Object.entries(pins)) {
    if (
      createHash('sha256')
        .update(readFileSync(join(dest, 'node_modules', native, file)))
        .digest('hex') !== sha
    )
      throw new Error('Desktop runtime failed integrity check: ' + file)
  }
  await build({
    entryPoints: [join(src, 'worker.ts')],
    outfile: join(dest, 'worker.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    external: ['@trycua/cua-driver'],
  })
  cpSync(join(src, 'NOTICE.txt'), join(dest, 'NOTICE.txt'))
  writeFileSync(
    join(dest, 'integrity.json'),
    JSON.stringify({
      ...pins,
      'WindowGuard.exe': createHash('sha256')
        .update(readFileSync(join(dest, 'WindowGuard.exe')))
        .digest('hex'),
    }),
  )
}

if (import.meta.main) await buildComputerUse(join(import.meta.dir, '../..'))
