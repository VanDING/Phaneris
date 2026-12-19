#!/usr/bin/env bun
/**
 * Build script for standalone Phaneris server.
 *
 * Assembles a self-contained distribution directory with all runtime
 * dependencies, resources, and platform-specific binaries.
 *
 * Usage:
 *   bun run scripts/build-server.ts
 *   bun run scripts/build-server.ts --platform=linux --arch=x64
 *   bun run scripts/build-server.ts --platform=linux --arch=arm64 --compress
 *
 * Options:
 *   --platform       Target platform: darwin, linux (default: current)
 *   --arch           Target architecture: x64, arm64 (default: current)
 *   --output         Output directory (default: dist/server)
 *   --stage-only     Assemble the runtime layout for a pre-provisioned host
 *   --compress       Create .tar.gz archive after assembly
 *   --skip-download  Skip Bun/uv downloads (use existing if present)
 *   --help           Show help
 */

process.on('uncaughtException', (error) => {
  console.error('\n  Build failed (uncaught):', error);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error('\n  Build failed (unhandled):', reason);
  process.exit(1);
});

import { build } from 'esbuild';
import { parseArgs } from 'util';
import { dirname, join, relative, resolve } from 'path';
import { fileURLToPath } from 'url';
import {
  existsSync,
  mkdirSync,
  rmSync,
  copyFileSync,
  cpSync,
  lstatSync,
  readdirSync,
  readFileSync,
  writeFileSync,
  chmodSync,
  symlinkSync,
} from 'fs';
import { $ } from 'bun';
import {
  type Platform,
  type Arch,
  type BuildConfig,
  BUN_VERSION,
  UV_VERSION,
  downloadBun,
  downloadUv,
  getPlatformKey,
} from './build/common';
import { copyServerRuntimeDeps, serverWorkspaces, type ServerTarget } from './build/server-runtime-deps';
import { buildOfficeTextWorker } from './build/office-text-worker';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------



