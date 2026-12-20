// The states of a journey map that show what a change touches, and what cannot be placed. Looked at: the components and
// the code that builds the screen (isUiFile), the style rules one by one (lib/styles.mjs), the texts by their whole key.
// A state shows a file when its own code (the files its `code` names, lib/map.mjs) uses it, directly or not, up to the
// sheets and pages that are states of their own (createShown). Each state held one way counts apart: a rule for the
// phone held sideways is on those states only. What no state shows, as far as the sources tell, is returned in
// `untold`: it is never taken as checked. Logic, the server, the build and the journeys replay nothing.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { byName, createStyles, differing, reordered, stylesIn, withoutStyles } from './styles.mjs';

/**
 * Per map: the source folders whose files are followed; `whole`, the files drawing every screen; `covers`, the
 * components that make what they hold a screen of its own (a page, a sheet, a dialog); `modes`, those drawn over a page
 * that stays in sight; `namedBoards`, whether its boards are drawn with the app's own names.
 */
export const APPS = {
  phone: {
    sources: ['apps/mobile/src/', 'packages/', 'src/icons/'],
    home: 'apps/mobile/src/',
    whole: [/^apps\/mobile\/src\/App\.vue$/],
    styles: [/^apps\/mobile\/src\/theme\//, /^packages\/[^/]+\/src\/.*\.css$/],
    covers: ['IonPage', 'IonModal'],
    modes: ['Teleport', 'PhoneMapSheet'],
  },
  desktop: {
    sources: ['src/', 'packages/'],
    home: 'src/',
    whole: [/^src\/(MyAstroSkyApp\.vue|main\.ts)$/],
    styles: [/^uno\.config\.ts$/, /^src\/styles\//, /^packages\/[^/]+\/src\/.*\.css$/],
    covers: ['BaseModal'],
    modes: [],
    // Its boards are drawn with the app's own classes and texts, which tell what is on a screen; its one page loads
    // every component.
    namedBoards: true,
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
  if ([...APPS[app].whole, ...APPS[app].styles].some((re) => re.test(f))) return true;
  if (!APPS[app].sources.some((d) => f.startsWith(d))) return false;
  if (/\.(vue|css|svg)$/.test(f)) return true;
  return /\.ts$/.test(f) && BUILDS_UI.test(read(f) ?? '');
}

/**
 * The texts of a language file by their whole key (`observatory.skyNote`), read line by line as Prettier lays them out.
 * The phone's own texts (`i18n/mobile/`) are under `mobile.`.
 */
export function textsIn(file, text) {
  const out = new Map();
  const at = /\/i18n\/mobile\//.test(file) ? ['mobile'] : [];
  let last = null;
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s+(?:'([^']+)'|"([^"]+)"|([\w$]+)):(.*)$/);
    const name = m?.[1] ?? m?.[2] ?? m?.[3];
    if (m && /^\s*\{\s*$/.test(m[4])) {
      at.push(name);
      last = null;
    } else if (/^\s+\},?\s*$/.test(line)) {
      at.pop();
      last = null;
    } else if (m) out.set((last = [...at, name].join('.')), m[4].trim());
    // A text on the line after its key.
    else if (last && line.trim() && !/^\s*\/\//.test(line))
      out.set(last, `${out.get(last)} ${line.trim()}`.trim());
  }
  return out;
}

/** The keys of `texts` a source names, whole (`'plans.empty'`) or by their start (`plans.kind.${k}`, `'plans.kind.' + k`). */
export function keysNamed(source, texts) {
  const out = new Set();
  for (const [, key] of source.matchAll(/['"`]((?:[\w-]+\.)+[\w-]*)(?=['"`]|\$\{)/g))
    if (texts.has(key)) out.add(key);
    else for (const k of texts.keys()) if (k.startsWith(key)) out.add(k);
  return out;
}

// Marks name a piece and draw nothing.
const MARKS =
  /\s(?::?data-(?:piece|key|record|value)|v-piece(?:\.[\w.]+)?)(?:=(?:"[^"]*"|'[^']*'))?(?=[\s/>])/g;

/** A source's text without its comments and layout: the same text, the same screen. With `marks: false`, without its marks. */
export function drawnBy(text, { marks = true } = {}) {
  let out = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^\s*\/\*[\s\S]*?\*\/\s*$/gm, '')
    .replace(/^\s*\/\/.*$/gm, '');
  if (!marks) out = out.replace(MARKS, '');
  // A line break between two elements draws nothing, a space does.
  return out
    .replace(/>[^\S\n]*\n\s*</g, '><')
    .replace(/\s+/g, ' ')
    .replace(/ (?=\/?>)/g, '')
    .trim();
}

const SOURCE = /\.(ts|vue|js|mjs|css|svg)$/;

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

/** The names a source writes in its quotes and its markup: classes, ids, whole text keys. */
const writtenIn = (text) =>
  new Set(
    [...text.matchAll(/(["'`])((?:(?!\1)[^\\\n]){2,400}?)\1/g)].flatMap((m) =>
      m[2].split(/[\s'"`?:(){}[\],]+/).filter((w) => /^[a-z][\w.-]*[-.][\w.-]*\w$/i.test(w)),
    ),
  );

/** The files `roots` use, themselves included, followed from each file to those it uses (`usesOf(file)`). */
export function usedBy(roots, usesOf) {
  const seen = new Set(roots);
  const todo = [...seen];
  while (todo.length)
    for (const f of usesOf(todo.pop()) ?? [])
      if (!seen.has(f)) {
        seen.add(f);
        todo.push(f);
      }
  return seen;
}

/** The pages a router file puts inside another (`component: TabsPage, children: [...]`): Map(page → the one around it). */
export function framesOf(file, text, exists) {
  const frames = new Map();
  for (const m of text.matchAll(/component:\s*(\w+),\s*children:\s*\[([\s\S]*?)\n\s*\]/g)) {
    const [, named] = new RegExp(`import\\s+${m[1]}\\s+from\\s+['"]([^'"]+)`).exec(text) ?? [];
    const around = named && resolveImport(named, file, exists);
    if (around)
      for (const spec of importsOf(m[2])) {
        const page = resolveImport(spec, file, exists);
        if (page) frames.set(page, around);
      }
  }
  return frames;
}

/**
 * The files that draw each state: `shown(state)`, a Set. Its own (its `code`'s); when those are neither a page nor a
 * sheet (a part of a page, a zoom, a notification), also those of the state it is reached from, and for a mode (the
 * map's object sheet) the page that holds it, wherever it was reached from; and all they use, except the pages, sheets
 * and modes that are states of their own. The page around a tab's is included.
 * `own(state)`: without what they use. `chain(state)`: the state and those it is reached through, first to last.
 * `boardOf(state)`: what its board is drawn with (lib/board-parts.mjs, namesOn), or null. It narrows the list: a sheet
 * the board does not show open is closed, and on a map with `namedBoards`, a component of which the board has none of
 * the names only it writes, and few of its others, is not there. It adds to it too: a text or a class of the board that nothing found so far
 * writes, the page under a sheet included, brings the sources that write it, whatever the state's `code` says. `on(state)`: whether a name is on its board, null when no board has it.
 */
export function createShown({ app, states, chain, files, importers, read, boardOf = () => null }) {
  const spec = APPS[app];
  const uses = new Map();
  for (const [to, froms] of importers)
    for (const from of froms) uses.set(from, [...(uses.get(from) ?? []), to]);
  const set = new Set(files);
  const exists = (f) => set.has(f);
  const vueOf = new Map();
  for (const f of files) if (f.endsWith('.vue')) vueOf.set(f.split('/').at(-1).slice(0, -4), f);
  // What a component draws itself in: the outermost element of its template, through the app's own components.
  const outer = new Map();
  const outerOf = (f) => {
    if (outer.has(f)) return outer.get(f);
    outer.set(f, []);
    const [, tag] =
      /<template>\s*(?:<!--[\s\S]*?-->\s*)*<([\w-]+)/.exec(f.endsWith('.vue') ? read(f) : '') ?? [];
    const next = vueOf.get(tag);
    outer.set(f, tag ? [tag, ...(next && next !== f ? outerOf(next) : [])] : []);
    return outer.get(f);
  };
  const inOne = (f, list) => outerOf(f).some((tag) => list.includes(tag));
  const isCover = (f) => inOne(f, spec.covers);
  const codeOf = new Map();
  const code = (s) => {
    const at = s.code ?? '';
    if (!codeOf.has(at)) codeOf.set(at, codeFilesOf(s, files, spec.home));
    return codeOf.get(at);
  };
  const named = new Set(states.flatMap(code));
  const isMode = (f) => !isCover(f) && inOne(f, spec.modes);
  const apart = (f) => named.has(f) && (isCover(f) || isMode(f));
  /** The pages a mode is drawn over: the first ones up the files that use it. */
  const holding = (f) => {
    const found = new Set();
    const seen = new Set([f]);
    const todo = [f];
    while (todo.length)
      for (const by of importers.get(todo.pop()) ?? []) {
        if (seen.has(by)) continue;
        seen.add(by);
        if (isCover(by)) found.add(by);
        else todo.push(by);
      }
    return [...found];
  };
  const frames = new Map();
  for (const f of files)
    if (/(^|\/)router(\/index)?\.ts$/.test(f))
      for (const [page, around] of framesOf(f, read(f), exists)) frames.set(page, around);
  const whole = files.filter((f) => spec.whole.some((re) => re.test(f)));
  const own = (state) => {
    const out = [];
    for (const s of [...chain(state)].reverse()) {
      out.push(...code(s), ...code(s).filter(isMode).flatMap(holding));
      if (out.some(isCover)) break;
    }
    return [...new Set(out)];
  };
  const isSheet = (f) => inOne(f, ['IonModal']);
  const boards = new Map(states.map((s) => [s.id, boardOf(s)]));
  const onBoards = new Set();
  for (const b of boards.values()) for (const name of b?.names ?? []) onBoards.add(name);
  const on = (state) => {
    const names = spec.namedBoards ? boards.get(state.id)?.names : null;
    return (name) => (names && onBoards.has(name) ? names.has(name) : null);
  };
  // The names (classes, ids, text keys) of each source that are on some board, and the sources of each name.
  const naming = new Map();
  const signs = new Map();
  const every = new Map();
  if (onBoards.size) {
    for (const f of files)
      if (TEXTS.test(f)) for (const k of textsIn(f, read(f)).keys()) every.set(k);
    const all = new Map();
    for (const f of files) {
      if (!/\.(vue|ts)$/.test(f) || TEXTS.test(f) || spec.styles.some((re) => re.test(f))) continue;
      const text = withoutStyles(read(f));
      all.set(
        f,
        [...new Set([...writtenIn(text), ...keysNamed(text, every)])].filter((n) =>
          onBoards.has(n),
        ),
      );
      for (const name of all.get(f)) naming.set(name, [...(naming.get(name) ?? []), f]);
    }
    for (const [f, names] of all) {
      const alone = names.filter((name) => naming.get(name).length === 1);
      if (alone.length) signs.set(f, { alone, names });
    }
  }
  /** Whether a board is drawn without a source: none of the names it alone writes, and less than half of the others. */
  const without = (board, { alone, names }) =>
    !alone.some((name) => board.names.has(name)) &&
    names.filter((name) => board.names.has(name)).length < names.length / 2;
  const follow = (roots, closed, gone = () => false) =>
    usedBy(roots, (f) => {
      // The sheet a component is itself drawn in is part of it.
      const itself = outerOf(f).map((tag) => vueOf.get(tag));
      return (uses.get(f) ?? []).filter(
        (g) => itself.includes(g) || !(apart(g) || (closed && isSheet(g)) || gone(g)),
      );
    });
  const kept = new Map();
  const shown = (state) => {
    if (kept.has(state.id)) return kept.get(state.id);
    const roots = own(state);
    const board = boards.get(state.id);
    const sheets = roots.filter((f) => apart(f) && inOne(f, ['IonModal', 'PhoneMapSheet'])).length;
    const closed = !spec.namedBoards && board?.sheets != null && board.sheets <= sheets;
    const around = roots.map((f) => frames.get(f)).filter(Boolean);
    const gone = (f) => spec.namedBoards && board && signs.has(f) && without(board, signs.get(f));
    const drawing = follow([...roots, ...around, ...whole], closed, gone);
    if (board) {
      const under = new Set(
        chain(state)
          .slice(0, -1)
          .flatMap((s) => [...shown(s)]),
      );
      const there = [...board.names].flatMap((name) => {
        // A class several sources write says nothing of which one is there.
        const by = naming.get(name) ?? [];
        if (by.length > 1 && !every.has(name)) return [];
        return by.some((f) => drawing.has(f) || under.has(f)) ? [] : by;
      });
      for (const f of follow(there, true, gone)) drawing.add(f);
    }
    kept.set(state.id, drawing);
    return drawing;
  };
  return { own, shown, code, on };
}

/**
 * The states that show what these files changed. `states`: each held one way (`orientation`); `read(f)`: a source
 * file's text now, `before(f)`: what it was, null when it did not exist. Returns:
 * `boardOf`: see createShown. `drawnWith(state)`: the names its screen was last drawn with (a Set), or null.
 *   by       Map(id → what changed on it, in words: a file, a style rule, a text's key)
 *   ids      its ids
 *   untold   what changed that no state is known to show, each with why
 *   logic    the changed sources taken as logic, which nothing here follows to a screen
 *   unknown  the states whose `code` names no file: nothing tells what they show
 */
export function statesToReplay({
  app,
  states,
  byId,
  changed,
  files,
  importers,
  read = () => '',
  before = () => null,
  boardOf,
  drawnWith = () => null,
}) {
  const spec = APPS[app];
  const chain = (s) => {
    const list = [];
    for (let at = s; at; at = at.from ? byId.get(at.from) : null) list.unshift(at);
    return list;
  };
  const {
    own,
    shown,
    on: onBoard,
  } = createShown({
    app,
    states,
    chain,
    files,
    importers,
    read,
    boardOf,
  });
  // The app's own files, before asking what each was (an untracked folder can hold thousands of others).
  const ofApp = changed.filter(
    (f) => SOURCE.test(f) && [...spec.sources, 'uno.config.ts'].some((d) => f.startsWith(d)),
  );
  const was = new Map(ofApp.map((f) => [f, before(f)]));
  const then = (f) => (was.has(f) ? (was.get(f) ?? '') : read(f));
  const ui = ofApp.filter((f) => isUiFile(f, app, read) || (was.get(f) && isUiFile(f, app, then)));
  const by = new Map(states.map((s) => [s.id, []]));
  const untold = [];
  /** Notes `name` on the states of `on`; says it when there is none. */
  const note = (name, on, why) => {
    for (const s of on) by.get(s.id).push(name);
    if (!on.length) untold.push(`${name}: ${why}`);
  };

  // Components, icons and code that builds the screen, their styles apart.
  const bare = (text) => drawnBy(withoutStyles(text), { marks: false });
  const there = new Set(files);
  for (const f of ui) {
    if (TEXTS.test(f) || !/\.(vue|ts|svg)$/.test(f) || spec.styles.some((re) => re.test(f)))
      continue;
    const everywhere = spec.whole.some((re) => re.test(f));
    // A file removed: those that used it changed too.
    if (!everywhere && !there.has(f)) continue;
    if (was.get(f) != null && bare(was.get(f)) === bare(read(f))) continue;
    note(
      f,
      everywhere ? states : states.filter((s) => shown(s).has(f)),
      'no screen of the map uses it',
    );
  }

  // Style rules, one by one.
  if (ui.some((f) => stylesIn(f, read(f)).length || stylesIn(f, then(f)).length)) {
    // A name counts where a file writes it now or wrote it before: a rule goes with the class it was for.
    const both = (f) => (was.get(f) ? `${read(f)}\n${withoutStyles(was.get(f))}` : read(f));
    const all = [...new Set([...files, ...ui.filter((f) => was.get(f))])];
    const now = createStyles({ files: all, read, code: both });
    const old = createStyles({ files: all, read: then, code: both });
    const [a, b] = [byName(old.rules), byName(now.rules)];
    const texts = (m) => new Map([...m].map(([k, v]) => [k, v.text]));
    const left = new Set(differing(texts(a), texts(b)));
    const on = new Map();
    const memo = new Map();
    const seen = new Map(states.map((s) => [s.id, drawnWith(s)]));
    const anywhere = new Set();
    for (const names of seen.values()) for (const name of names ?? []) anywhere.add(name);
    // What was seen on the screen itself tells first; a name never seen on any (a new class) says nothing.
    const onScreen = (s) => {
      const names = seen.get(s.id);
      const onIts = onBoard(s);
      return (name) => (names && anywhere.has(name) ? names.has(name) : onIts(name));
    };
    for (const s of left.size ? states : []) {
      const way = app === 'phone' ? (s.orientation ?? 'portrait') : null;
      const drawing = shown(s);
      const key = [
        way,
        spec.namedBoards || seen.get(s.id) ? s.id : '',
        ...[...drawing].sort(),
      ].join();
      if (!memo.has(key))
        memo.set(
          key,
          differing(old.shown(drawing, way, onScreen(s)), now.shown(drawing, way, onScreen(s))),
        );
      for (const name of memo.get(key)) on.set(name, [...(on.get(name) ?? []), s]);
    }
    for (const name of left) {
      const rule = b.get(name) ?? a.get(name);
      if (old.untold.has(name) || now.untold.has(name))
        note(name, [], 'no source writes the names of this rule');
      else if (rule.pressed)
        note(name, [], 'drawn only while pressed or pointed at, which no screen shows');
      else note(name, on.get(name) ?? [], 'no screen of the map shows it');
    }
    for (const f of ui) {
      if (was.get(f) == null) continue;
      const of = (styles) => styles.rules.filter((r) => r.file === f);
      if (reordered(of(old), of(now)))
        note(`the order of the rules of ${f}`, [], 'which rule wins may have changed, anywhere');
    }
  }

  // Texts, by their whole key.
  const keys = new Set();
  const every = new Map();
  for (const f of files)
    if (TEXTS.test(f)) for (const k of textsIn(f, read(f)).keys()) every.set(k);
  for (const f of ui.filter((x) => TEXTS.test(x))) {
    const [a, b] = [textsIn(f, then(f)), textsIn(f, read(f))];
    for (const k of differing(a, b)) keys.add(k);
    for (const k of a.keys()) every.set(k);
  }
  if (keys.size) {
    const using = new Map([...keys].map((k) => [k, []]));
    for (const f of files)
      if (!TEXTS.test(f)) for (const k of keysNamed(read(f), every)) using.get(k)?.push(f);
    for (const [k, users] of using) {
      // A text taken away with the code that showed it.
      if (!users.length && !files.some((f) => TEXTS.test(f) && textsIn(f, read(f)).has(k)))
        continue;
      note(
        `the text ${k}`,
        states.filter((s) => users.some((f) => shown(s).has(f))),
        users.length ? 'no screen of the map shows it' : 'no source names it',
      );
    }
  }

  for (const [id, list] of by) if (!list.length) by.delete(id);
  return {
    ids: [...by.keys()],
    by,
    untold,
    logic: ofApp.filter((f) => !ui.includes(f)),
    unknown: states.filter((s) => !own(s).length && !boardOf?.(s)).map((s) => s.id),
  };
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
  if (app === 'desktop') files.push('uno.config.ts');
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
