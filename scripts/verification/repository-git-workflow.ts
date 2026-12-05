import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const root = resolve(import.meta.dir, '../..')
const evidence = join(root, '.cache/verification')
const dir = mkdtempSync(join(tmpdir(), 'phaneris-git-policy-'))
const repo = join(dir, 'repo')
const hooks = join(dir, 'hooks')
const bin = join(dir, 'bin')
for (const path of [repo, hooks, bin, evidence]) mkdirSync(path, { recursive: true })
const origin = 'ssh://git@ssh.github.com:443/VanDING/Phaneris.git'
const upstream = 'ssh://git@ssh.github.com:443/craft-ai-agents/craft-agents-oss.git'
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(dir, 'no-global-config'),
  GIT_ALLOW_PROTOCOL: 'file', PATH: bin + (process.platform === 'win32' ? ';' : ':') + process.env.PATH }
function run(cmd: string, args: string[], cwd = repo, input = '') {
  const result = spawnSync(cmd, args, { cwd, env, input, encoding: 'utf8', timeout: 15_000 })
  if (result.error) throw result.error
  return result
}
function git(...args: string[]) {
  const result = run('git', args)
  assert.equal(result.status, 0, result.stderr)
  return result.stdout.trim()
}
git('init', '-q')
const sh = git('var', 'GIT_SHELL_PATH')
git('config', 'user.name', 'Fixture')
git('config', 'user.email', 'fixture@localhost')
git('config', 'core.hooksPath', hooks)
copyFileSync(join(root, '.husky/pre-push'), join(hooks, 'pre-push'))
chmodSync(join(hooks, 'pre-push'), 0o755)
const stub = join(bin, 'bun')
writeFileSync(stub, '#!/bin/sh\nprintf "%s\\n" "$*" >> validated\nif [ -f fixture-exit ]; then exit "$(cat fixture-exit)"; fi\n', { mode: 0o755 })
const zero = '0'.repeat(40)
git('commit', '--allow-empty', '-qm', 'fixture')
const own = git('rev-parse', 'HEAD')
git('commit', '--allow-empty', '-qm', 'upstream fixture')
const foreign = git('rev-parse', 'HEAD')
git('update-ref', 'refs/upstream-tags/v0.1.0', foreign)
const checks: string[] = []
function hook(name: string, url: string, update: string, pass: boolean) {
  const log = join(repo, 'validated')
  const before = existsSync(log) ? readFileSync(log, 'utf8') : ''
  const runHook = run(sh, [join(hooks, 'pre-push'), name, url], repo, update)
  assert.equal(runHook.status === 0, pass, name + ' ' + update + ' ' + runHook.stderr)
  if (!pass && !update) {
    assert.match(runHook.stderr, /\borigin\b/i)
    assert.match(runHook.stderr, /ssh/i)
    assert.match(runHook.stderr, /443/)
    assert.doesNotMatch(runHook.stderr, /fixture-only-canary/)
  }
  const after = existsSync(log) ? readFileSync(log, 'utf8') : ''
  assert.equal(after.slice(before.length), pass ? 'run validate:ci\n' : '')
  checks.push([name, url, update.trim(), pass ? 'accepted' : 'rejected'].join(' '))
}
hook('origin', origin, '', true)
hook('upstream', upstream, '', false)
hook('origin', upstream, '', false)
hook('alias', origin, '', false)
hook('origin', 'https://github.com/VanDING/Phaneris.git', '', false)
hook('origin', origin + '.backup', '', false)
hook('origin', 'https://fixture-only-canary@example.invalid/project', '', false)
hook('origin', origin, 'refs/tags/v0.1.0 ' + own + ' refs/tags/v0.1.0 ' + zero + '\n', true)
hook('origin', origin, 'refs/tags/v0.1.0 ' + foreign + ' refs/tags/v0.1.0 ' + zero + '\n', false)
hook('origin', origin, 'refs/upstream-tags/v0.1.0 ' + foreign + ' refs/tags/v0.1.0 ' + zero + '\n', false)
hook('origin', origin, 'refs/heads/main ' + own + ' refs/upstream-tags/foreign ' + zero + '\n', false)
hook('origin', origin, '(delete) ' + zero + ' refs/tags/v0.1.0 ' + own + '\n', true)
const validationLog = join(repo, 'validated')
const previous = readFileSync(validationLog, 'utf8')
assert.notEqual(run('git', ['hook', 'run', 'pre-push']).status, 0)
assert.equal(readFileSync(validationLog, 'utf8'), previous)
writeFileSync(join(repo, 'fixture-exit'), '37\n')
assert.equal(run('git', ['hook', 'run', 'pre-push', '--', 'origin', origin]).status, 37)
assert.equal(readFileSync(validationLog, 'utf8'), previous + 'run validate:ci\n')
rmSync(join(repo, 'fixture-exit'))

env.PATH = process.env.PATH ?? ''
const source = join(dir, 'fixture.git')
const project = join(dir, 'project.git')
git('clone', '--bare', '--quiet', repo, source)
git('clone', '--bare', '--quiet', repo, project)
git('--git-dir=' + source, 'tag', 'v0.1.0', foreign)
git('--git-dir=' + source, 'tag', 'upstream-only', foreign)
git('tag', 'v0.1.0', own)
git('remote', 'add', 'origin', origin)
git('config', 'url.' + project.replaceAll('\\', '/') + '.insteadOf', origin)
git('config', 'url.' + source.replaceAll('\\', '/') + '.insteadOf', upstream)
mkdirSync(join(repo, 'scripts'))
copyFileSync(join(root, 'scripts/sync-repository.ts'), join(repo, 'scripts/sync-repository.ts'))
copyFileSync(join(root, 'package.json'), join(repo, 'package.json'))
for (let attempt = 0; attempt < 2; attempt++) {
  const result = run(process.execPath, ['run', 'git:sync'])
  assert.equal(result.status, 0, result.stderr)
}
assert.equal(git('rev-parse', 'refs/tags/v0.1.0'), own)
assert.equal(git('rev-parse', 'refs/upstream-tags/v0.1.0'), foreign)
assert.equal(git('rev-parse', 'refs/upstream-tags/upstream-only'), foreign)
assert.equal(run('git', ['show-ref', '--verify', '--quiet', 'refs/tags/upstream-only']).status, 1)
assert.equal(git('config', '--get', 'remote.upstream.tagOpt'), '--no-tags')
assert.deepEqual(git('config', '--get-all', 'remote.upstream.fetch').split('\n').filter(x => x.includes('refs/tags/')), ['+refs/tags/*:refs/upstream-tags/*'])
git('config', '--add', 'remote.upstream.fetch', '+refs/tags/*:refs/tags/*')
assert.notEqual(run(process.execPath, ['run', 'git:sync']).status, 0)
git('config', '--replace-all', 'remote.upstream.fetch', '+refs/*:refs/*')
assert.notEqual(run(process.execPath, ['run', 'git:sync']).status, 0)
git('config', '--replace-all', 'remote.upstream.fetch', '^refs/tags/v*')
assert.notEqual(run(process.execPath, ['run', 'git:sync']).status, 0)
writeFileSync(join(evidence, 'repository-git-policy.json'), JSON.stringify({ checks, repeatedSync: 2, validationExit: 37, fixture: dir }, null, 2) + '\n')
console.log('Repository Git policy verified using local Git objects and file transport.')
