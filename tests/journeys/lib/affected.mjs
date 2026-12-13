// The states of a journey map that a change of the UI can alter. Only UI files start it (isUiFile: components,
// styles, texts, TypeScript that builds the screen); a change of logic, of the server, of the build or of the journeys
// replays nothing. From each changed UI file, every file that imports it (directly or not), up to the files a state
// names in its `code` (lib/map.mjs). A state is replayed when its own code is among them, held both ways; the states
// reached from it are not, unless their own code is. A changed text starts from the files that use its key. Shared styles replay every state. A state that names
// no code is not replayed (counted as unknown).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/** The source folders whose files are followed, and what a change replays whole, per map. */
export const APPS = {
  phone: {
    sources: ['apps/mobile/src/', 'packages/', 'src/icons/'],
    home: 'apps/mobile/src/',
    whole: [
      /^apps\/mobile\/src\/theme\//,
      /^apps\/mobile\/src\/App\.vue$/,
      /^packages\/[^/]+\/src\/.*\.css$/,
    ],
  },
  desktop: {
    sources: ['src/', 'packages/'],
    home: 'src/',
    whole: [
      /^src\/styles\//,
      /^src\/MyAstroSkyApp\.vue$/,
      /^uno\.config\.ts$/,
      /^packages\/[^/]+\/src\/.*\.css$/,
    ],
  },
};

/** The app's texts: a change starts from the files that use a changed key. */
const TEXTS = /^packages\/core\/src\/i18n\//;
/** TypeScript that builds the screen (elements, markup, Ionic's dialogs and toasts). */
const BUILDS_UI =
  /document\.createElement|\.innerHTML\s*=|\.className\s*=|(alert|toast|actionSheet|modal)Controller|htmlAttributes/;

/** Whether a changed file is part of the UI of this app: a component, a style, a text, or code that builds the screen. */
export function isUiFile(f, app, read) {
  if (TEXTS.test(f)) return true;
  if (APPS[app].whole.some((re) => re.test(f))) return true;
  if (!APPS[app].sources.some((d) => f.startsWith(d))) return false;
  if (/\.(vue|css)$/.test(f)) return true;
  return /\.ts$/.test(f) && BUILDS_UI.test(read(f) ?? '');
}

