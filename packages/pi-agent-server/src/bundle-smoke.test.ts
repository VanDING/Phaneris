import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

/**
 * Smoke test against the BUILT single-file bundle, not the source tree.
 *
 * Two 0.12.1 release breakages were invisible to source-mode tests because they
 * only exist in the bundled artifact or in the exact server injection path:
 *   1. "No API key found for openai-codex" — api_key credential shipped for an
 *      OAuth-only provider (pi SDK ≥0.81 typed resolver).
 *   2. "OAuth auth derivation failed" — lazyOAuth's bundler-opaque dynamic
 *      import cannot resolve flow modules next to a single-file bundle.
 *
 * This drives dist/index.js over its JSONL protocol from a directory outside
 * the repo (so nothing resolves from node_modules) with a ChatGPT Plus-shaped
 * init, and asserts the prompt gets past credential resolution and OAuth
 * derivation all the way to request building. The fake token is deliberately
 * not a JWT: failing at accountId extraction is the deterministic, offline
 * proof that the whole auth pipeline upstream of the HTTP request works.
 *
 * Local contract: openai-codex is OAuth-only, so the credential arrives as
 * `type: 'oauth'` (see buildPiAuthCredential in packages/shared) — exactly what
 * this init message sends.
 */

const packageDir = dirname(import.meta.dir);
const bundlePath = join(packageDir, 'dist', 'index.js');
const blockNetworkPreloadPath = join(import.meta.dir, 'test-fixtures', 'block-network.ts');
const RUN_TIMEOUT_MS = 30_000;

let scratchDir: string;

/*
 * This hook builds the whole minified server bundle before any case runs, so it
 * needs the same budget the spawn below already declares (120 s) rather than
 * bun's 5 s default. Measured at ~1.4 s warm and ~3 s cold on a quiet Windows
 * box, but a cold `bun run` while the rest of the monorepo is building or
 * testing pushes it past 5 s — the hook is then killed mid-build and reports
 * "bundle build failed" for a build that never actually failed.
 */
beforeAll(() => {
  const build = spawnSync('bun', ['run', 'build'], { cwd: packageDir, stdio: 'pipe', timeout: 120_000 });
  if (build.status !== 0) {
    throw new Error(`bundle build failed: ${build.stderr?.toString() ?? build.stdout?.toString()}`);
  }
  scratchDir = mkdtempSync(join(tmpdir(), 'pi-bundle-smoke-'));
  mkdirSync(join(scratchDir, 'plans'), { recursive: true });
}, 120_000);

afterAll(() => {
  if (scratchDir) rmSync(scratchDir, { recursive: true, force: true });
});

/**
 * Build an allowlisted subprocess environment. Besides keeping the smoke test
 * independent of the developer machine, this prevents ambient provider keys,
 * auth files, custom base URLs, and proxy/routing variables from bypassing the
 * fake credential or escaping the explicit network guard.
 */
function createOfflineEnvironment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {
    HOME: scratchDir,
    USERPROFILE: scratchDir,
    XDG_CONFIG_HOME: scratchDir,
    TMPDIR: scratchDir,
    TEMP: scratchDir,
    TMP: scratchDir,
  };

  // Keep only variables required to launch Bun on each supported platform.
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'COMSPEC', 'PATHEXT'] as const) {
    if (process.env[key]) env[key] = process.env[key];
  }
  return env;
}

/** Spawn the bundle, send JSONL messages, and collect output until `done` matches or timeout. */
function driveBundle(messages: object[], done: (output: string) => boolean): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--preload', blockNetworkPreloadPath, bundlePath], {
      cwd: scratchDir,
      env: createOfflineEnvironment(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let output = '';
    let finishing = false;
    let finalError: Error | undefined;
    let killTimer: ReturnType<typeof setTimeout> | undefined;
    const finish = (error?: Error) => {
      if (finishing) return;
      finishing = true;
      finalError = error;
      clearTimeout(timer);
      child.kill();
      killTimer = setTimeout(() => {
        if (child.exitCode === null) child.kill('SIGKILL');
      }, 2000);
    };
    const timer = setTimeout(
      () => finish(new Error(`timed out waiting for terminal marker; output so far:\n${output.slice(-2000)}`)),
      RUN_TIMEOUT_MS,
    );
    const onData = (chunk: Buffer) => {
      output += chunk.toString();
      if (done(output)) finish();
    };
    child.stdout.on('data', onData);
    child.stderr.on('data', onData);
    child.on('error', (err) => finish(err));
    child.stdin.on('error', (err) => finish(err));
    child.on('close', () => {
      clearTimeout(timer);
      clearTimeout(killTimer);
      // The cwd is safe to remove only after the child and its pipes close.
      if (finalError) reject(finalError);
      else if (done(output)) resolve(output);
      else reject(new Error(`bundle exited early; output:\n${output.slice(-2000)}`));
    });
    for (const msg of messages) {
      child.stdin.write(`${JSON.stringify(msg)}\n`);
    }
  });
}

describe('pi-agent-server bundle', () => {
  it('fails startup when either packaged image resource is missing', () => {
    const incomplete = join(scratchDir, 'incomplete');
    mkdirSync(incomplete);
    const entry = join(incomplete, 'index.js');
    copyFileSync(bundlePath, entry);

    for (const asset of ['image-resize-worker.js', 'photon_rs_bg.wasm']) {
      const result = spawnSync(process.execPath, [entry], {
        cwd: scratchDir,
        env: createOfflineEnvironment(),
        encoding: 'utf8',
        timeout: 5000,
      });
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(`Missing Pi image resource: ${asset}`);
      copyFileSync(join(dirname(bundlePath), asset), join(incomplete, asset));
    }
  });

  it('resolves a ChatGPT Plus credential for Astra through the bundled auth pipeline offline', async () => {
    const output = await driveBundle(
      [
        {
          type: 'init',
          apiKey: '',
          model: 'pi/gpt-6-astra',
          cwd: scratchDir,
          thinkingLevel: 'off',
          workspaceRootPath: scratchDir,
          sessionId: 'bundle-smoke',
          sessionPath: scratchDir,
          workingDirectory: scratchDir,
          plansFolderPath: join(scratchDir, 'plans'),
          providerType: 'pi',
          authType: 'oauth',
          piAuth: { provider: 'openai-codex', credential: { type: 'oauth', access: 'fake-not-a-jwt', refresh: '', expires: Date.now() + 3_600_000 } },
        },
        { type: 'prompt', id: 'p1', message: 'hi', systemPrompt: 'You are a smoke test.' },
      ],
      // The non-JWT token must fail exactly at request-build accountId extraction —
      // any earlier failure is one of the auth-pipeline regressions this test pins.
      (out) => out.includes('Failed to extract accountId from token') ||
        out.includes('OFFLINE_FETCH_BLOCKED') ||
        out.includes('No API key found') ||
        out.includes('OAuth auth derivation failed'),
    );

    expect(output).not.toContain('No API key found');
    expect(output).not.toContain('OAuth auth derivation failed');
    expect(output).not.toContain('Cannot find module');
    expect(output).not.toContain('OFFLINE_FETCH_BLOCKED');
    expect(output).toContain('Failed to extract accountId from token');
  }, RUN_TIMEOUT_MS + 130_000);
});