interface ServerBuildConfig {
  platform: ServerTarget['platform'];
  arch: Arch;
  rootDir: string;
  electronDir: string;  // Source of resources
  outputDir: string;
  compress: boolean;
  skipDownload: boolean;
  version: string;
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function showHelp(): void {
  console.log(`
Standalone server build script for Phaneris

Usage:
  bun run scripts/build-server.ts [options]

Options:
  --platform=<platform>  Target platform: darwin, linux
                         (default: ${process.platform})
  --arch=<arch>          Target architecture: x64, arm64
                         (default: ${process.arch === 'arm64' ? 'arm64' : 'x64'})
  --output=<path>        Output directory (default: dist/server)
  --stage-only           Assemble for a pre-provisioned host (also supports win32)
  --compress             Create .tar.gz after assembly
  --skip-download        Reuse existing Bun/uv binaries
  --help                 Show this help message

Examples:
  # Build for current platform
  bun run scripts/build-server.ts

  # Build Linux x64 tarball
  bun run scripts/build-server.ts --platform=linux --arch=x64 --compress

  # Build Linux ARM64 tarball
  bun run scripts/build-server.ts --platform=linux --arch=arm64 --compress
`);
}

// ---------------------------------------------------------------------------
// Resource assembly
// ---------------------------------------------------------------------------

function assembleResources(config: ServerBuildConfig): void {
  const { electronDir, outputDir, platform, arch } = config;
  const srcResources = join(electronDir, 'resources');
  const destResources = join(outputDir, 'resources');

  // Packaged runtime resolution uses resources/pi-agent-server, including the
  // native codemode worker and its QuickJS WASM dependency.
  cpSync(join(config.rootDir, 'packages', 'pi-agent-server', 'dist'), join(destResources, 'pi-agent-server'), { recursive: true });

  console.log('  Copying docs, themes, permissions, tool-icons and licenses...');
  for (const dir of ['docs', 'themes', 'permissions', 'tool-icons', 'licenses']) {
    const src = join(srcResources, dir);
    if (existsSync(src)) {
      cpSync(src, join(destResources, dir), { recursive: true });
    }
  }

  // Config defaults
  const configDefaults = join(srcResources, 'config-defaults.json');
  if (existsSync(configDefaults)) {
    copyFileSync(configDefaults, join(destResources, 'config-defaults.json'));
  }

  // Python scripts (skip tests/)
  console.log('  Copying Python scripts...');
  const scriptsDir = join(srcResources, 'scripts');
  const destScripts = join(destResources, 'scripts');
  mkdirSync(destScripts, { recursive: true });
  if (existsSync(scriptsDir)) {
    for (const entry of readdirSync(scriptsDir)) {
      if (entry === 'tests') continue;
      const src = join(scriptsDir, entry);
      const stat = lstatSync(src);
      if (stat.isFile()) {
        copyFileSync(src, join(destScripts, entry));
      }
    }
  }

  // Shell wrappers for doc tools (not .cmd files — those are Windows-only)
  console.log('  Copying doc tool wrappers...');
  const binDir = join(destResources, 'bin');
  mkdirSync(binDir, { recursive: true });
  const srcBin = join(srcResources, 'bin');
  if (existsSync(srcBin)) {
    for (const entry of readdirSync(srcBin)) {
      const src = join(srcBin, entry);
      const stat = lstatSync(src);
      // Only copy files (not platform directories), skip .cmd
      if (stat.isFile() && !entry.endsWith('.cmd')) {
        copyFileSync(src, join(binDir, entry));
      }
    }
  }

}

// ---------------------------------------------------------------------------
// uv binary — download into output dir (not electron resources)
// ---------------------------------------------------------------------------

async function downloadUvForServer(config: ServerBuildConfig): Promise<void> {
  const { platform, arch, outputDir, skipDownload } = config;
  const uvDest = join(outputDir, 'resources', 'bin', 'uv');

  if (skipDownload && existsSync(uvDest)) {
    console.log('  uv already present, skipping download');
    return;
  }

  // Use common.ts downloadUv which writes to electronDir/resources/bin/{platform-arch}/
  // Then we'll copy the binary to our flat layout
  const platformKey = getPlatformKey(platform, arch);
  const electronUvPath = join(config.electronDir, 'resources', 'bin', platformKey, 'uv');

  // The shared helper checks the pinned version, not just file existence.
  const buildConfig: BuildConfig = {
    platform,
    arch,
    upload: false,
    uploadLatest: false,
    uploadScript: false,
    rootDir: config.rootDir,
    electronDir: config.electronDir,
  };
  await downloadUv(buildConfig);

  if (!existsSync(electronUvPath)) {
    throw new Error(`uv binary not found after download at ${electronUvPath}`);
  }

  // Flatten: copy to resources/bin/uv (no platform subdirectory in server dist)
  const binDir = join(outputDir, 'resources', 'bin');
  mkdirSync(binDir, { recursive: true });
  copyFileSync(electronUvPath, uvDest);
  await $`chmod +x ${uvDest}`.quiet();
  console.log(`  uv binary installed (${(lstatSync(uvDest).size / 1024 / 1024).toFixed(1)} MB)`);
}

// ---------------------------------------------------------------------------
// Bun runtime — download into output dir
// ---------------------------------------------------------------------------

async function downloadBunForServer(config: ServerBuildConfig): Promise<void> {
  const { platform, arch, outputDir, skipDownload } = config;
  const runtimeDir = join(outputDir, 'vendor', 'bun');
  const bunDest = join(runtimeDir, 'bun');

  if (skipDownload && existsSync(bunDest)) {
    console.log('  Bun already present, skipping download');
    return;
  }

  // Download to electron's vendor dir using shared helper, then copy
  const buildConfig: BuildConfig = {
    platform,
    arch,
    upload: false,
    uploadLatest: false,
    uploadScript: false,
    rootDir: config.rootDir,
    electronDir: config.electronDir,
  };
  await downloadBun(buildConfig);

  const electronBunPath = join(config.electronDir, 'vendor', 'bun', 'bun');
  if (!existsSync(electronBunPath)) {
    throw new Error(`Bun binary not found after download at ${electronBunPath}`);
  }

  mkdirSync(runtimeDir, { recursive: true });
  copyFileSync(electronBunPath, bunDest);
  await $`chmod +x ${bunDest}`.quiet();
  console.log(`  Bun runtime installed (${(lstatSync(bunDest).size / 1024 / 1024).toFixed(1)} MB)`);
}

function getDirSize(dir: string): number {
  let size = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isFile()) {
      size += lstatSync(fullPath).size;
    } else if (entry.isDirectory()) {
      size += getDirSize(fullPath);
    }
  }
  return size;
}

