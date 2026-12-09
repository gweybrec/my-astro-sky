// The local copy of the three mockup canvases (Claude Design), in `.boards/<canvas>/` (git-ignored), which the journeys
// compare the apps with (`npm run journeys -- phone --boards phone`). Nothing here reaches Claude Design: Claude
// fetches the canvas through its artifacts tools, and this script keeps the copy in step with what was fetched.
//
// Refreshing a copy, before a comparison run (Claude, through the claude-artifacts tools):
//   1. `list_files` of the canvas (slug below); save its answer to a file.
//   2. `node scripts/boards-copy.mjs plan <canvas> <answer file>`: the batches of paths whose fingerprint changed.
//   3. `read_file` with each batch as `paths`; the files are saved under one folder (the artifact's id).
//   4. `node scripts/boards-copy.mjs take <canvas> <answer file> <that folder>`: copies them in (each checked against
//      its fingerprint), removes the files the canvas no longer has, writes `.boards/<canvas>/version.json`.
// `node scripts/boards-copy.mjs status` prints each copy's canvas version and when it was taken.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BOARDS_DIR = path.join(repo, '.boards');

/** The three canvases: the name of their copy, and the artifact the tools read. */
export const CANVASES = {
  phone: { slug: '5d0bc634-5ab4-4cec-82ab-10980c39be97', what: 'phone, portrait' },
  landscape: { slug: '2zqLCELz9HtXs1TUhWfnxc', what: 'phone, landscape' },
  desktop: { slug: 'AiWLk7YyCqzdh8efGQ6feU', what: 'desktop' },
};

// The boards' own files: the canvas's `project/` folder (pages, canvas.json, the design system's styles). The files of
// the artifact type (its editor) are not boards.
const isBoardFile = (file) => file.path.startsWith('project/') && !file.of_type && file.sha256;

// A batch `read_file` accepts: at most 32 paths and 4 MiB.
const BATCH_FILES = 32;
const BATCH_BYTES = 4 * 1024 * 1024;

/** The answer of `list_files`, read from the file it was saved to (any text before the JSON is left out). */
export function readListing(file) {
  const text = fs.readFileSync(file, 'utf8');
  const listing = JSON.parse(text.slice(text.indexOf('{')));
  if (!Array.isArray(listing.files) || !listing.version)
    throw new Error(`${file}: not an answer of list_files`);
  return listing;
}

/** What the copy of `canvas` holds: its version file, or null when there is no copy. */
export function readCopy(canvas, root = BOARDS_DIR) {
  const file = path.join(root, canvas, 'version.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
}

/** The batches of board files to fetch: the ones the copy lacks or holds with another fingerprint. */
export function plan(listing, copy) {
  const held = copy?.files ?? {};
  const batches = [];
  let batch = [];
  let bytes = 0;
  for (const file of listing.files.filter(isBoardFile)) {
    if (held[file.path] === file.sha256) continue;
    if (batch.length && (batch.length === BATCH_FILES || bytes + file.size > BATCH_BYTES)) {
      batches.push(batch);
      batch = [];
      bytes = 0;
    }
    batch.push(file.path);
    bytes += file.size;
  }
  if (batch.length) batches.push(batch);
  return batches;
}

const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');

/**
 * Brings the copy of `canvas` in step with `listing`: the changed files from `fetched` (the folder `read_file` saved
 * them in, by their path), each checked against its fingerprint; the files no longer listed removed. Returns what it did.
 */
export function take(canvas, listing, fetched, root = BOARDS_DIR) {
  const dir = path.join(root, canvas);
  const copy = readCopy(canvas, root);
  const held = copy?.files ?? {};
  const files = {};
  const copied = [];
  for (const file of listing.files.filter(isBoardFile)) {
    files[file.path] = file.sha256;
    const target = path.join(dir, file.path);
    if (held[file.path] === file.sha256 && fs.existsSync(target)) continue;
    const source = path.join(fetched, file.path);
    if (!fs.existsSync(source)) throw new Error(`${file.path} was not fetched (in ${fetched})`);
    if (sha256(source) !== file.sha256)
      throw new Error(`${file.path}: the fetched file is not the one listed (fingerprint differs)`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(source, target);
    copied.push(file.path);
  }
  const removed = Object.keys(held).filter((p) => !(p in files));
  for (const p of removed) fs.rmSync(path.join(dir, p), { force: true });
  const version = {
    canvas,
    slug: CANVASES[canvas]?.slug,
    version: listing.version,
    taken: new Date().toISOString(),
    files,
  };
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'version.json'), JSON.stringify(version, null, 1));
  return { copied, removed, version: listing.version };
}

/** One line per copy: its canvas, version and when it was taken. */
export function status() {
  return Object.entries(CANVASES).map(([canvas, { what }]) => {
    const copy = readCopy(canvas);
    return copy
      ? `${canvas} (${what}): version ${copy.version}, taken ${copy.taken}, ${Object.keys(copy.files).length} files`
      : `${canvas} (${what}): no copy`;
  });
}

const canvasNamed = (name) => {
  if (!(name in CANVASES))
    throw new Error(`No canvas "${name}": ${Object.keys(CANVASES).join(', ')}`);
  return name;
};

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, name, listingFile, fetched] = process.argv.slice(2);
  try {
    if (command === 'plan') {
      const canvas = canvasNamed(name);
      console.log(JSON.stringify(plan(readListing(listingFile), readCopy(canvas)), null, 1));
    } else if (command === 'take') {
      const canvas = canvasNamed(name);
      const done = take(canvas, readListing(listingFile), fetched);
      console.log(
        `${canvas}: version ${done.version}, ${done.copied.length} files copied, ${done.removed.length} removed`,
      );
    } else if (command === 'status') console.log(status().join('\n'));
    else {
      console.error(
        'node scripts/boards-copy.mjs plan|take <canvas> <list_files answer> [fetched folder] | status',
      );
      process.exitCode = 2;
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
