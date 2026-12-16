/**
 * Cross-platform main process build script
 * Loads .env and passes OAuth defines to esbuild
 */

import { spawn } from "bun";
import * as esbuild from "esbuild";
import { buildOfficeTextWorker } from "./build/office-text-worker";
import { buildComputerUse } from "./build/computer-use";
import { existsSync, readFileSync, statSync, mkdirSync, copyFileSync, rmSync, cpSync } from "fs";
import { join } from "path";

const ROOT_DIR = join(import.meta.dir, "..");
const DIST_DIR = join(ROOT_DIR, "apps/electron/dist");
const OUTPUT_FILE = join(DIST_DIR, "main.cjs");
const MERMAID_OUTPUT = "mermaid-validator.mjs";
const OFFICE_OUTPUT = "office-text-worker.cjs";
const messagingCompanions = [
  { dependency: "@larksuiteoapi/node-sdk", output: "messaging-lark.mjs", exports: "Client, WSClient, EventDispatcher, Domain, LoggerLevel" },
  { dependency: "@wecom/aibot-node-sdk", output: "messaging-wecom.mjs", exports: "default, WsCmd" },
  { dependency: "grammy", output: "messaging-telegram.mjs", exports: "Bot, InputFile" },
];
const INTERCEPTOR_SOURCE = join(ROOT_DIR, "packages/shared/src/unified-network-interceptor.ts");
const INTERCEPTOR_OUTPUT = join(DIST_DIR, "interceptor.cjs");
const SESSION_TOOLS_CORE_DIR = join(ROOT_DIR, "packages/session-tools-core");
const PI_AGENT_SERVER_DIR = join(ROOT_DIR, "packages/pi-agent-server");
const PI_AGENT_SERVER_OUTPUT = join(PI_AGENT_SERVER_DIR, "dist/index.js");
const PI_AGENT_SERVER_BUNDLE = join(PI_AGENT_SERVER_DIR, "dist/bundle.js");
const WA_WORKER_DIR = join(ROOT_DIR, "packages/messaging-whatsapp-worker");
const WA_WORKER_SOURCE = join(WA_WORKER_DIR, "src/worker.ts");
const WA_WORKER_OUTPUT = join(WA_WORKER_DIR, "dist/worker.cjs");

// Load .env file if it exists
function loadEnvFile(): void {
  const envPath = join(ROOT_DIR, ".env");
  if (existsSync(envPath)) {
    const content = readFileSync(envPath, "utf-8");
    for (const line of content.split("\n")) {
      const trimmed = line.trim();
      if (trimmed && !trimmed.startsWith("#")) {
        const eqIndex = trimmed.indexOf("=");
        if (eqIndex > 0) {
          const key = trimmed.slice(0, eqIndex).trim();
          let value = trimmed.slice(eqIndex + 1).trim();
          if ((value.startsWith('"') && value.endsWith('"')) ||
              (value.startsWith("'") && value.endsWith("'"))) {
            value = value.slice(1, -1);
          }
          process.env[key] = value;
        }
      }
    }
  }
}

function getBuildDefines(): Record<string, string> {
  const definedVars = [
    "SLACK_OAUTH_CLIENT_ID",
    "SLACK_OAUTH_CLIENT_SECRET",
    "MICROSOFT_OAUTH_CLIENT_ID",
    "MICROSOFT_OAUTH_CLIENT_SECRET",
    "SENTRY_ELECTRON_INGEST_URL",
    "PHANERIS_DEV_RUNTIME",
  ];

  const defines: Record<string, string> = {};
  for (const varName of definedVars) {
    const value = process.env[varName] || "";
    // JSON.stringify renders the value as a string literal, not an identifier.
    defines[`process.env.${varName}`] = JSON.stringify(value);
  }
  return defines;
}

