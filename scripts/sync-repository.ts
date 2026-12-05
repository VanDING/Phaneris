import { execFileSync, spawnSync } from 'node:child_process'

const origin = 'ssh://git@ssh.github.com:443/VanDING/Phaneris.git'
const upstream = 'ssh://git@ssh.github.com:443/craft-ai-agents/craft-agents-oss.git'
const tags = 'refs/tags/'
const mirror = '+refs/tags/*:refs/upstream-tags/*'

function config(key: string): string[] {
  const result = spawnSync('git', ['config', '--get-all', key], { encoding: 'utf8' })
  if (result.error) throw result.error
  if (result.status === 1) return []
  if (result.status !== 0) throw new Error(result.stderr)
  return result.stdout.trimEnd().split(/\r?\n/)
}

function canMatchTag(pattern: string): boolean {
  const wildcard = pattern.indexOf('*')
  return pattern.startsWith(tags) || (wildcard >= 0 && tags.startsWith(pattern.slice(0, wildcard)))
}

if (config('remote.origin.url')[0] !== origin) {
  throw new Error('Configure origin with the Phaneris SSH endpoint on port 443 before syncing.')
}
const sources = config('remote.upstream.url')
if (sources.length && (sources.length !== 1 || sources[0] !== upstream)) {
  throw new Error('The upstream remote is configured for a different repository.')
}
const mappings = config('remote.upstream.fetch')
for (const refspec of mappings) {
  const destination = refspec.split(':')[1]
  if ((destination && canMatchTag(destination)) || (refspec.startsWith('^') && canMatchTag(refspec.slice(1)))) {
    throw new Error('An upstream fetch mapping conflicts with isolated upstream tags: ' + refspec)
  }
}
if (!sources.length) execFileSync('git', ['remote', 'add', 'upstream', upstream])
execFileSync('git', ['config', '--local', '--replace-all', 'remote.upstream.tagOpt', '--no-tags'])
if (!mappings.includes(mirror)) execFileSync('git', ['config', '--local', '--add', 'remote.upstream.fetch', mirror])
execFileSync('git', ['fetch', '--all', '--prune'], { stdio: 'inherit' })
