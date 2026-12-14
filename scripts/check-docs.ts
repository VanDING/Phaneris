#!/usr/bin/env bun
/**
 * Documentation gate.
 *
 * Checks repository-relative links in maintained documentation, architecture
 * status declarations and reachability from the docs index. Both output
 * formats exit with a failing status when they report a problem.
 *
 * Usage:
 *   bun run check:docs
 *   bun run check:docs --json
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { changedProductDocs, checkProductDocs } from './check-product-docs';

const ROOT = resolve(import.meta.dir, '..');
const DOCS = join(ROOT, 'docs');
const INDEX = join(DOCS, 'README.md');

/** Directories whose markdown is generated or vendored, not maintained here. */
const IGNORED_DIRS = new Set(['.git', 'node_modules']);

/**
 * Maintenance rule 2 vocabulary. Rule 2 is scoped to *architecture* documents, so only
 * `docs/architecture/*.md` is required to declare one of these words in-file. Every other
 * document's classification lives in the index (`docs/README.md`), which is what check 3 covers.
 */
const ARCHITECTURE_STATUS_WORDS = ['proposed', 'accepted', 'deferred', 'superseded', 'historical'];
const STATUS_SCAN_LINES = 20;

const MD_LINK = /\[[^\]]*\]\(([^)\s]+)\)/g;

interface DocFile {
  abs: string;
  rel: string; // repo-relative, posix
  text: string;
  lines: string[];
}

function posix(p: string): string {
  return p.split(sep).join('/');
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (IGNORED_DIRS.has(entry.name)) continue;
      // Generated verification evidence keeps fixture workspaces verbatim;
      // it is not part of the first-party documentation graph.
      if (posix(relative(ROOT, join(dir, entry.name))) === 'docs/verification/results') continue;
      walk(join(dir, entry.name), out);
    } else if (entry.isFile() && entry.name.endsWith('.md')) {
      out.push(join(dir, entry.name));
    }
  }
  return out;
}

