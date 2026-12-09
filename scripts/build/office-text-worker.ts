import { join } from 'node:path'
import { build } from 'esbuild'

export function buildOfficeTextWorker(root: string, outfile: string) {
  return build({
    entryPoints: [join(root, 'packages/server-core/src/services/office-text-worker.ts')],
    outfile,
    bundle: true,
    platform: 'node',
    target: 'node24',
    format: 'cjs',
    minify: true,
  })
}