// Verify a JavaScript file is syntactically valid
async function verifyJsFile(filePath: string): Promise<{ valid: boolean; error?: string }> {
  if (!existsSync(filePath)) {
    return { valid: false, error: "File does not exist" };
  }

  const stats = statSync(filePath);
  if (stats.size === 0) {
    return { valid: false, error: "File is empty" };
  }

  const proc = spawn({
    cmd: ["node", "--check", filePath],
    stdout: "pipe",
    stderr: "pipe",
  });

  const stderr = await new Response(proc.stderr).text();
  const exitCode = await proc.exited;

  if (exitCode !== 0) {
    return { valid: false, error: stderr || "Syntax error" };
  }

  return { valid: true };
}

// Verify Session Tools Core package exists (raw TypeScript, bundled by consumers)
// No build step needed - it exports TypeScript directly like other packages
function verifySessionToolsCore(): void {
  console.log("🔍 Verifying Session Tools Core...");

  // Verify source exists
  const sourceFile = join(SESSION_TOOLS_CORE_DIR, "src/index.ts");
  if (!existsSync(sourceFile)) {
    console.error("❌ Session tools core source not found at", sourceFile);
    process.exit(1);
  }

  console.log("✅ Session tools core verified");
}

// Build the unified network interceptor (bundled CJS loaded via --require into Node-based SDK subprocesses)
async function buildInterceptor(): Promise<void> {
  console.log("🔌 Building unified network interceptor...");

  const proc = spawn({
    cmd: [
      "bun", "run", "esbuild",
      INTERCEPTOR_SOURCE,
      "--bundle",
      "--platform=node",
      "--format=cjs",
      `--outfile=${INTERCEPTOR_OUTPUT}`,
      '--minify',
    ],
    cwd: ROOT_DIR,
    stdout: "inherit",
    stderr: "inherit",
  });

  const exitCode = await proc.exited;

  if (exitCode !== 0) {
    console.error("❌ Interceptor build failed with exit code", exitCode);
    process.exit(exitCode);
  }

  if (!existsSync(INTERCEPTOR_OUTPUT)) {
    console.error("❌ Interceptor output not found at", INTERCEPTOR_OUTPUT);
    process.exit(1);
  }

  console.log("✅ Interceptor built successfully");
}

// Build the Pi Agent Server (subprocess for Pi SDK sessions)
// Optional: skips if package directory is missing (e.g., not synced to OSS).
async function buildPiAgentServer(): Promise<void> {
  if (!existsSync(join(PI_AGENT_SERVER_DIR, "src"))) {
    console.log("⏭️  Pi agent server skipped (package not found)");
    return;
  }

  console.log("🥧 Building Pi Agent Server...");

  // Ensure dist directory exists
  const distDir = join(PI_AGENT_SERVER_DIR, "dist");
  if (!existsSync(distDir)) {
    mkdirSync(distDir, { recursive: true });
  }

  // Package build script emits dist/bundle.js (SDK) + thin dist/index.js
  // launcher. Direct single-file bundles trip Pi 0.85+ entry guards.
  const proc = spawn({
    cmd: ["bun", "run", "build"],
    cwd: PI_AGENT_SERVER_DIR,
    stdout: "inherit",
    stderr: "inherit",
  });

  const exitCode = await proc.exited;

  if (exitCode !== 0) {
    console.error("❌ Pi agent server build failed with exit code", exitCode);
    process.exit(exitCode);
  }

  // Verify outputs exist (launcher + bundle)
  if (!existsSync(PI_AGENT_SERVER_OUTPUT) || !existsSync(PI_AGENT_SERVER_BUNDLE)) {
    console.error("❌ Pi agent server output not found at", PI_AGENT_SERVER_OUTPUT, "or", PI_AGENT_SERVER_BUNDLE);
    process.exit(1);
  }

  console.log("✅ Pi agent server built successfully");

  // Copy to Electron resources so it gets picked up by electron:build:resources
  const resourcesDest = join(ROOT_DIR, "apps", "electron", "resources", "pi-agent-server");
  mkdirSync(resourcesDest, { recursive: true });

  // Remove stale legacy artifacts from earlier build layouts so they don't
  // ship inside the asar/extraResources. electron-builder packages the
  // extraResources entry from dist/resources/pi-agent-server (populated by
  // copy-assets.ts, which merges without cleaning), so BOTH the source and
  // the staged dist copy must be purged.
  const staleArtifacts = ["index.js.fork"];
  for (const root of [resourcesDest, join(ROOT_DIR, "apps", "electron", "dist", "resources", "pi-agent-server")]) {
    for (const stale of staleArtifacts) {
      const stalePath = join(root, stale);
      if (existsSync(stalePath)) {
        rmSync(stalePath);
        console.log(`  Removed stale artifact: ${stalePath.replace(`${ROOT_DIR}/`, "")}`);
      }
    }
  }

  copyFileSync(PI_AGENT_SERVER_OUTPUT, join(resourcesDest, "index.js"));
  console.log("  → Copied to resources/pi-agent-server/index.js");
  copyFileSync(PI_AGENT_SERVER_BUNDLE, join(resourcesDest, "bundle.js"));
  copyFileSync(join(PI_AGENT_SERVER_DIR, 'dist/worker.js'), join(resourcesDest, 'worker.js'));
  for (const asset of ['image-resize-worker.js', 'photon_rs_bg.wasm']) {
    copyFileSync(join(PI_AGENT_SERVER_DIR, 'dist', asset), join(resourcesDest, asset));
  }
  cpSync(join(PI_AGENT_SERVER_DIR, 'dist/node_modules/quickjs-wasi'), join(resourcesDest, 'node_modules/quickjs-wasi'), { recursive: true });
  console.log("  → Copied to resources/pi-agent-server/bundle.js");
}

