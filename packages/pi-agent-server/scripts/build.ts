import type { BunPlugin } from 'bun';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const sdkDist = dirname(fileURLToPath(import.meta.resolve('@earendil-works/pi-coding-agent')));
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const photonWasm = 'photon_rs_bg.wasm';
const resizeWorker = 'image-resize-worker.js';

// Pi's bundled image paths must be relative to the installed bundle. Its
// standalone executable has other fallbacks that do not apply to this layout.
const imageRewrites = [
  {
    filter: /[\\/]dist[\\/]utils[\\/]image-resize\.js$/,
    from: 'resizeImageInWorker("./src/utils/image-resize-worker.ts",',
    to: 'resizeImageInWorker(new URL("./image-resize-worker.js", import.meta.url),',
  },
  {
    filter: /[\\/]dist[\\/]utils[\\/]photon\.js$/,
    from: /    const execDir = path\.dirname\(process\.execPath\);\s+return \[[\s\S]+?\];/,
    to: '    return [path.join(path.dirname(fileURLToPath(import.meta.url)), WASM_FILENAME)];',
  },
  {
    filter: /[\\/]photon-node[\\/]photon_rs\.js$/,
    from: "require('path').join(__dirname, 'photon_rs_bg.wasm')",
    to: "require('path').join(import.meta.dir, 'photon_rs_bg.wasm')",
  },
];

async function build(entry: string, name: string, rewriteImages: boolean) {
  const applied = new Set<RegExp>();
  const plugin: BunPlugin = {
    name: 'pi-image-assets',
    setup(builder) {
      for (const { filter, from, to } of imageRewrites) {
        builder.onLoad({ filter }, ({ path }) => {
          const original = readFileSync(path, 'utf8');
          const contents = original.replace(from, to);
          if (original === contents) throw new Error(`Pi image asset path changed in ${path}`);
          applied.add(filter);
          return { contents, loader: 'js' };
        });
      }
    },
  };
  const result = await Bun.build({
    entrypoints: [entry],
    outdir: dist,
    naming: name,
    target: 'bun',
    format: 'esm',
    minify: true,
    external: ['koffi'],
    plugins: rewriteImages ? [plugin] : [],
  });
  if (!result.success) throw new AggregateError(result.logs, `Failed to build Pi ${name}`);
  if (rewriteImages) {
    const requiredRewrites = name === resizeWorker ? imageRewrites.slice(1) : imageRewrites;
    if (requiredRewrites.some(({ filter }) => !applied.has(filter))) {
      throw new Error(`Pi image asset rewrite did not match while building ${name}`);
    }
  }
}

await build(join(import.meta.dir, '../src/index.ts'), 'bundle.js', true);
await build(join(sdkDist, 'utils', resizeWorker), resizeWorker, true);
await build(join(sdkDist, 'extensions/codemode/worker.js'), 'worker.js', false);

const photonDir = dirname(Bun.resolveSync('@silvia-odwyer/photon-node', sdkDist));
copyFileSync(join(photonDir, photonWasm), join(dist, photonWasm));

// Keep the executed entry separate from the SDK bundle's CLI entry guards.
await Bun.write(join(dist, 'index.js'), `
for (const asset of ${JSON.stringify([resizeWorker, photonWasm])}) {
  if (!(await Bun.file(new URL(asset, import.meta.url)).exists())) {
    throw new Error("Missing Pi image resource: " + asset);
  }
}
await import("./bundle.js");
`);

const wasmDir = join(dist, 'node_modules/quickjs-wasi');
mkdirSync(wasmDir, { recursive: true });
copyFileSync(fileURLToPath(import.meta.resolve('quickjs-wasi/quickjs.wasm')), join(wasmDir, 'quickjs.wasm'));
await Bun.write(join(wasmDir, 'package.json'), JSON.stringify({ name: 'quickjs-wasi', private: true, exports: { './quickjs.wasm': './quickjs.wasm' } }));
