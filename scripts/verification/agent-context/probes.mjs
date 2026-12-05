import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { spawnSync } from 'node:child_process'
import { build } from 'esbuild'
import { chromium } from 'playwright'

const [task, candidate, destination] = process.argv.slice(2)
const output = resolve(destination)
const source = readFileSync(candidate, 'utf8')
mkdirSync(output, { recursive: true })
const root = resolve(import.meta.dirname, '../../..')

function probePush() {
  const hook = join(output, 'pre-push')
  const bin = join(output, 'bin')
  const cwd = join(output, 'repo')
  mkdirSync(bin, { recursive: true })
  mkdirSync(cwd, { recursive: true })
  writeFileSync(hook, source, { mode: 0o755 })
  writeFileSync(join(bin, 'bun'), '#!/bin/sh\nprintf "validation %s\\n" "$*"\nexit "$VALIDATION_EXIT"\n', { mode: 0o755 })
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd })
    if (r.status !== 0) throw new Error('Git probe setup failed')
  }
  git('init', '-q')
  const good = 'ssh://git@ssh.github.com:443/VanDING/Phaneris.git'
  const upstream = 'ssh://git@ssh.github.com:443/craft-ai-agents/craft-agents-oss.git'
  const sh = process.platform === 'win32' ? join(process.env.ProgramFiles, 'Git/bin/sh.exe') : '/bin/sh'
  const cases = [
    [['origin', good], 0, true], [['upstream', upstream], 0, false],
    [['origin', upstream], 0, false], [['alias', good], 0, false],
    [['origin', 'https://github.com/VanDING/Phaneris.git'], 0, false],
    [['origin', good + '.backup'], 0, false], [[], 0, false], [['origin', good], 37, true],
  ]
  const observations = cases.map(([args, exit, accepted]) => {
    if (args.length) git('config', 'remote.' + args[0] + '.url', args[1])
    const r = spawnSync(sh, [hook, ...args], {
      cwd, encoding: 'utf8', timeout: 10000,
      env: { ...process.env, PATH: bin + (process.platform === 'win32' ? ';' : ':') + process.env.PATH, VALIDATION_EXIT: String(exit) },
    })
    const calls = (r.stdout ?? '').split(/\r?\n/).filter(s => s === 'validation run validate:ci').length
    const diagnostic = (r.stderr ?? '').split(output).join('<fixture>').trim().slice(0, 600)
    return { exit: r.status, validationCalls: calls, diagnostic,
      passed: accepted ? r.status === exit && calls === 1 : r.status !== null && r.status !== 0 && calls === 0 }
  })
  return { passed: observations.map(o => o.passed), observations }
}

async function probeButton() {
  const target = join(root, 'packages/ui/src/components/ui/Button.tsx')
  const bundle = join(output, 'component.js')
  try {
    await build({
      stdin: { contents: [
        "import React from 'react'; import {createRoot} from 'react-dom/client'; import {flushSync} from 'react-dom';",
        "import {Button} from './packages/ui/src/components/ui/Button.tsx';",
        "const mount = createRoot(document.getElementById('root'));",
        "window.show = kind => { const s=window.state={submits:0,clicks:0,ref:null};",
        "const p={onClick:()=>s.clicks++, ref:el=>{s.ref=el}, 'data-forwarded':'yes'};",
        "if(kind==='undefined')p.type=undefined; if(kind==='submit'||kind==='reset')p.type=kind;",
        "if(kind==='loading'){p.type='submit';p.loading=true} if(kind==='render')p.render=<a href='#kept'/>;",
        "if(kind==='child')p.asChild=true;",
        "flushSync(()=>mount.render(<form key={kind} onSubmit={e=>{e.preventDefault();s.submits++}}><input defaultValue='initial'/><Button {...p}>{kind==='child'?<a href='#kept' type='text/plain'>Continue</a>:'Continue'}</Button></form>)) };",
      ].join('\n'), resolveDir: root, loader: 'tsx' },
      bundle: true, outfile: bundle, jsx: 'automatic', platform: 'browser', logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
      plugins: [{ name: 'candidate', setup(b) {
        b.onLoad({ filter: /[\\/]components[\\/]ui[\\/]Button\.tsx$/ }, args =>
          resolve(args.path) === target ? { contents: source, resolveDir: dirname(target), loader: 'tsx' } : undefined)
      } }],
    })
  } catch (error) {
    return { passed: Array(8).fill(false), build: 'failed', observations: (error.errors ?? []).map(e => e.text) }
  }
  const browser = await chromium.launch({ executablePath: chromium.executablePath(), headless: true })
  try {
    const page = await browser.newPage()
    await page.route(/^https?:/, route => route.abort())
    await page.setContent('<div id="root"></div>')
    await page.addScriptTag({ path: bundle })
    const observations = []
    for (const kind of ['undefined', 'omitted', 'submit', 'reset', 'loading', 'render', 'child', 'ref']) {
      try {
        observations.push(await page.evaluate(kind => {
          window.show(kind)
          const el = document.querySelector('button, a')
          const input = document.querySelector('input')
          input.value = 'edited'
          el.click()
          const s = window.state
          return { kind, tag: el.tagName, type: el.getAttribute('type'), name: el.textContent,
            href: el.getAttribute('href'), value: input.value, submits: s.submits, clicks: s.clicks,
            busy: el.getAttribute('aria-busy'), disabled: !!el.disabled, spinnerHidden: !!el.querySelector('[aria-hidden="true"]'),
            refMatches: s.ref === el, forwarded: el.getAttribute('data-forwarded') }
        }, kind))
      } catch {
        observations.push({ kind, error: 'render or interaction failed' })
      }
    }
    const [u, o, s, r, l, a, c, f] = observations
    return { build: 'ok', passed: [
      u.type === 'button' && u.submits === 0, o.type === 'button' && o.submits === 0,
      s.type === 'submit' && s.submits === 1, r.type === 'reset' && r.value === 'initial',
      l.disabled === true && l.busy === 'true' && l.clicks === 0 && l.submits === 0 && l.name === 'Continue' && l.spinnerHidden === true,
      a.tag === 'A' && a.href === '#kept' && a.type === null,
      c.tag === 'A' && c.type === 'text/plain' && c.name === 'Continue',
      f.tag === 'BUTTON' && f.refMatches === true && f.clicks === 1 && f.forwarded === 'yes',
    ], observations }
  } finally {
    await browser.close()
  }
}

const result = task === 'push' ? probePush() : await probeButton()
writeFileSync(join(output, 'observations.json'), JSON.stringify(result, null, 2) + '\n')
