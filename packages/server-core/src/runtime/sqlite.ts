import { createRequire } from 'node:module'

export interface SqliteRunResult {
  changes: number
  lastInsertRowid: number | bigint
}
export interface SqliteStatement {
  run(...params: unknown[]): SqliteRunResult
  get(...params: unknown[]): unknown
  all(...params: unknown[]): unknown[]
}

export interface SqliteDatabase {
  exec(sql: string): void
  prepare(sql: string): SqliteStatement
  transaction<TArgs extends unknown[], TResult>(fn: (...args: TArgs) => TResult): (...args: TArgs) => TResult
  close(): void
}

export function isEmptyDatabase(db: SqliteDatabase): boolean {
  return !db.prepare('SELECT 1 FROM sqlite_schema LIMIT 1').get()
}

/** Changes from this connection and commits made by other connections. */
export function sqliteChangeToken(db: SqliteDatabase): string {
  const local = db.prepare('SELECT total_changes() AS writes').get() as { writes: number }
  const external = db.prepare('PRAGMA data_version').get() as { data_version: number }
  return `${local.writes}:${external.data_version}`
}

interface NativeStatement {
  run(...params: unknown[]): { changes: number; lastInsertRowid: number | bigint }
  get(...params: unknown[]): unknown
  all(...params: unknown[]): unknown[]
}

interface NativeDatabase {
  exec(sql: string): void
  prepare?(sql: string): NativeStatement
  query?(sql: string): NativeStatement
  close(): void
}

class RuntimeSqliteDatabase implements SqliteDatabase {
  constructor(private readonly native: NativeDatabase, private readonly bunRuntime: boolean) {}

  exec(sql: string): void {
    this.native.exec(sql)
  }

  prepare(sql: string): SqliteStatement {
    const statement = this.bunRuntime
      ? this.native.query?.(sql)
      : this.native.prepare?.(sql)
    if (!statement) throw new Error('SQLite runtime did not provide a statement API')
    return statement
  }

  transaction<TArgs extends unknown[], TResult>(fn: (...args: TArgs) => TResult): (...args: TArgs) => TResult {
    return (...args: TArgs): TResult => {
      this.native.exec('BEGIN IMMEDIATE')
      try {
        const result = fn(...args)
        this.native.exec('COMMIT')
        return result
      } catch (error) {
        try { this.native.exec('ROLLBACK') } catch { /* preserve original failure */ }
        throw error
      }
    }
  }

  close(): void {
    this.native.close()
  }
}

/**
 * Use the SQLite implementation shipped with the active runtime. This avoids an
 * additional native ABI dependency while keeping the durable store available in
 * both Bun headless builds and Electron/Node.
 */
export function openSqliteDatabase(path: string, options: { readonly?: boolean } = {}): SqliteDatabase {
  // The Electron main bundle is CommonJS while the Pi subprocess bundle is
  // ESM. `import.meta.url` is erased by the CJS build, so use the active
  // runtime executable as a stable absolute base. Only built-in modules are
  // loaded through this require, making its directory irrelevant.
  const runtimeRequire = createRequire(process.execPath)
  if (typeof process.versions.bun === 'string') {
    const { Database } = runtimeRequire('bun:sqlite') as {
      Database: new (filename: string, options?: { create?: boolean; readonly?: boolean }) => NativeDatabase
    }
    return new RuntimeSqliteDatabase(new Database(path, { create: !options.readonly, readonly: options.readonly }), true)
  }

  const { DatabaseSync } = runtimeRequire('node:sqlite') as {
    DatabaseSync: new (filename: string, options?: { readOnly?: boolean }) => NativeDatabase
  }
  return new RuntimeSqliteDatabase(new DatabaseSync(path, { readOnly: options.readonly }), false)
}