// Build the WhatsApp worker (Baileys-backed subprocess spawned by WhatsAppAdapter)
async function buildWhatsAppWorker(): Promise<void> {
  if (!existsSync(WA_WORKER_SOURCE)) {
    console.log("⏭️  WhatsApp worker skipped (package not found)");
    return;
  }

  console.log("📨 Building WhatsApp worker...");

  const proc = spawn({
    cmd: ["bun", "run", "build:wa-worker"],
    cwd: ROOT_DIR,
    stdout: "inherit",
    stderr: "inherit",
  });

  const exitCode = await proc.exited;
  if (exitCode !== 0) {
    console.error("❌ WhatsApp worker build failed with exit code", exitCode);
    process.exit(exitCode);
  }

  if (!existsSync(WA_WORKER_OUTPUT)) {
    console.error("❌ WhatsApp worker output not found at", WA_WORKER_OUTPUT);
    process.exit(1);
  }

  console.log("✅ WhatsApp worker built successfully");
}

async function main(): Promise<void> {
  loadEnvFile();

  // Ensure dist directory exists
  if (!existsSync(DIST_DIR)) {
    mkdirSync(DIST_DIR, { recursive: true });
  }

  // Verify session tools core exists (shared utilities for session-scoped tools)
  verifySessionToolsCore();

  // Build Pi agent server (subprocess for Pi SDK sessions)
  await buildPiAgentServer();

  // Build unified network interceptor (CJS bundle for Node.js --require)
  await buildInterceptor();

  // Build WhatsApp worker (Baileys subprocess — optional package)
  await buildWhatsAppWorker();

  const buildDefines = getBuildDefines();

  console.log("🔨 Building main process...");

  // Use the esbuild JS API (not the CLI): bun 1.4 refuses to pass arguments
  // containing cmd.exe special characters to .cmd shims, which the quoted
  // --define values triggered on Windows.
  try {
    // CJS bundling would inline the dynamically imported layout engine into
    // startup. Ship a self-contained ESM companion under the same dist directory.
    await esbuild.build({
      stdin: {
        contents: 'export { renderMermaidSVG } from "beautiful-mermaid";',
        resolveDir: ROOT_DIR,
      },
      outfile: join(DIST_DIR, MERMAID_OUTPUT),
      bundle: true,
      platform: "node",
      format: "esm",
      minify: true,
      logLevel: "warning",
    });
    await buildOfficeTextWorker(ROOT_DIR, join(DIST_DIR, OFFICE_OUTPUT));
    await buildComputerUse(ROOT_DIR);
    for (const { dependency, output, exports } of messagingCompanions) {
      await esbuild.build({
        stdin: { contents: "export { " + exports + " } from " + JSON.stringify(dependency), resolveDir: ROOT_DIR },
        outfile: join(DIST_DIR, output),
        bundle: true, platform: "node", target: "node24", format: "esm", minify: true,
        banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url); const __dirname = import.meta.dirname; const __filename = import.meta.filename;' },
        // Use a matching fetch and AbortSignal implementation in grammY.
        alias: {
          "node-fetch": join(ROOT_DIR, "apps/electron/src/main/shims/node-fetch.cjs"),
          "abort-controller": join(ROOT_DIR, "apps/electron/src/main/shims/abort-controller.cjs"),
        },
      });
    }
    await esbuild.build({
      entryPoints: [join(ROOT_DIR, "apps/electron/src/main/workspace-resources-worker.ts")],
      outfile: join(DIST_DIR, "workspace-resources-worker.cjs"),
      bundle: true, platform: "node", format: "cjs", minify: true,
    });
    await esbuild.build({
      entryPoints: ["packages/server-core/src/resident-assistant/history-worker.ts"],
      outfile: join(DIST_DIR, "assistant-history-worker.cjs"),
      bundle: true, platform: "node", format: "cjs", minify: true,
    });
    await esbuild.build({
      entryPoints: ["apps/electron/src/main/index.ts"],
      bundle: true,
      platform: "node",
      format: "cjs",
      // Production bundle: minified main stays fully self-contained but is
      // ~55% smaller to parse at every app start. Source maps remain disabled.
      minify: true,
      outfile: "apps/electron/dist/main.cjs",
      // unzipper loads this optional peer only from Open.s3_v3(). Local archive
      // extraction never uses it; keep the inactive adapter out of our bundle.
      // heic-convert carries libheif-js (~1.2 MB of wasm-backed decoder) and is
      // only ever reached through a dynamic import when a HEIC/HEIF attachment
      // actually arrives. Inlining it would put a decoder nobody has loaded yet
      // into every app start and blow the main.cjs regression budget, so it is
      // required from node_modules at runtime (declared in apps/electron).
      external: ["electron", "@aws-sdk/client-s3", "heic-convert", "sharp"],
      plugins: [{
        name: "runtime-companions",
        setup(build) {
          build.onResolve({ filter: /^beautiful-mermaid$/ }, () => ({ path: "./" + MERMAID_OUTPUT, external: true }));
          build.onResolve({ filter: /^(?:@larksuiteoapi\/node-sdk|@wecom\/aibot-node-sdk|grammy)$/ }, ({ path }) => {
            const companion = messagingCompanions.find(item => item.dependency === path)!;
            return { path: "./" + companion.output, external: true };
          });
        },
      }],
      define: buildDefines,
      logLevel: "warning",
    });
  } catch (err) {
    console.error("❌ esbuild failed:", (err as Error).message);
    process.exit(1);
  }

  // Verify the output
  console.log("🔍 Verifying build output...");
  const companionFiles = [MERMAID_OUTPUT, OFFICE_OUTPUT, "assistant-history-worker.cjs", "workspace-resources-worker.cjs", ...messagingCompanions.map(item => item.output)];
  for (const file of [OUTPUT_FILE, ...companionFiles.map(file => join(DIST_DIR, file))]) {
    const verification = await verifyJsFile(file);
    if (!verification.valid) {
      console.error("Build verification failed:", verification.error);
      process.exit(1);
    }
  }

  console.log("✅ Build complete and verified");
  process.exit(0);
}

main();
