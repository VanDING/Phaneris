import { spawn, execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

export async function fixture(forms = false) {
  const dir = mkdtempSync(join(tmpdir(), 'phaneris-cua-test-'))
  const net = join(process.env.SystemRoot, 'Microsoft.NET/Framework64/v4.0.30319')
  const exe = join(dir, 'Fixture.exe')
  execFileSync(
    join(net, 'csc.exe'),
    [
      '/nologo',
      '/target:exe',
      '/out:' + exe,
      ...['WindowsBase', 'PresentationFramework', 'PresentationCore', 'UIAutomationTypes'].map(
        (x) => '/r:' + join(net, 'WPF', x + '.dll'),
      ),
      '/r:System.Xaml.dll',
      '/r:System.Windows.Forms.dll',
      '/r:System.Drawing.dll',
      join(import.meta.dirname, forms ? 'Form.cs' : 'Fixture.cs'),
    ],
    { windowsHide: true, stdio: 'inherit' },
  )
  const child = spawn(exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'inherit'] })
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
  const [a, b, focus] = (await lines.next()).value.split(' ')
  return {
    child,
    pid: child.pid,
    dir,
    a,
    b,
    focus,
    async check(cmd = 'check') {
      child.stdin.write(cmd + '\n')
      const [raw, clicks, bLength, bClicks, foreground] = (await lines.next()).value.split('|')
      return {
        text: Buffer.from(raw, 'base64').toString('utf8'),
        clicks: +clicks,
        bLength: +bLength,
        bClicks: +bClicks,
        foreground,
      }
    },
  }
}