const entryFiles = readdirSync(ROOT, { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith('.md'))
  .map(entry => join(ROOT, entry.name));
const researchIndex = join(ROOT, 'analysis', 'README.md');
if (existsSync(researchIndex)) entryFiles.push(researchIndex);
for (const group of ['apps', 'packages']) {
  for (const entry of readdirSync(join(ROOT, group), { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = join(ROOT, group, entry.name);
    for (const file of readdirSync(dir, { withFileTypes: true })) {
      if (file.isFile() && /^README(?:\.[\w-]+)?\.md$/.test(file.name)) entryFiles.push(join(dir, file.name));
    }
  }
}

const docs: DocFile[] = [...walk(DOCS), ...entryFiles, ...walk(join(ROOT, 'apps/electron/resources/docs'))]
  .sort()
  .map((abs) => {
    const text = readFileSync(abs, 'utf8');
    return { abs, rel: posix(relative(ROOT, abs)), text, lines: text.split(/\r?\n/) };
  });

const failures: string[] = [];
const warnings: string[] = [];
interface ArtifactException { source: string; sourceSha256: string; target: string; targetSha256: string; owner: string; reason: string; exit: string }
const artifactExceptions = (JSON.parse(readFileSync(join(ROOT, 'scripts/doc-artifact-exceptions.json'), 'utf8')) as { entries: ArtifactException[] }).entries;
const usedArtifactExceptions = new Set<string>();

// ---------------------------------------------------------------------------
// 1. links resolve
// ---------------------------------------------------------------------------
let linkCount = 0;
for (const doc of docs) {
  let match: RegExpExecArray | null;
  MD_LINK.lastIndex = 0;
  while ((match = MD_LINK.exec(doc.text))) {
    const raw = match[1]!;
    if (/^(https?:|mailto:|tel:|#|data:)/.test(raw)) continue;
    const withoutHash = raw.split('#')[0]!;
    if (!withoutHash) continue;
    linkCount++;

    // Reject machine-specific absolute paths (the class of bug that produced 28 dead links).
    if (/^[A-Za-z]:[\\/]/.test(withoutHash) || withoutHash.startsWith('file://')) {
      failures.push(`${doc.rel}: absolute machine path in link -> ${raw}`);
      continue;
    }
    if (withoutHash.startsWith('/')) {
      failures.push(`${doc.rel}: root-absolute link (not portable) -> ${raw}`);
      continue;
    }

    const target = resolve(dirname(doc.abs), decodeURIComponent(withoutHash));
    // A warm developer checkout must not certify links that disappear in CI.
    if (posix(relative(ROOT, target)).startsWith('.cache/')) {
      failures.push(`${doc.rel}: link targets untracked local cache -> ${raw}; record the local path as code and provide a rerun command`);
      continue;
    }
    if (!existsSync(target)) {
      const exception = artifactExceptions.find(value => value.source === doc.rel && value.target === posix(relative(ROOT, target)));
      const digest = createHash('sha256').update(readFileSync(doc.abs)).digest('hex');
      if (exception && doc.rel.startsWith('docs/verification/results/') && exception.sourceSha256 === digest
        && exception.owner && exception.reason && exception.exit && /^[a-f0-9]{64}$/.test(exception.targetSha256)
        && readFileSync(join(dirname(doc.abs), 'SHA256SUMS'), 'utf8').includes(`${exception.targetSha256}  ${posix(relative(dirname(doc.abs), target))}`)) {
        usedArtifactExceptions.add(exception.target);
        warnings.push(`${doc.rel}: registered unavailable historical artifact -> ${raw}; expected SHA256 ${exception.targetSha256}`);
      } else failures.push(`${doc.rel}: broken link -> ${raw}`);
    }
  }
}
for (const exception of artifactExceptions) if (!usedArtifactExceptions.has(exception.target)) failures.push(`Retire or review stale artifact exception: ${exception.target}`);

// ---------------------------------------------------------------------------
// 2. architecture documents declare rule-2 vocabulary
// ---------------------------------------------------------------------------
/**
 * A status *declaration*, not the word appearing in prose. Requires an explicit
 * `Status:` / `状态：` line (optionally Markdown-decorated) carrying one of the five words.
 * Matching bare words would pass documents that merely say "historical messages".
 */
const STATUS_LINE = /^[\s>*_-]*(?:\*\*)?\s*(?:status|状态)\s*(?:\*\*)?\s*[:：]\s*(.+)$/i;

for (const doc of docs) {
  if (!doc.rel.startsWith('docs/architecture/')) continue;
  const head = doc.lines.slice(0, STATUS_SCAN_LINES);
  const declarations = head
    .map((line) => STATUS_LINE.exec(line)?.[1] ?? null)
    .filter((v): v is string => v !== null);
  const declares = declarations.some((value) =>
    ARCHITECTURE_STATUS_WORDS.some((word) => new RegExp(`\\b${word}\\b`, 'i').test(value)),
  );
  if (!declares) {
    failures.push(
      `${doc.rel}: architecture document must declare one of ${ARCHITECTURE_STATUS_WORDS.join(' | ')} ` +
        `on an explicit \`Status:\` line in the first ${STATUS_SCAN_LINES} lines (maintenance rule 2)`,
    );
  }
}

// ---------------------------------------------------------------------------
// 3. every document is reachable from the docs/README.md index
//    (directly, or via a subdirectory README that indexes its own folder)
// ---------------------------------------------------------------------------
const indexDoc = docs.find((d) => d.abs === INDEX);
if (!indexDoc) {
  failures.push('docs/README.md is missing');
} else {
  const indexedDocs = docs.filter(doc => doc.rel.startsWith('docs/'));
  const byAbs = new Map(indexedDocs.map((d) => [d.abs, d]));
  const reached = new Set<string>([INDEX]);
  const queue: DocFile[] = [indexDoc];
  while (queue.length > 0) {
    const current = queue.shift()!;
    let match: RegExpExecArray | null;
    MD_LINK.lastIndex = 0;
    while ((match = MD_LINK.exec(current.text))) {
      const raw = match[1]!;
      if (/^(https?:|mailto:|#)/.test(raw)) continue;
      const withoutHash = raw.split('#')[0]!;
      if (!withoutHash) continue;
      const target = resolve(dirname(current.abs), decodeURIComponent(withoutHash));
      if (!byAbs.has(target) || reached.has(target)) continue;
      reached.add(target);
      queue.push(byAbs.get(target)!);
    }
  }
  for (const doc of indexedDocs) {
    if (reached.has(doc.abs)) continue;
    failures.push(`${doc.rel}: not reachable from docs/README.md`);
  }
}

// ---------------------------------------------------------------------------
// report
// ---------------------------------------------------------------------------
failures.push(...checkProductDocs(ROOT));
if (process.argv.includes('--changed')) {
  for (const target of changedProductDocs(ROOT)) warnings.push('Review affected documentation: ' + target);
}

if (process.argv.includes('--json')) {
  console.log(JSON.stringify({ documents: docs.length, links: linkCount, failures, warnings }, null, 2));
} else {
  console.log(`check:docs — ${docs.length} documents, ${linkCount} relative links checked.`);
  for (const w of warnings) console.warn(`  warn  ${w}`);
  if (failures.length > 0) {
    console.error(`\n${failures.length} documentation problem(s):`);
    for (const f of failures) console.error(`  - ${f}`);
    console.error('\nFix the documents, not this gate.');
  } else {
    console.log('Documentation gate OK.');
  }
}
if (failures.length) process.exitCode = 1;
