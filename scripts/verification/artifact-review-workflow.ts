/** Seed two revisions and exercise review through the Windows/macOS Electron shell. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { verificationWorkflow } from './verification-artifacts'

await verificationWorkflow('artifact-review', async run => {
  const root = resolve(import.meta.dir, '../..')
  const config = mkdtempSync(join(tmpdir(), 'phaneris-artifact-review-'))
  const workspace = join(config, 'workspace')
  mkdirSync(workspace)
  process.env.PHANERIS_CONFIG_DIR = config
  writeFileSync(join(workspace, 'config.json'), JSON.stringify({ id: 'fixture', name: 'Review fixture' }))
  writeFileSync(join(config, 'config.json'), JSON.stringify({
    workspaces: [{ id: 'fixture', name: 'Review fixture', rootPath: workspace, createdAt: 1 }],
    activeWorkspaceId: 'fixture', setupDeferred: true, llmConnections: [],
    appearance: { mode: 'light', colorTheme: 'default', font: 'inter' },
  }))
  const { createSession, getSessionPath, loadSession, saveSession } = await import('../../packages/shared/src/sessions/storage')
  const artifacts = await import('../../packages/shared/src/artifacts')
  const session = await createSession(workspace, { name: 'Review fixture', workingDirectory: workspace })
  const scope = { workspaceRootPath: workspace, workspaceId: 'fixture' }
  const destination = join(workspace, 'Interviews.md')
  writeFileSync(destination, '# Existing schedule')
  const draft = artifacts.createArtifactDraft(scope, {
    sessionId: session.id, kind: 'text', sourcePath: destination, title: 'Interview schedule', initialText: '# Monday interviews',
  })
  const id = draft.artifact.id
  const first = artifacts.submitArtifact(scope, id)
  artifacts.reviseArtifact(scope, id)
  artifacts.applyArtifactDraft(scope, id, {
    expectedRevision: first.artifact.draftRevision!, operation: { type: 'set_text', text: '# Friday interviews' },
  })
  const second = artifacts.submitArtifact(scope, id)
  const extraPath = join(workspace, 'Agenda.md')
  const extra = artifacts.createArtifactDraft(scope, {
    sessionId: session.id, kind: 'text', sourcePath: extraPath, title: 'Agenda', initialText: '# Agenda for review',
  })
  const agenda = artifacts.submitArtifact(scope, extra.artifact.id)
  const timestamp = Date.now() - 10_000
  const storedSession = loadSession(workspace, session.id)
  assert(storedSession, 'The review fixture session must exist before adding messages')
  await saveSession({ ...storedSession, messages: [
    { id: 'question-1', type: 'user', timestamp, content: 'Schedule the interviews for Monday.' },
    { id: 'edit-schedule', type: 'tool', toolName: 'Edit', toolUseId: 'edit-schedule', turnId: 'turn-1', timestamp,
      toolStatus: 'completed', toolInput: { path: 'schedule.ts', edits: [{ oldText: 'old schedule', newText: 'new schedule' }] }, content: 'Updated schedule.ts' },
    { id: 'write-times', type: 'tool', toolName: 'Write', toolUseId: 'write-times', turnId: 'turn-1', timestamp,
      toolStatus: 'completed', toolInput: { file_path: 'times.ts', content: 'scheduled times' }, content: 'Created times.ts' },
    { id: 'submit-1', type: 'tool', toolName: 'artifact_submit', toolUseId: 'submit-1', turnId: 'turn-1', timestamp: timestamp + 1, content: artifacts.serializeArtifactEvent(first) },
    { id: 'answer-1', type: 'assistant', turnId: 'turn-1', timestamp: timestamp + 2, content: 'The initial schedule is ready.' },
    { id: 'question-2', type: 'user', timestamp: timestamp + 3, content: 'Move them to Friday and add an agenda.' },
    { id: 'submit-2', type: 'tool', toolName: 'artifact_submit', toolUseId: 'submit-2', turnId: 'turn-2', timestamp: timestamp + 4, content: artifacts.serializeArtifactEvent(second) },
    { id: 'submit-3', type: 'tool', toolName: 'artifact_submit', toolUseId: 'submit-3', turnId: 'turn-2', timestamp: timestamp + 5, content: artifacts.serializeArtifactEvent(agenda) },
    { id: 'answer-2', type: 'assistant', turnId: 'turn-2', timestamp: timestamp + 6, content: 'The schedule and agenda are ready.' },
  ] })
  const recoveryPath = join(workspace, 'Recovered.md')
  const interrupted = artifacts.createArtifactDraft(scope, {
    sessionId: session.id, kind: 'text', sourcePath: recoveryPath, initialText: 'Commit recovery',
  })
  const pending = artifacts.submitArtifact(scope, interrupted.artifact.id)
  const manifestPath = join(getSessionPath(workspace, session.id), 'artifacts', 'manifest.json')
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
  const pendingEntry = manifest.artifacts.find((entry: { id: string }) => entry.id === pending.artifact.id)
  // Recreate the on-disk state between replacing the file and finalizing its manifest.
  pendingEntry.pendingAcceptance = pending.artifact.draftRevision
  writeFileSync(manifestPath, JSON.stringify(manifest))
  writeFileSync(recoveryPath, 'Commit recovery')
  const editablePath = join(workspace, 'Notes.md')
  const editable = artifacts.createArtifactDraft(scope, {
    sessionId: session.id, kind: 'text', sourcePath: editablePath, initialText: '# Initial notes',
  })
  run.json('fixture.json', { config, workspace, sessionId: session.id, id, destination, extraPath, first: first.artifact.draftRevision,
    agenda: agenda.artifact.draftRevision, interrupted: { id: pending.artifact.id, revision: pending.artifact.draftRevision, path: recoveryPath },
    editable: { id: editable.artifact.id, revision: editable.artifact.draftRevision, path: editablePath } })
  const child = Bun.spawn(['node', join(import.meta.dir, 'fixtures/artifact-review.cjs'), run.directory], {
    cwd: root, stdout: 'pipe', stderr: 'pipe',
  })
  const timer = setTimeout(() => child.kill(), 120_000)
  try {
    const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited])
    writeFileSync(join(run.directory, 'process.log'), stdout + stderr)
    assert.equal(exit, 0, (stdout + stderr).slice(-6000))
    run.complete(['history', 'keyboard-return', 'stale-accept', 'target-conflict', 'copy-without-overwrite', 'new-file', 'accepted-replay',
      'interrupted-acceptance', 'compact-layout', 'restore-unsaved-draft', 'interactive-dock', 'inline-edit-and-write-diffs'], ['physical touch device', 'all preview formats'])
  } finally { clearTimeout(timer) }
})
