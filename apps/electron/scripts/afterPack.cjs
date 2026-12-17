/**
 * electron-builder afterPack hook
 *
 * Copies the pre-compiled macOS 26+ Liquid Glass icon (Assets.car) into the
 * app bundle. The Assets.car file is compiled locally using actool with the
 * macOS 26 SDK (not available in CI), then committed to the repo.
 *
 * To regenerate Assets.car after icon changes:
 *   cd apps/electron
 *   xcrun actool "resources/icon.icon" --compile "resources" \
 *     --app-icon AppIcon --minimum-deployment-target 26.0 \
 *     --platform macosx --output-partial-info-plist /dev/null
 *
 * For older macOS versions, the app falls back to icon.icns which is
 * included separately by electron-builder.
 */

const path = require('path');
const fs = require('fs');
const { packageSharp } = require('./package-sharp.cjs');

module.exports = async function afterPack(context) {
  // The packaged .app bundle is named after the product name, which comes from
  // phaneris.identity.json via identity.generated.yml. Ask electron-builder for
  // it rather than hardcoding it: a literal here silently stops matching the
  // moment the packaged name changes, and the Liquid Glass icon is then skipped
  // without failing the build.
  const productFilename = context.packager?.appInfo?.productFilename;
  const platform = context.electronPlatformName;
  const resources = platform === 'darwin'
    ? path.join(context.appOutDir, productFilename + '.app', 'Contents', 'Resources')
    : path.join(context.appOutDir, 'resources');
  // Same x64 and arm64 targets as beforePack.cjs.
  const arch = { 1: 'x64', 3: 'arm64' }[context.arch];
  if (!arch) throw new Error('Unsupported packaging architecture ' + context.arch);
  packageSharp(context.packager.projectDir, path.join(resources, 'app'), platform, arch);

  // Generic resource globs omit nested node_modules. Keep the complete,
  // version-checked ESM runtime outside resources/app on Windows x64 only.
  if (context.electronPlatformName === 'win32' && context.arch === 1) {
    const runtime = path.join(context.appOutDir, 'resources', 'computer-use');
    fs.cpSync(path.join(context.packager.projectDir, 'dist', 'computer-use'), runtime, { recursive: true });
    const native = path.join(runtime, 'node_modules', '@trycua', 'cua-driver-win32-x64-msvc');
    for (const entry of ['worker.mjs', 'WindowGuard.exe', 'integrity.json', 'NOTICE.txt']) {
      if (!fs.statSync(path.join(runtime, entry)).size) throw new Error('Incomplete window runtime');
    }
    for (const entry of ['cua_driver_sdk.dll', 'cua_driver_node_runtime.node']) {
      if (!fs.statSync(path.join(native, entry)).size) throw new Error('Incomplete window bindings');
    }
  }

  if (context.electronPlatformName !== 'win32') {
    const prebuilds = path.join(
      context.appOutDir,
      ...(context.electronPlatformName === 'darwin'
        ? [`${productFilename}.app`, 'Contents', 'Resources']
        : ['resources']),
      'app', 'node_modules', 'node-pty', 'prebuilds',
    );
    if (fs.existsSync(prebuilds)) {
      for (const entry of fs.readdirSync(prebuilds, { withFileTypes: true })) {
        const helper = path.join(prebuilds, entry.name, 'spawn-helper');
        if (entry.isDirectory() && fs.existsSync(helper)) fs.chmodSync(helper, 0o755);
      }
    }
  }

  // Only process macOS builds
  if (context.electronPlatformName !== 'darwin') {
    console.log('Skipping Liquid Glass icon (not macOS)');
    return;
  }

  if (!productFilename) {
    console.log('Warning: could not determine the packaged app bundle name; skipping Liquid Glass icon');
    return;
  }

  const appPath = context.appOutDir;
  const resourcesDir = path.join(appPath, `${productFilename}.app`, 'Contents', 'Resources');
  const precompiledAssets = path.join(context.packager.projectDir, 'resources', 'Assets.car');

  console.log(`afterPack: projectDir=${context.packager.projectDir}`);
  console.log(`afterPack: app bundle=${productFilename}.app`);
  console.log(`afterPack: looking for Assets.car at ${precompiledAssets}`);

  // Check if pre-compiled Assets.car exists
  if (!fs.existsSync(precompiledAssets)) {
    console.log('Warning: Pre-compiled Assets.car not found in resources/');
    console.log('The app will use the fallback icon.icns on all macOS versions');
    return;
  }

  // Copy pre-compiled Assets.car to the app bundle
  const destAssetsCar = path.join(resourcesDir, 'Assets.car');
  try {
    fs.copyFileSync(precompiledAssets, destAssetsCar);
    console.log(`Liquid Glass icon copied: ${destAssetsCar}`);
  } catch (err) {
    // Don't fail the build if Assets.car can't be copied - app will use fallback icon.icns
    console.log(`Warning: Could not copy Assets.car: ${err.message}`);
    console.log('The app will use the fallback icon.icns on all macOS versions');
  }
};