/** The keys a text file's change touches (`skyNote: '…'` added, changed or removed lines), by their last name. */
export function keysOfDiff(diff) {
  const keys = new Set();
  for (const line of diff.split('\n'))
    if (/^[+-](?![+-])/.test(line)) {
      const m = line.match(/^[+-]\s*['"]?([\w-]+)['"]?\s*:/);
      if (m) keys.add(m[1]);
    }
  return [...keys];
}

const SOURCE = /\.(ts|vue|js|mjs|css)$/;

/** The module names a source text imports: `import … from`, `import '…'`, `export … from`, `import(…)`, CSS `@import`. */
export function importsOf(text) {
  const out = new Set();
  const patterns = [
    /\bimport\s+(?:type\s+)?(?:[\w*{}\s,$]+\s+from\s+)?['"]([^'"]+)['"]/g,
    /\bexport\s+(?:type\s+)?[\w*{}\s,$]+\s+from\s+['"]([^'"]+)['"]/g,
    /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g,
    /@import\s+(?:url\()?['"]?([^'")\s;]+)/g,
  ];
  for (const re of patterns) for (const m of text.matchAll(re)) out.add(m[1]);
  return [...out];
}

/** The repository file a module name points at from `from`, or null (a library, an unknown name). */
export function resolveImport(spec, from, exists) {
  let base;
  if (spec.startsWith('.')) base = path.posix.join(path.posix.dirname(from), spec);
  else if (spec.startsWith('@myastrosky/')) {
    const [, pkg, ...rest] = spec.split('/');
    base = `packages/${pkg}/src/${rest.join('/')}`;
  } else if (spec.startsWith('@icons/')) base = `src/icons/${spec.slice('@icons/'.length)}`;
  else return null;
  base = base.replace(/\?.*$/, '');
  for (const c of [
    base,
    `${base}.ts`,
    `${base}.vue`,
    `${base}.js`,
    `${base}.mjs`,
    `${base}/index.ts`,
  ])
    if (exists(c)) return c;
  return null;
}

/** For each file, the files that import it. `files`: repository paths; `read(f)` its text; `exists(f)`. */
export function importersOf(files, read, exists) {
  const importers = new Map();
  for (const f of files)
    for (const spec of importsOf(read(f))) {
      const to = resolveImport(spec, f, exists);
      if (!to) continue;
      if (!importers.has(to)) importers.set(to, new Set());
      importers.get(to).add(f);
    }
  return importers;
}

/** The changed files and every file that imports one of them, directly or not. */
export function reachedFrom(changed, importers) {
  const seen = new Set(changed);
  const todo = [...changed];
  while (todo.length) {
    const f = todo.pop();
    for (const by of importers.get(f) ?? []) {
      if (seen.has(by)) continue;
      seen.add(by);
      todo.push(by);
    }
  }
  return seen;
}

/**
 * The files a state names in its `code` ("a.vue:12, b.vue", "pages/gallery/", "useConfirm.ts (confirmX)"), as
 * repository paths; a bare name is looked up in the app's folder.
 */
export function codeFilesOf(state, files, home) {
  return (state.code ?? '')
    .split(',')
    .map((c) =>
      c
        .trim()
        .replace(/\s*\(.*\)$/, '')
        .replace(/:\d+$/, ''),
    )
    .filter(Boolean)
    .flatMap((c) => {
      if (files.includes(c)) return [c];
      // A folder: every file in it.
      if (c.endsWith('/')) return files.filter((f) => f.startsWith(c));
      const name = c.split('/').at(-1);
      return files.filter((f) => f.startsWith(home) && f.split('/').at(-1) === name);
    });
}

/**
 * The files that draw a state: those its `code` names, and, when none is a component (a zoom, a notification), those
 * of the state it is reached from. `path`: the state and those it is reached through, first to last.
 */
export function ownFilesOf(path, files, home) {
  const own = [];
  for (const s of [...path].reverse()) {
    own.push(...codeFilesOf(s, files, home));
    if (own.some((f) => f.endsWith('.vue'))) break;
  }
  return own;
}

/**
 * The ids of the states to replay for these changed files, and `by`, the changed files that reach each. `everything` when a shared style changed; `unknown`: states
 * whose `code` names no file of the repository (not replayed: nothing tells what they show). `read(f)`: a source
 * file's text; `keysOf(f)`: the keys a changed text file touches.
 */
export function statesToReplay({
  app,
  states,
  byId,
  changed,
  files,
  importers,
  read = () => '',
  keysOf = () => [],
}) {
  const spec = APPS[app];
  const ui = changed.filter((f) => isUiFile(f, app, read));
  const why = ui.filter((f) => spec.whole.some((re) => re.test(f)));
  if (why.length)
    return {
      everything: true,
      why,
      ids: states.map((s) => s.id),
      by: new Map(states.map((s) => [s.id, why])),
      unknown: [],
    };
  // A changed text: the files that use one of its keys (`t('observatory.skyNote'…)`).
  const keys = ui.filter((f) => TEXTS.test(f)).flatMap((f) => keysOf(f));
  const usingKeys = keys.length
    ? files.filter((f) => {
        const text = read(f) ?? '';
        return keys.some(
          (k) => text.includes(`.${k}'`) || text.includes(`.${k}"`) || text.includes(`.${k}\``),
        );
      })
    : [];
  const ours = [
    ...ui.filter(
      (f) => !TEXTS.test(f) && spec.sources.some((d) => f.startsWith(d)) && SOURCE.test(f),
    ),
    ...usingKeys,
  ];
  const reach = ours.map((f) => [f, reachedFrom([f], importers)]);
  const chain = (s) => {
    const list = [];
    for (let at = s; at; at = at.from ? byId.get(at.from) : null) list.unshift(at);
    return list;
  };
  const unknown = states.filter((s) => !codeFilesOf(s, files, spec.home).length).map((s) => s.id);
  const by = new Map();
  for (const s of states) {
    const own = ownFilesOf(chain(s), files, spec.home);
    const from = reach.filter(([, reached]) => own.some((f) => reached.has(f))).map(([f]) => f);
    if (from.length) by.set(s.id, from);
  }
  return { everything: false, why: [], ids: [...by.keys()], by, unknown };
}

/** The repository's files changed against `ref` (the working tree, staged or not), and the new ones. */
export function changedFiles(repo, ref = 'HEAD', { staged = false } = {}) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .split('\n')
      .filter(Boolean);
  if (staged) return git('diff', '--name-only', '--cached', ref);
  return [
    ...new Set([
      ...git('diff', '--name-only', ref),
      ...git('ls-files', '--others', '--exclude-standard'),
    ]),
  ];
}

/** Every source file of the folders a map follows, as repository paths, and their importers. */
export function sourceGraph(repo, app) {
  const files = [];
  const walk = (dir) => {
    const abs = path.join(repo, dir);
    if (!fs.existsSync(abs)) return;
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const rel = `${dir}${e.name}`;
      if (e.isDirectory()) {
        if (e.name !== 'node_modules' && !e.name.startsWith('.')) walk(`${rel}/`);
      } else if (SOURCE.test(e.name)) files.push(rel);
    }
  };
  for (const d of APPS[app].sources) walk(d);
  const set = new Set(files);
  const read = (f) => {
    try {
      return fs.readFileSync(path.join(repo, f), 'utf8');
    } catch {
      return '';
    }
  };
  const importers = importersOf(files, read, (f) => set.has(f));
  return { files, importers, read };
}
