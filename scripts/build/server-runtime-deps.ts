import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

export const serverWorkspaces = [
  'server', 'server-core', 'shared', 'core', 'session-tools-core', 'messaging-gateway', 'messaging-whatsapp-worker',
] as const

type Manifest = {
  dependencies?: Record<string, string>
  optionalDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  peerDependenciesMeta?: Record<string, { optional?: boolean }>
  os?: string[]
  cpu?: string[]
  libc?: string[]
}

export type ServerTarget = { platform: 'darwin' | 'linux' | 'win32'; arch: 'x64' | 'arm64' }

function matches(constraints: string[] | undefined, target: string) {
  return !constraints?.includes('!' + target)
    && (!constraints?.some(value => !value.startsWith('!')) || constraints.includes(target))
}

export function copyServerRuntimeDeps(root: string, output: string, target: ServerTarget) {
  const copied = new Set<string>()

  function findInstalled(name: string, owner: string): string | undefined {
    for (let current = owner; ; current = dirname(current)) {
      const folder = join(current, 'node_modules', name)
      if (existsSync(join(folder, 'package.json'))) return folder
      if (current === root) return
    }
  }

  function visit(name: string, owner: string, optional: boolean) {
    if (name.startsWith('@phaneris/')) {
      if (!serverWorkspaces.some(workspace => name === '@phaneris/' + workspace)) {
        throw new Error('Workspace absent from server distribution: ' + name)
      }
      return
    }
    const source = findInstalled(name, owner)
    if (!source) {
      if (optional) return
      throw new Error('Missing server dependency ' + name + ' required from ' + relative(root, owner))
    }

    const location = relative(root, source)
    if (copied.has(location)) return
    const manifest = readManifest(source)
    if (!matches(manifest.os, target.platform) || !matches(manifest.cpu, target.arch)
      || (target.platform === 'linux' && !matches(manifest.libc, 'glibc'))) {
      if (optional) return
      throw new Error('Server dependency ' + location + ' does not support ' + target.platform + '-' + target.arch)
    }

    const destination = join(output, location)
    mkdirSync(dirname(destination), { recursive: true })
    const nestedModules = join(source, 'node_modules')
    cpSync(source, destination, {
      recursive: true,
      dereference: true,
      filter: entry => entry !== nestedModules,
    })
    copied.add(location)
    visitManifest(manifest, source)
  }

  function visitManifest(manifest: Manifest, owner: string) {
    for (const name of Object.keys(manifest.dependencies ?? {})) {
      if (!Object.hasOwn(manifest.optionalDependencies ?? {}, name)) visit(name, owner, false)
    }
    for (const name of Object.keys(manifest.optionalDependencies ?? {})) visit(name, owner, true)
    // Optional peers are supplied by their host, e.g. Electron for the desktop app.
    for (const name of Object.keys(manifest.peerDependencies ?? {})) {
      if (!manifest.peerDependenciesMeta?.[name]?.optional) visit(name, owner, false)
    }
  }

  for (const workspace of serverWorkspaces) {
    // WhatsApp packages Baileys into its Node worker. Only the protocol
    // workspace source and that compiled worker are needed in the archive.
    if (workspace === 'messaging-whatsapp-worker') continue
    const owner = join(root, 'packages', workspace)
    visitManifest(readManifest(owner), owner)
  }

  // These are runtime assets even when their upstream manifests allow absence.
  const sharp = findInstalled('sharp', join(root, 'packages', 'server-core'))
  if (!sharp) throw new Error('Missing server image processor')
  const platformSuffix = target.platform + '-' + target.arch
  visit('@img/sharp-' + platformSuffix, sharp, false)
  if (target.platform !== 'win32') visit('@img/sharp-libvips-' + platformSuffix, sharp, false)
  visit('@vscode/ripgrep', root, false)
  const ripgrep = findInstalled('@vscode/ripgrep', root)!
  visit('@vscode/ripgrep-' + platformSuffix, ripgrep, false)
  return [...copied].sort()
}

function readManifest(directory: string): Manifest {
  return JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
}
