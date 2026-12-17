const fs = require('node:fs');
const path = require('node:path');

// main.cjs imports sharp at runtime. electron-builder deliberately excludes
// node_modules, so copy only sharp's runtime dependency tree for this target.
function packageSharp(projectDir, appDir, platform, arch) {
  const root = path.resolve(projectDir, '../..');
  const suffix = platform + '-' + arch;
  const native = ['@img/sharp-' + suffix];
  if (platform !== 'win32') native.push('@img/sharp-libvips-' + suffix);

  function copy(name, owner, target) {
    let from = owner;
    while (!fs.existsSync(path.join(from, 'node_modules', name, 'package.json'))) {
      if (from === root || from === path.dirname(from)) throw new Error('Missing Electron runtime dependency ' + name);
      from = path.dirname(from);
    }
    const source = path.join(from, 'node_modules', name);
    const destination = path.join(target, 'node_modules', name);
    const pkg = JSON.parse(fs.readFileSync(path.join(source, 'package.json'), 'utf8'));
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.cpSync(source, destination, {
      recursive: true, dereference: true,
      filter: entry => entry !== path.join(source, 'node_modules')
        && (name !== 'sharp' || !['src', 'install'].includes(path.relative(source, entry))),
    });
    for (const dep of Object.keys(pkg.dependencies ?? {})) {
      if (!pkg.optionalDependencies?.[dep]) copy(dep, source, destination);
    }
    if (name === 'sharp') {
      for (const dep of native) {
        if (!pkg.optionalDependencies?.[dep]) throw new Error('Unsupported sharp platform ' + suffix);
        copy(dep, source, destination);
      }
    }
  }
  copy('sharp', projectDir, appDir);
}

module.exports = { packageSharp };
