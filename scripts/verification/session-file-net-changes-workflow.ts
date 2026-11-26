import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { createResidentTaskHost, taskModelResponse } from './fixtures/resident-task-host'
import { verificationWorkflow } from './verification-artifacts'

// An overwrite mistaken for creation, a reverted edit counted twice, a failed
// edit recorded as a write, and terminal/unattributed changes claimed as net edits.
await verificationWorkflow('session-file-net-changes', async run => {
  const calls: Array<{ name: string; args: unknown }> = []
  const host = await createResidentTaskHost(join(run.directory, 'host'), body => {
    const next = calls.shift()
    if (next) assert(body.tools?.some(tool => tool.function.name === next.name), next.name)
    return taskModelResponse(body, 'Finished the requested operation.', next)
  })
  try {
    if (process.platform === 'win32') {
      const { setPowerShellValidatorRoot } = await import('@phaneris/shared/agent')
      setPowerShellValidatorRoot(resolve('apps/electron/resources'))
    }
    const root = join(run.directory, 'files')
    await mkdir(root)
    const path = join(root, 'notes.txt')
    await writeFile(path, 'original\n')
    const session = await host.client.invoke('sessions:create', 'alpha', { name: 'File revisions', workingDirectory: root, permissionMode: 'allow-all' })
    const send = async (prompt: string, ...steps: typeof calls) => {
      calls.push(...steps)
      await host.manager.submitInput(session.id, { text: prompt }, { kind: 'direct_user', channel: 'host' }).finished
      await host.until(async () => !(await host.manager.getSession(session.id))!.isProcessing)
      assert.equal(calls.length, 0)
    }
    const query = () => host.client.invoke('sessions:getFileNetChanges', session.id)
    const write = (content: string) => ({ name: 'write', args: { path: 'notes.txt', content } })
    const edit = (oldText: string, newText: string) => ({ name: 'edit', args: { path, edits: [{ oldText, newText }] } })
    await send('Overwrite and then restore the original bytes.', write('replacement\n'), edit('replacement', 'original'))
    const restored = await query()
    assert.equal(restored.files.length, 1)
    assert.equal(restored.files[0]?.status, 'unchanged')
    await send('Perform a failing edit, then overwrite the existing file.', edit('missing text', 'changed'), write('final\n'))
    const rewritten = await query()
    assert.equal(rewritten.files[0]?.status, 'changed')
    assert(rewritten.files[0]?.status === 'changed')
    assert.equal(rewritten.files[0].before, 'original\n')
    assert.equal(rewritten.files[0].after, 'final\n')
    assert.equal(await readFile(path, 'utf8'), 'final\n')
    const timeline = await host.manager.getSession(session.id)
    assert(timeline?.messages.some(message => message.role === 'tool' && message.toolName === 'Edit' && message.isError))
    await send('Create an unrelated file in the terminal.', process.platform === 'win32'
      ? { name: 'powershell', args: { command: "[System.IO.File]::WriteAllText((Join-Path (Get-Location) 'shell.txt'), \"shell`n\")" } }
      : { name: 'bash', args: { command: 'printf "shell\\n" > shell.txt' } })
    assert.equal(await readFile(join(root, 'shell.txt'), 'utf8'), 'shell\n')
    assert.equal((await query()).files.length, 1)
    await host.restart()
    assert.deepEqual(await query(), rewritten)
    await writeFile(path, 'external\n')
    assert.equal((await query()).files[0]?.status, 'unverified')
    await send('Overwrite after the outside change.', write('end\n'))
    const gap = await query()
    assert.equal(gap.files[0]?.status, 'unverified')
    run.json('file-net-changes.json', { restored, rewritten, gap })
    run.complete(['write-and-revert', 'rewrite-existing', 'failed-edit', 'terminal-created-file', 'reload', 'outside-write-gap'],
      ['Packaged Electron rendering', 'Cross-process writes racing native file operations'])
  } finally { await host.close() }
})
