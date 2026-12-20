// The app and its boards as they were before a change, kept in `.boards/changes/` (git-ignored): the sources of a
// commit, what each screen showed then, the boards at the last commit accepted. A screen nothing changed on since an
// older commit keeps its recording: only what changed is recorded again.
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { sourceGraph, textsIn } from './affected.mjs';
import { faultsOf, namesDrawn } from './change.mjs';
import { validateMap } from './map.mjs';
import { createInputs } from './readings.mjs';
import { repo } from './start.mjs';
import { settle } from './steps.mjs';

const hash = (text) => crypto.createHash('sha256').update(text).digest('hex').slice(0, 16);
const PARTS =
  /^(src|packages|public|resources|apps|scripts|server|tests|index\.html|vite\.config\.ts|uno\.config\.ts|tsconfig.*\.json|package\.json)$/;
// What reads a screen: another reader, other recordings.
const READERS = ['pieces.mjs', 'pieces-desktop.mjs'];
const READING = [faultsOf, namesDrawn, settle].map(String);

/** The sources of a commit in a folder of their own, inside the repository (its libraries are found from there). */
export function versionAt(commit, work) {
  const dir = path.join(work, 'versions', commit.slice(0, 12));
  const done = path.join(dir, '.whole');
  if (fs.existsSync(done)) return dir;
  fs.mkdirSync(dir, { recursive: true });
  const git = (...a) => execFileSync('git', a, { cwd: repo, maxBuffer: 1e9 });
  const parts = git('ls-tree', '--name-only', commit)
    .toString()
    .split('\n')
    .filter((f) => PARTS.test(f));
  const input = git('archive', '--format=tar', commit, '--', ...parts);
  const out = spawnSync('tar', ['-xf', '-'], { cwd: dir, input });
  if (out.status !== 0) throw new Error(`The sources of ${commit} were not copied: ${out.stderr}`);
  // Its shared packages are its own, not today's.
  const own = path.join(dir, 'node_modules/@myastrosky');
  fs.mkdirSync(own, { recursive: true });
  for (const name of fs.readdirSync(path.join(dir, 'packages')))
    if (!fs.existsSync(path.join(own, name)))
      fs.symlinkSync(path.join(dir, 'packages', name), path.join(own, name), 'junction');
  fs.writeFileSync(done, commit);
  return dir;
}

/** Removes a version's folder: its links first, never what they lead to. */
function removeVersion(dir) {
  const own = path.join(dir, 'node_modules/@myastrosky');
  if (fs.existsSync(own))
    for (const name of fs.readdirSync(own)) fs.unlinkSync(path.join(own, name));
  fs.rmSync(dir, { recursive: true, force: true });
}

/** Removes every version but these. */
export function keepVersions(work, commits) {
  const all = path.join(work, 'versions');
  const kept = commits.map((c) => c.slice(0, 12));
  for (const name of fs.existsSync(all) ? fs.readdirSync(all) : [])
    if (!kept.includes(name)) removeVersion(path.join(all, name));
}

/** The journey map of a version: { map, states, byId, chain }, the other ways to a state left out. */
export async function mapOf(root, app) {
  const map = await import(pathToFileURL(path.join(root, `tests/journeys/maps/${app}.mjs`)).href);
  const { states, byId } = validateMap(map);
  const chain = (s) => {
    const list = [];
    for (let x = s; x; x = x.from ? byId.get(x.from) : null) list.unshift(x);
    return list;
  };
  return { map, states: states.filter((s) => !s.of), byId, chain };
}

/** The fingerprint of what each screen of a version is made from: Map(id → text). `boardOf`: see createShown. */
export function printsOf(root, app, { states, chain }, boardOf) {
  const graph = sourceGraph(root, app);
  const read = (f) => {
    try {
      return fs.readFileSync(path.join(root, f), 'utf8');
    } catch {
      return '';
    }
  };
  const texts = new Map();
  for (const f of graph.files)
    if (/\/i18n\/(mobile\/)?fr\.ts$/.test(f))
      for (const [k, v] of textsIn(f, read(f))) texts.set(k, v);
  const inputsOf = createInputs({
    app,
    graph,
    states,
    chain,
    read,
    exists: (f) => fs.existsSync(path.join(root, f)),
    texts,
    boardOf,
  });
  return new Map(states.map((s) => [s.id, hash(JSON.stringify(inputsOf(s)))]));
}

/**
 * The kept recordings of an app, by screen and fingerprint: `has(id, print)`, `get(id, print)` (or null),
 * `keep(id, print, from)` (takes the recording made in the folder `from`).
 */
export function createRecordings(work, app) {
  const readers = READERS.map((f) =>
    fs.readFileSync(path.join(repo, 'tests/journeys/lib', f), 'utf8').replaceAll('\r\n', '\n'),
  );
  const dir = path.join(
    work,
    'recorded',
    `${app}-${hash([...readers, ...READING].join('\n')).slice(0, 8)}`,
  );
  fs.mkdirSync(dir, { recursive: true });
  const fileOf = (id, print) => path.join(dir, `${id}.${print}`);
  return {
    has: (id, print) => fs.existsSync(`${fileOf(id, print)}.json`),
    get(id, print) {
      try {
        return JSON.parse(fs.readFileSync(`${fileOf(id, print)}.json`, 'utf8'));
      } catch {
        return null;
      }
    },
    picture: (id, print) => `${fileOf(id, print)}.png`,
    keep(id, print, from) {
      for (const ext of ['png', 'json']) {
        const file = path.join(from, `${id}.${ext}`);
        if (fs.existsSync(file)) fs.copyFileSync(file, `${fileOf(id, print)}.${ext}`);
      }
    },
    /** A screen nothing changed on, under its new fingerprint too. */
    same(id, was, is) {
      if (was !== is && this.has(id, was) && !this.has(id, is))
        for (const ext of ['png', 'json'])
          if (fs.existsSync(`${fileOf(id, was)}.${ext}`))
            fs.copyFileSync(`${fileOf(id, was)}.${ext}`, `${fileOf(id, is)}.${ext}`);
    },
    /** Only these fingerprints of a screen are kept. */
    only(id, prints) {
      for (const f of fs.readdirSync(dir))
        if (f.startsWith(`${id}.`) && /^[0-9a-f]{16}\.(png|json)$/.test(f.slice(id.length + 1)))
          if (!prints.includes(f.slice(id.length + 1, id.length + 17)))
            fs.rmSync(path.join(dir, f));
    },
  };
}
