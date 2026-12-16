#!/usr/bin/env bun
/**
 * Validate a staged Electron build before `electron:build` / electron-builder
 * consumes it. Catches the silent failure mode where copy steps are skipped
 * and the packaged app starts without the renderer, preload, Pi subprocess, or
 * bundled resources.
 */
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { BUILTIN_THEMES } from '../../../packages/shared/src/config/theme';

const DIST = join(import.meta.dir, '..', 'dist');

const required = [
  ...(process.platform === 'win32' && process.arch === 'x64' ? [
    'computer-use/worker.mjs', 'computer-use/WindowGuard.exe', 'computer-use/NOTICE.txt', 'computer-use/integrity.json',
    'computer-use/node_modules/@trycua/cua-driver-win32-x64-msvc/cua_driver_sdk.dll',
    'computer-use/node_modules/@trycua/cua-driver-win32-x64-msvc/cua_driver_node_runtime.node',
  ] : []),
  'main.cjs',
  'assistant-history-worker.cjs',
  'workspace-resources-worker.cjs',
  'office-text-worker.cjs',
  'messaging-lark.mjs',
  'messaging-wecom.mjs',
  'messaging-telegram.mjs',
  'bootstrap-preload.cjs',
  'browser-toolbar-preload.cjs',
  'interceptor.cjs',
  'renderer/index.html',
  // The main process sets this as the macOS Dock icon; without it the app runs
  // with no Dock icon at all rather than a wrong-sized one.
  'resources/icon-macos.png',
  'resources/pi-agent-server/index.js',
  'resources/pi-agent-server/bundle.js',
  'resources/pi-agent-server/worker.js',
  'resources/pi-agent-server/node_modules/quickjs-wasi/quickjs.wasm',
  'resources/pi-agent-server/node_modules/quickjs-wasi/package.json',
  ...Object.keys(BUILTIN_THEMES).map(id => `resources/themes/${id}.json`),
  'resources/docs',
];

const missing = required.filter((relative) => !existsSync(join(DIST, relative)));
if (missing.length > 0) {
  console.error('Electron build validation failed. Missing artifacts:');
  for (const item of missing) console.error(`  - dist/${item}`);
  console.error('\nRun `bun run electron:build` from the repository root and retry.');
  process.exit(1);
}

// A zero-byte artifact is just as broken as a missing one.
const empty = required.filter((relative) => {
  const path = join(DIST, relative);
  return existsSync(path) && statSync(path).isFile() && statSync(path).size === 0;
});
if (empty.length > 0) {
  console.error('Electron build validation failed. Empty artifacts:');
  for (const item of empty) console.error(`  - dist/${item}`);
  process.exit(1);
}

console.log(`Electron build validation OK (${required.length} artifacts)`);
