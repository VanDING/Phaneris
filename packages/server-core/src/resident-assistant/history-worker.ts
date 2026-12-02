import { join } from 'node:path'
import { parentPort, workerData } from 'node:worker_threads'
import type { HistoryQuery } from '@phaneris/session-tools-core/history-contracts'
import { openSqliteDatabase } from '../runtime/sqlite'
import { queryHistory, refreshHistoryIndex } from './history-index'

const { workspace, query } = workerData as { workspace: { id: string; rootPath: string }; query?: HistoryQuery }
const db = openSqliteDatabase(join(workspace.rootPath, 'assistant', 'memory', 'memory.db'))
try {
  db.exec('PRAGMA busy_timeout=5000')
  const owner = db.prepare('SELECT workspace_id FROM owner WHERE singleton=1').get() as { workspace_id: string } | undefined
  if (owner?.workspace_id !== workspace.id) throw new Error('Memory database belongs to another workspace')
  if (query) parentPort!.postMessage(queryHistory(db, workspace.rootPath, query))
  else { refreshHistoryIndex(db, workspace.rootPath); parentPort!.postMessage(null) }
} finally { db.close(); parentPort!.close() }