// ---------------------------------------------------------------------------
// Workspace packages
// ---------------------------------------------------------------------------

// Resolve the TypeScript graph once at build time instead of opening thousands
// of small dependency files on the first launch of a freshly extracted server.
async function buildServerHost({ rootDir, outputDir }: ServerBuildConfig): Promise<void> {
  await build({
    absWorkingDir: rootDir,
    entryPoints: ['packages/server/src/host.ts'],
    outfile: join(outputDir, 'packages/server/src/host.js'),
    platform: 'node', target: 'esnext', format: 'esm', conditions: ['bun'],
    bundle: true, minifyWhitespace: true, legalComments: 'eof',
    // Native assets and Pi's import.meta-relative providers need their package layout.
    external: ['bun:*', 'sharp', '@vscode/ripgrep', 'electron', 'better-sqlite3', 'heic-convert', '@earendil-works/*'],
    plugins: [{
      name: 'office-worker-location',
      setup(builder) {
        // Keep the loader next to its worker, including when launched outside the installation.
        builder.onResolve({ filter: /\/office-text$/ }, () => ({
          path: '../../server-core/src/services/office-text.ts', external: true,
        }));
      },
    }],
  });
}

function copyWorkspacePackages(config: ServerBuildConfig): void {
  const { rootDir, outputDir } = config;

  for (const pkg of serverWorkspaces) {
    const src = join(rootDir, 'packages', pkg);
    const dest = join(outputDir, 'packages', pkg);

    mkdirSync(dest, { recursive: true });

    // Copy package.json
    copyFileSync(join(src, 'package.json'), join(dest, 'package.json'));

    // Copy src/ directory
    const srcDir = join(src, 'src');
    if (existsSync(srcDir)) {
      cpSync(srcDir, join(dest, 'src'), {
        recursive: true,
        filter: entry => !(pkg === 'server' && entry === join(srcDir, 'host.ts')) && !/(?:^|[\\/])(?:__tests__|tests|__fixtures__)(?:[\\/]|$)|\.(?:test|spec|isolated)\.[cm]?[jt]sx?$/.test(relative(srcDir, entry)),
      });
    }

    if (pkg === 'messaging-whatsapp-worker') {
      mkdirSync(join(dest, 'dist'), { recursive: true });
      copyFileSync(join(src, 'dist', 'worker.cjs'), join(dest, 'dist', 'worker.cjs'));
    }
  }
}

// ---------------------------------------------------------------------------
// Root config files for workspace resolution
// ---------------------------------------------------------------------------

