#!/usr/bin/env node
/*
 * Checks that this workspace is self-contained, so it can be copied into
 * another monorepo (e.g. backstage/community-plugins) as one directory.
 *
 * Default: a static check for references that point outside the workspace.
 * --full: also copies the workspace to a temp dir and runs install, tsc and
 * build there.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const SKIP = new Set([
  'node_modules',
  'dist',
  'dist-types',
  '.git',
  'coverage',
  'site',
  '.cache',
]);
const problems = [];

function walk(dir, onFile) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, onFile);
    else onFile(full);
  }
}

walk(root, file => {
  const rel = path.relative(root, file);
  if (path.basename(file) === 'package.json') {
    const pkg = JSON.parse(fs.readFileSync(file, 'utf8'));
    for (const field of [
      'dependencies',
      'devDependencies',
      'peerDependencies',
    ]) {
      for (const [name, spec] of Object.entries(pkg[field] ?? {})) {
        const m = /^(?:link|file|portal):(.*)$/.exec(String(spec));
        if (!m) continue;
        const target = path.resolve(path.dirname(file), m[1]);
        if (!target.startsWith(root)) {
          problems.push(
            `${rel}: ${field}.${name} points outside the workspace (${spec})`,
          );
        }
      }
    }
  }
  if (/\.(ts|tsx|js|json|ya?ml)$/.test(file)) {
    const text = fs.readFileSync(file, 'utf8');
    const re = /['"`]((?:\.\.\/)+[^'"`\s]*)['"`]/g;
    let m;
    while ((m = re.exec(text))) {
      const target = path.resolve(path.dirname(file), m[1]);
      if (!target.startsWith(root)) {
        problems.push(`${rel}: relative path "${m[1]}" escapes the workspace`);
      }
    }
  }
});

if (problems.length) {
  console.error(
    'Portability problems found:\n' + problems.map(p => `  - ${p}`).join('\n'),
  );
  process.exit(1);
}
console.log('Static portability check passed.');

if (process.argv.includes('--full')) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'techdocs-cms-port-'));
  const dest = path.join(tmp, 'techdocs-cms');
  fs.cpSync(root, dest, {
    recursive: true,
    filter: src => !SKIP.has(path.basename(src)),
  });
  const run = cmd => execSync(cmd, { cwd: dest, stdio: 'inherit' });
  run('yarn install');
  run('yarn tsc');
  run('yarn build:all');
  console.log(`Full portability check passed in ${dest}`);
}
