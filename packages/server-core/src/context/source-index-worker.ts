/** Scan each block once and join fragments only when a whole line is available.
 * Keep this self-contained: the same function runs inside the bundled eval worker. */
export function scanSourceLines(readBlock: (block: Buffer) => number, consume: (line: Buffer, offset: number) => void): void {
  const blockSize = 64 * 1024
  const fragments: Buffer[] = []
  let block = Buffer.allocUnsafe(blockSize)
  let blockOffset = 0
  let lineOffset = 0

  for (;;) {
    const bytes = readBlock(block)
    if (!bytes) break

    const chunk = block.subarray(0, bytes)
    let start = 0
    for (let end = chunk.indexOf(10); end >= 0; end = chunk.indexOf(10, start)) {
      if (fragments.length) {
        if (end > start) fragments.push(chunk.subarray(start, end))
        consume(fragments.length === 1 ? fragments[0]! : Buffer.concat(fragments), lineOffset)
        fragments.length = 0
      } else if (end > start) {
        consume(chunk.subarray(start, end), lineOffset)
      }
      start = end + 1
      lineOffset = blockOffset + start
    }

    if (start < bytes) {
      // Keep this block alive while an unfinished line points into it.
      fragments.push(chunk.subarray(start))
      block = Buffer.allocUnsafe(blockSize)
    }
    blockOffset += bytes
  }

  if (fragments.length) consume(fragments.length === 1 ? fragments[0]! : Buffer.concat(fragments), lineOffset)
}

/** The worker produces rebuildable byte locators; the owner verifies the file
 * generation on return. */
export const SOURCE_INDEX_WORKER = String.raw`
const { parentPort, workerData } = require('node:worker_threads');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const scanSourceLines = (${scanSourceLines.toString()});
const signature = file => { const s = fs.statSync(file, { bigint: true }); return [s.dev, s.ino, s.size, s.mtimeNs, s.ctimeNs].join('/'); };
const results = workerData.map(file => {
  let fd, before, bytesRead = 0, decodedRecords = 0;
  try {
    before = signature(file);
    const entries = [];
    let header;
    const consume = (line, offset) => {
      const parsed = JSON.parse(line.toString('utf8')); decodedRecords++;
      if (!header) header = parsed;
      else entries.push({ id: parsed.id, offset, length: line.length, version: createHash('sha256').update(line).digest('hex') });
    };
    fd = fs.openSync(file, 'r');
    scanSourceLines(block => {
      const count = fs.readSync(fd, block, 0, block.length, null);
      bytesRead += count;
      return count;
    }, consume);
    if (!header || signature(file) !== before) throw new Error('source_revision_conflict: Source changed while warming');
    return { file, signature: before, header, entries, bytesRead, decodedRecords };
  } catch (error) { return { file, signature: before, bytesRead, decodedRecords, error: error instanceof Error ? error.message : String(error) }; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
});
parentPort.postMessage(results);
`