function createRootConfig(config: ServerBuildConfig): void {
  const { outputDir, version } = config;

  // Root package.json with workspaces (Bun resolves @phaneris/* through this)
  const rootPkg = {
    name: 'phaneris-server-dist',
    version,
    private: true,
    workspaces: ['packages/*'],
  };
  writeFileSync(join(outputDir, 'package.json'), JSON.stringify(rootPkg, null, 2) + '\n');

  // Root tsconfig.json for path resolution
  const rootTsconfig = {
    compilerOptions: {
      target: 'ESNext',
      module: 'ESNext',
      moduleResolution: 'bundler',
      paths: {
        '@phaneris/server-core/*': ['./packages/server-core/src/*'],
        '@phaneris/shared/*': ['./packages/shared/src/*'],
        '@phaneris/core/*': ['./packages/core/src/*'],
        '@phaneris/session-tools-core/*': ['./packages/session-tools-core/src/*'],
      },
    },
  };
  writeFileSync(join(outputDir, 'tsconfig.json'), JSON.stringify(rootTsconfig, null, 2) + '\n');

  // Create workspace symlinks in node_modules/@phaneris/
  // Bun needs these to resolve workspace package imports at runtime
  const scopeDir = join(outputDir, 'node_modules', '@phaneris');
  mkdirSync(scopeDir, { recursive: true });

  const packagesDir = join(outputDir, 'packages');
  if (existsSync(packagesDir)) {
    for (const pkg of readdirSync(packagesDir)) {
      const pkgJsonPath = join(packagesDir, pkg, 'package.json');
      if (!existsSync(pkgJsonPath)) continue;

      try {
        const pkgJson = JSON.parse(readFileSync(pkgJsonPath, 'utf-8'));
        const name: string = pkgJson.name || '';
        if (name.startsWith('@phaneris/')) {
          const shortName = name.replace('@phaneris/', '');
          const linkPath = join(scopeDir, shortName);
          const target = join('..', '..', 'packages', pkg);
          if (!existsSync(linkPath)) {
            symlinkSync(process.platform === 'win32' ? join(packagesDir, pkg) : target, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
            console.log(`  Symlink: ${name} -> packages/${pkg}`);
          }
        }
      } catch {
        // Skip if package.json is malformed
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Entry scripts
// ---------------------------------------------------------------------------

function createEntryScripts(config: ServerBuildConfig): void {
  const { outputDir } = config;
  const binDir = join(outputDir, 'bin');
  mkdirSync(binDir, { recursive: true });

  // bin/phaneris-server — main entry wrapper
  const phanerisServer = `#!/bin/sh
set -e

# Resolve the distribution root
SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$SCRIPT_DIR")"

# Set environment for resource resolution
export PHANERIS_BUNDLED_ASSETS_ROOT="$ROOT"
export PHANERIS_IS_PACKAGED=true
export PHANERIS_APP_ROOT="$ROOT"
export PHANERIS_RESOURCES_PATH="$ROOT/resources"

# CLI tools (doc tools use uv + Python scripts)
export PHANERIS_UV="$ROOT/resources/bin/uv"
export PHANERIS_SCRIPTS="$ROOT/resources/scripts"

# Prepend resource bin to PATH (makes doc tool wrappers available)
export PATH="$ROOT/resources/bin:$ROOT/vendor/bun:$PATH"

# Use bundled Bun runtime
exec "$ROOT/vendor/bun/bun" run "$ROOT/packages/server/src/index.ts" "$@"
`;
  writeFileSync(join(binDir, 'phaneris-server'), phanerisServer);

  // start.sh — convenience entry
  const startSh = `#!/bin/sh
# Phaneris Server — convenience entry point
DIR="$(cd "$(dirname "$0")" && pwd)"
exec "$DIR/bin/phaneris-server" "$@"
`;
  writeFileSync(join(outputDir, 'start.sh'), startSh);

  // install.sh — setup + optional systemd
  const installSh = `#!/bin/bash
set -euo pipefail

DIR="$(cd "$(dirname "$0")" && pwd)"

echo "=== Phaneris Server Setup ==="
echo ""

# Make binaries executable
chmod +x "$DIR/bin/phaneris-server" "$DIR/start.sh"
[ -f "$DIR/vendor/bun/bun" ] && chmod +x "$DIR/vendor/bun/bun"
[ -f "$DIR/resources/bin/uv" ] && chmod +x "$DIR/resources/bin/uv"

# Make doc tool wrappers executable
for wrapper in "$DIR/resources/bin/"*; do
  [ -f "$wrapper" ] && chmod +x "$wrapper"
done

echo "Binaries configured."

# Generate token if not set
if [ -z "\${PHANERIS_SERVER_TOKEN:-}" ]; then
  TOKEN=\$(openssl rand -hex 32)
  cat > "$DIR/.env" <<ENVFILE
PHANERIS_SERVER_TOKEN=$TOKEN

# TLS — uncomment and set paths to enable wss://
# PHANERIS_RPC_TLS_CERT=/path/to/cert.pem
# PHANERIS_RPC_TLS_KEY=/path/to/key.pem
# PHANERIS_RPC_TLS_CA=/path/to/ca.pem
ENVFILE
  echo ""
  echo "Generated server token (saved to $DIR/.env)"
else
  TOKEN="\$PHANERIS_SERVER_TOKEN"
  echo ""
  echo "Using PHANERIS_SERVER_TOKEN from environment."
fi

# Systemd installation
if [ "\${1:-}" = "--systemd" ]; then
  if [ "\$(id -u)" -ne 0 ]; then
    echo "Error: --systemd requires root. Run with sudo."
    exit 1
  fi

  SERVICE_USER="\${PHANERIS_USER:-\$(logname 2>/dev/null || echo phaneris)}"
  SERVICE_FILE="/etc/systemd/system/phaneris-server.service"

  cat > "$SERVICE_FILE" <<UNIT
[Unit]
Description=Phaneris Server
After=network.target

[Service]
Type=simple
User=$SERVICE_USER
WorkingDirectory=$DIR
EnvironmentFile=$DIR/.env
Environment=PHANERIS_RPC_HOST=127.0.0.1
Environment=PHANERIS_RPC_PORT=9100
ExecStart=$DIR/bin/phaneris-server
Restart=on-failure
RestartSec=5

[Install]
WantedBy=multi-user.target
UNIT

  systemctl daemon-reload
  systemctl enable phaneris-server

  echo ""
  echo "Systemd service installed."
  echo "  Start:   sudo systemctl start phaneris-server"
  echo "  Status:  sudo systemctl status phaneris-server"
  echo "  Logs:    journalctl -u phaneris-server -f"
  echo ""
  exit 0
fi

echo ""
echo "Quick start:"
echo "  PHANERIS_SERVER_TOKEN=$TOKEN $DIR/start.sh"
echo ""
echo "Or with systemd:"
echo "  sudo $DIR/install.sh --systemd"
echo ""
`;
  writeFileSync(join(outputDir, 'install.sh'), installSh);

  // Make scripts executable at build time
  for (const script of [
    join(binDir, 'phaneris-server'),
    join(outputDir, 'start.sh'),
    join(outputDir, 'install.sh'),
  ]) {
    chmodSync(script, 0o755);
  }
}

// ---------------------------------------------------------------------------
// Docker
// ---------------------------------------------------------------------------

function createDockerFiles(config: ServerBuildConfig): void {
  const { outputDir, version } = config;

  const dockerfile = `FROM oven/bun:${BUN_VERSION.replace('bun-v', '')}-slim

WORKDIR /app

# Copy pre-assembled server distribution
COPY . .

# Make binaries executable
RUN chmod +x bin/phaneris-server vendor/bun/bun resources/bin/uv && \\
    for f in resources/bin/*; do [ -f "$f" ] && chmod +x "$f"; done

ENV PHANERIS_IS_PACKAGED=true
ENV PHANERIS_BUNDLED_ASSETS_ROOT=/app
ENV PHANERIS_APP_ROOT=/app
ENV PHANERIS_RESOURCES_PATH=/app/resources
ENV PHANERIS_UV=/app/resources/bin/uv
ENV PHANERIS_SCRIPTS=/app/resources/scripts
ENV PHANERIS_RPC_HOST=0.0.0.0
ENV PHANERIS_RPC_PORT=9100
ENV PATH="/app/resources/bin:/app/vendor/bun:\${PATH}"

EXPOSE 9100

ENTRYPOINT ["/app/bin/phaneris-server"]
`;
  writeFileSync(join(outputDir, 'Dockerfile'), dockerfile);

  const dockerCompose = `version: "3.8"
services:
  phaneris-server:
    build: .
    ports:
      - "9100:9100"
    environment:
      - PHANERIS_SERVER_TOKEN=\${PHANERIS_SERVER_TOKEN:?Set PHANERIS_SERVER_TOKEN}
      - PHANERIS_RPC_PORT=9100
      # TLS — uncomment to enable wss://
      # - PHANERIS_RPC_TLS_CERT=/certs/cert.pem
      # - PHANERIS_RPC_TLS_KEY=/certs/key.pem
    volumes:
      - phaneris-data:/root/.phaneris
      # TLS — mount cert directory
      # - ./certs:/certs:ro
    restart: unless-stopped

volumes:
  phaneris-data:
`;
  writeFileSync(join(outputDir, 'docker-compose.yml'), dockerCompose);
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const { values } = parseArgs({
    args: process.argv.slice(2),
    options: {
      platform: { type: 'string', default: process.platform },
      arch: { type: 'string', default: process.arch === 'arm64' ? 'arm64' : 'x64' },
      output: { type: 'string', default: 'dist/server' },
      compress: { type: 'boolean', default: false },
      'skip-download': { type: 'boolean', default: false },
      'stage-only': { type: 'boolean', default: false },
      help: { type: 'boolean', default: false },
    },
    allowPositionals: true,
  });

  if (values.help) {
    showHelp();
    process.exit(0);
  }

  const platform = values.platform as ServerTarget['platform'];
  const stageOnly = values['stage-only'];
  if (platform !== 'darwin' && platform !== 'linux' && !(stageOnly && platform === 'win32')) {
    console.error(`Unsupported platform: ${platform}. Use darwin or linux.`);
    process.exit(1);
  }

  const arch = values.arch as Arch;
  if (arch !== 'x64' && arch !== 'arm64') {
    console.error(`Unsupported arch: ${arch}. Use x64 or arm64.`);
    process.exit(1);
  }

  const scriptDir = dirname(fileURLToPath(import.meta.url));
  const rootDir = dirname(scriptDir);
  const electronDir = join(rootDir, 'apps', 'electron');

  if (!existsSync(join(rootDir, 'package.json'))) {
    console.error('Must run from the repository root');
    process.exit(1);
  }

  // Read version from electron package.json
  const electronPkg = JSON.parse(readFileSync(join(electronDir, 'package.json'), 'utf-8'));
  const version: string = electronPkg.version;

  const outputDir = resolve(rootDir, values.output!);

  const config: ServerBuildConfig = {
    platform,
    arch,
    rootDir,
    electronDir,
    outputDir,
    compress: values.compress ?? false,
    skipDownload: values['skip-download'] ?? false,
    version,
  };

  console.log(`=== Building Phaneris Server ${version} for ${platform}-${arch} ===`);
  console.log(`  Output: ${outputDir}`);

  if (stageOnly && config.compress) throw new Error('--compress requires bundled runtimes');

  console.log('\nPreparing output directory...');
  if (existsSync(outputDir)) {
    rmSync(outputDir, { recursive: true, force: true });
  }
  mkdirSync(outputDir, { recursive: true });

  if (!stageOnly) {
    console.log('  Provisioning Bun and uv...');
    await downloadBunForServer(config);
    await downloadUvForServer(config);
  }

  console.log('  Building and staging server resources...');
  await $`bun run build:runtime`.cwd(rootDir);
  assembleResources(config);
  copyWorkspacePackages(config);
  await buildServerHost(config);
  await buildOfficeTextWorker(rootDir, join(outputDir, 'packages/server-core/src/services/office-text-worker.cjs'));

  const dependencies = copyServerRuntimeDeps(rootDir, outputDir, { platform, arch });
  createRootConfig(config);
  writeFileSync(join(outputDir, 'runtime-dependencies.json'), JSON.stringify({ target: { platform, arch }, dependencies }, null, 2) + '\n');
  console.log(`  Staged ${dependencies.length} runtime package paths`);

  if (!stageOnly) {
    createEntryScripts(config);
    createDockerFiles(config);
  }

  // Calculate total size
  const totalSize = getDirSize(outputDir);
  console.log(`\n  Assembly complete: ${(totalSize / 1024 / 1024).toFixed(0)} MB`);

  // Compress if requested
  if (config.compress) {
    const archiveName = `phaneris-server-${version}-${platform}-${arch}.tar.gz`;
    const archivePath = join(dirname(outputDir), archiveName);
    console.log(`\nCompressing to ${archiveName}...`);
    await $`tar -czf ${archivePath} -C ${outputDir} .`;
    const archiveSize = lstatSync(archivePath).size;
    console.log(`  Archive: ${(archiveSize / 1024 / 1024).toFixed(0)} MB`);
    console.log(`  Path: ${archivePath}`);
  }

  console.log('\n  Build completed successfully!');
  if (!stageOnly) console.log(`\nQuick start: PHANERIS_SERVER_TOKEN=<secret> ${outputDir}/start.sh`);
}

main();
