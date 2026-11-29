#!/usr/bin/env node
// Runs Prettier over the repository's own files, so local untracked folders (notes, downloads,
// experiments) never fail `npm run format:check` or get rewritten by `npm run format`:
// - every file git tracks (what CI checks);
// - new files not yet added, when their top-level folder already holds tracked files (a new
//   `src/foo.ts` or `src/new-dir/` is checked; `other-resources/` or a loose root file is not).
// .gitignore and .prettierignore still apply. Outside a git checkout it falls back to `.`.
//
// Usage: node scripts/prettier-repo.mjs --check | --write

import { spawnSync, execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';

const mode = process.argv[2];
if (mode !== '--check' && mode !== '--write') {
  console.error('Usage: node scripts/prettier-repo.mjs --check | --write');
  process.exit(2);
}

const require = createRequire(import.meta.url);
const prettierPkg = require.resolve('prettier/package.json');
const prettierBin = path.join(path.dirname(prettierPkg), require(prettierPkg).bin);

function runPrettier(files) {
  const result = spawnSync(process.execPath, [prettierBin, mode, '--ignore-unknown', ...files], {
    stdio: 'inherit',
  });
  return result.status ?? 1;
}

function gitFiles(args) {
  return execFileSync('git', ['ls-files', '-z', ...args], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter(Boolean);
}

const topFolder = (file) => (file.includes('/') ? file.slice(0, file.indexOf('/')) : null);

let files;
try {
  const tracked = gitFiles([]).filter((f) => existsSync(f)); // skip files deleted but not yet staged
  const sourceFolders = new Set(tracked.map(topFolder).filter(Boolean));
  const added = gitFiles(['--others', '--exclude-standard']).filter((f) =>
    sourceFolders.has(topFolder(f)),
  );
  files = [...tracked, ...added];
} catch {
  process.exit(runPrettier(['.']));
}

// Keep each command line well under the Windows limit (~32 k characters).
const MAX_CHARS = 20000;
let status = 0;
let batch = [];
let length = 0;
for (const file of files) {
  if (batch.length && length + file.length + 1 > MAX_CHARS) {
    status = runPrettier(batch) || status;
    batch = [];
    length = 0;
  }
  batch.push(file);
  length += file.length + 1;
}
if (batch.length) status = runPrettier(batch) || status;
process.exit(status);
