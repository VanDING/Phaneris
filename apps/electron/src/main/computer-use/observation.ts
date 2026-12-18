import { createHash } from 'node:crypto'

type Row = { ref?: string; role?: string; label?: string; text?: string }
type Baseline = { id: string; structure: string; hashes: string[] }
const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')

/** Retain hashes in the per-window worker, never an extra copy of field values.
 * Inserting, removing or relabelling a control invalidates positional matching. */
export class ObservationDelta {
  private previous?: Baseline
  reset() {
    this.previous = undefined
  }
  project(id: string, rows: Row[], scope: unknown, changesOnly: boolean) {
    const old = this.previous
    const structure = digest([scope, rows.map(r => [r.ref, r.role, r.label])])
    const hashes = rows.map(digest)
    this.previous = { id, structure, hashes }
    if (!changesOnly || old?.structure !== structure) return { rows }
    const delta = {
      changedSince: old.id,
      rows: rows.filter((_, index) => old.hashes[index] !== hashes[index]),
    }
    return Buffer.byteLength(JSON.stringify(delta)) < Buffer.byteLength(JSON.stringify({ rows })) ? delta : { rows }
  }
}
